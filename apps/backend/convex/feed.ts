import { v } from "convex/values";
import {
  RUNNER_TTL_MS,
  SYMBOLS,
  clientQuotes,
  bucketStart,
  dec,
  getSpec,
  isMarketOpen,
  type Candle,
} from "@protrade/shared";
import { internal } from "./_generated/api";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { rollMinute } from "./lib/candles";
import { isProdDeployment, marketConfig } from "./lib/config";
import { processTicks } from "./lib/engine";
import { activeClients, chooseLive, ensureBoard, exposedSymbols, loadOverrides, makeMarket, mergeSpec, type Board } from "./lib/market";
import { mockKlines, mockPrevClose, mockTick, type RawTick } from "./lib/mock";

const tickV = v.object({ symbol: v.string(), bid: v.string(), ask: v.string(), ts: v.number() });
const ingestResultV = v.object({ keep: v.boolean(), live: v.array(v.string()) });

const maxS = (a: string, b: string) => (dec(a).gte(b) ? a : b);
const minS = (a: string, b: string) => (dec(a).lte(b) ? a : b);
const newRunnerId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * One feed cycle: store fresh quotes (priced per account type, day range and the forming 1-minute candle),
 * reassign live slots, then run pending triggers / SL / TP / stop-out on the ticked symbols —
 * all in one transaction. Returns whether anyone is still watching and which symbols to stream.
 */
async function ingestCore(
  ctx: MutationCtx,
  board: Board,
  ticks: RawTick[],
  now: number,
  connected: boolean,
): Promise<{ keep: boolean; live: string[] }> {
  const cfg = marketConfig();
  if (cfg.provider !== board.feed.provider || cfg.plan !== board.feed.plan) {
    // Configuration changed under a running feed: stop; the next heartbeat restarts it cleanly.
    return { keep: false, live: [] };
  }
  const quotes = { ...board.quotes };
  const closed: Array<{ symbol: string; candle: Candle }> = [];
  const ticked: string[] = [];
  const overrides = await loadOverrides(ctx);

  for (const t of ticks) {
    const base = getSpec(t.symbol);
    if (!base) continue;
    const spec = mergeSpec(base, overrides[t.symbol]);
    const prev = quotes[t.symbol];
    const priced = clientQuotes(t, spec, now);
    const dayKey = new Date(t.ts).toISOString().slice(0, 10);
    let { prevClose, dayHigh, dayLow } = prev ?? {};
    if (prev?.dayKey !== dayKey) {
      // New day: yesterday's last price becomes the reference for the change %.
      if (prev?.dayKey && prev.m1) prevClose = prev.m1.close;
      dayHigh = dayLow = t.bid;
      if (cfg.provider === "mock") {
        // Seed today's range from the simulated daily bar, so it isn't just "since the feed started".
        const today = mockKlines(t.symbol, "1d", null, 1, now)[0];
        if (today) {
          dayHigh = maxS(today.high, t.bid);
          dayLow = minS(today.low, t.bid);
        }
      }
    } else {
      dayHigh = dayHigh ? maxS(dayHigh, t.bid) : t.bid;
      dayLow = dayLow ? minS(dayLow, t.bid) : t.bid;
    }
    if (!prevClose && cfg.provider === "mock") prevClose = mockPrevClose(spec, now);

    const minute = bucketStart(Math.floor(t.ts / 1000), "1m");
    let m1 = prev?.m1;
    if (!m1 || minute > m1.time) {
      if (m1) closed.push({ symbol: t.symbol, candle: m1 });
      m1 = { time: minute, open: t.bid, high: t.bid, low: t.bid, close: t.bid };
    } else if (minute === m1.time) {
      m1 = { ...m1, high: maxS(m1.high, t.bid), low: minS(m1.low, t.bid), close: t.bid };
    }

    quotes[t.symbol] = {
      bid: priced.standard.bid,
      ask: priced.standard.ask,
      tiers: { zero: priced.zero, raw: priced.raw },
      rawBid: t.bid,
      rawAsk: t.ask,
      ts: t.ts,
      at: now,
      streamed: true,
      ...(prevClose ? { prevClose } : {}),
      dayKey,
      ...(dayHigh ? { dayHigh } : {}),
      ...(dayLow ? { dayLow } : {}),
      m1,
    };
    ticked.push(t.symbol);
  }

  const clients = await activeClients(ctx, now);
  const focus = [...new Set([...clients].sort((a, b) => b.seenAt - a.seenAt).flatMap((c) => c.focus))];
  const recent = [...new Set([...focus, ...board.recent])].slice(0, 20);
  const liveList = chooseLive({
    exposed: await exposedSymbols(ctx),
    focus,
    recent,
    maxLive: board.feed.maxLive,
    available: cfg.symbols,
  });
  const live: Record<string, number> = {};
  for (const s of liveList) live[s] = board.live[s] ?? now;

  let nextMaintenanceAt = board.feed.nextMaintenanceAt;
  if (cfg.provider === "alltick" && now >= nextMaintenanceAt) {
    nextMaintenanceAt = now + 30_000;
    await ctx.scheduler.runAfter(0, internal.alltick.maintain, {});
  }
  const feed = { ...board.feed, heartbeatAt: now, connected, nextMaintenanceAt };
  await ctx.db.patch(board._id, { quotes, live, recent, feed });

  for (const c of closed) await rollMinute(ctx, c.symbol, c.candle);
  await processTicks(ctx, makeMarket({ quotes, live, feed }, now, overrides), ticked);

  return { keep: clients.length > 0, live: liveList };
}

/** Called by the AllTick runner (a Node action holding the WebSocket) every `ingestMs` (~300 ms). */
export const ingest = internalMutation({
  args: { runnerId: v.string(), ticks: v.array(tickV), connected: v.boolean() },
  returns: ingestResultV,
  handler: async (ctx, { runnerId, ticks, connected }) => {
    const board = await ensureBoard(ctx);
    if (board.feed.runnerId !== runnerId) return { keep: false, live: [] };
    return await ingestCore(ctx, board, ticks, Date.now(), connected);
  },
});

/** Simulated feed: a self-rescheduling mutation, so it needs no action or WebSocket at all. */
export const mockTickLoop = internalMutation({
  args: { runnerId: v.string() },
  returns: v.null(),
  handler: async (ctx, { runnerId }) => {
    const board = await ensureBoard(ctx);
    if (board.feed.runnerId !== runnerId) return null;
    if (marketConfig().provider !== "mock" || isProdDeployment()) {
      // Either a real feed took over, or this is production and simulated prices are not allowed
      // (see `ensureFeed`) — a loop scheduled before the token changed must stop here too.
      await release(ctx, runnerId);
      return null;
    }
    const now = Date.now();
    const ticks = board.feed.outage
      ? []
      : SYMBOLS.filter((s) => isMarketOpen(s, now) && Math.random() < 0.9).map((s) => mockTick(s, now));
    const { keep } = await ingestCore(ctx, board, ticks, now, !board.feed.outage);
    if (keep) {
      await ctx.scheduler.runAfter(marketConfig().ingestMs, internal.feed.mockTickLoop, { runnerId });
    } else {
      await release(ctx, runnerId);
    }
    return null;
  },
});

async function release(ctx: MutationCtx, runnerId: string) {
  const board = await ensureBoard(ctx);
  if (board.feed.runnerId !== runnerId) return;
  // `live` records since when each symbol has streamed without a break; charts skip refetching
  // history while that holds. The stream stops here, so that record must go: otherwise a restart
  // later would look continuous and the hours in between would never be backfilled (chart gaps).
  await ctx.db.patch(board._id, { live: {}, feed: { ...board.feed, runnerId: null, connected: false } });
}

/**
 * The runner stops before the 10-minute action limit. With `handoff` a fresh runner takes over
 * after a short pause (AllTick's free plan allows one WebSocket, so the old one must close first).
 */
export const finish = internalMutation({
  args: { runnerId: v.string(), handoff: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { runnerId, handoff }) => {
    const board = await ensureBoard(ctx);
    if (board.feed.runnerId !== runnerId) return null;
    if (!handoff) {
      await release(ctx, runnerId);
      return null;
    }
    const next = newRunnerId();
    await ctx.db.patch(board._id, { feed: { ...board.feed, runnerId: next, heartbeatAt: Date.now() } });
    await ctx.scheduler.runAfter(1500, internal.feedRunner.run, { runnerId: next });
    return null;
  },
});

/** Starts the feed if nobody is running it (or the provider changed). Called on client heartbeats. */
export async function ensureFeed(ctx: MutationCtx, now: number): Promise<void> {
  const board = await ensureBoard(ctx);
  const cfg = marketConfig();
  const switched = board.feed.provider !== cfg.provider;
  const replanned = board.feed.plan !== cfg.plan || board.feed.maxLive !== cfg.maxLive;
  const alive = board.feed.runnerId !== null && now - board.feed.heartbeatAt < RUNNER_TTL_MS;
  if (alive && !switched && !replanned) return;
  if (switched) {
    // Simulated and real prices must never mix: drop cached quotes and candles.
    await ctx.db.patch(board._id, { quotes: {}, live: {}, recent: [] });
    await ctx.scheduler.runAfter(0, internal.market.purgeMarketData, {});
  }
  const runnerId = newRunnerId();
  await ctx.db.patch(board._id, {
    // A new runner, not a handoff: the stream had a break (or the old runner died without
    // releasing), so nothing has streamed continuously. See `release`.
    live: {},
    feed: {
      ...board.feed,
      provider: cfg.provider,
      plan: cfg.plan,
      maxLive: cfg.maxLive,
      runnerId,
      heartbeatAt: now,
      connected: false,
    },
  });
  if (cfg.provider === "mock") {
    // The simulated feed invents prices. On production that would fill real users' orders at
    // numbers that never existed, so refuse to start it: no runner means no quotes, `tradable()`
    // returns NOT_STREAMING and trading stays shut until ALLTICK_TOKEN is set. Fail closed, loudly.
    if (isProdDeployment()) {
      await ctx.db.patch(board._id, { feed: { ...board.feed, provider: cfg.provider, plan: cfg.plan, maxLive: cfg.maxLive, runnerId: null, heartbeatAt: now, connected: false, outage: true } });
      await raiseFeedAlert(ctx);
      console.error("ALLTICK_TOKEN is not set on production: refusing to stream simulated prices. Trading is halted.");
      return;
    }
    await ctx.scheduler.runAfter(0, internal.feed.mockTickLoop, { runnerId });
  } else {
    await resolveFeedAlert(ctx, now);
    await ctx.scheduler.runAfter(0, internal.feedRunner.run, { runnerId });
  }
}

/** Clears the "no real price feed" alert once a real provider takes over. */
async function resolveFeedAlert(ctx: MutationCtx, now: number): Promise<void> {
  for (const a of await ctx.db
    .query("alerts")
    .withIndex("by_ref", (q) => q.eq("refType", "feed").eq("refId", "provider"))
    .take(20)) {
    if (a.kind === "feed_simulated_on_prod" && a.resolvedAt === null) await ctx.db.patch(a._id, { resolvedAt: now });
  }
}

/** One open alert while production has no real price feed. */
async function raiseFeedAlert(ctx: MutationCtx): Promise<void> {
  const open = await ctx.db
    .query("alerts")
    .withIndex("by_ref", (q) => q.eq("refType", "feed").eq("refId", "provider"))
    .take(20);
  if (open.some((a) => a.kind === "feed_simulated_on_prod" && a.resolvedAt === null)) return;
  await ctx.db.insert("alerts", {
    kind: "feed_simulated_on_prod",
    message: "ALLTICK_TOKEN is not set on production, so there is no real price feed. Trading is halted rather than run on simulated prices.",
    refType: "feed",
    refId: "provider",
    resolvedAt: null,
    resolvedBy: null,
  });
}
