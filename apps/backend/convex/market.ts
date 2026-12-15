import { v } from "convex/values";
import { SYMBOLS, TF_SECONDS, bucketStart, feedAlive, getSpec, type Timeframe } from "@protrade/shared";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { detectOffset, getMeta, patchMeta, upsertCandle } from "./lib/candles";
import { marketConfig } from "./lib/config";
import { ensureBoard, loadPricing, readBoard, readFeedStatus, saveBoard } from "./lib/market";
import { mockKlines } from "./lib/mock";
import { boardQuote, candleFields, timeframe } from "./schema";

const FETCH_COUNT = 500;
const PENDING_TIMEOUT_MS = 90_000;
const FAILURE_COOLDOWN_MS = 60_000;

const feedV = v.object({
  provider: v.union(v.literal("alltick"), v.literal("mock")),
  plan: v.string(),
  maxLive: v.union(v.number(), v.null()),
  heartbeatAt: v.number(),
  connected: v.boolean(),
  outage: v.boolean(),
});

const tierV = v.object({ spreadPoints: v.number(), commissionPerSide: v.string() });

/**
 * Every symbol's spec with the admin's settings and the global spread rules applied (pricing, lots,
 * trading hours, news mode). A client's own spread comes with their account (accounts.get).
 */
export const symbols = query({
  args: {},
  returns: v.array(
    v.object({
      symbol: v.string(),
      name: v.string(),
      type: v.union(v.literal("forex"), v.literal("metal"), v.literal("energy"), v.literal("crypto")),
      base: v.string(),
      quote: v.string(),
      digits: v.number(),
      pipSize: v.string(),
      contractSize: v.string(),
      minLot: v.string(),
      maxLot: v.string(),
      lotStep: v.string(),
      spreadType: v.union(v.literal("floating"), v.literal("fixed")),
      pricing: v.object({ standard: tierV, zero: tierV, raw: tierV }),
      minSpreadPoints: v.number(),
      maxSpreadPoints: v.union(v.number(), v.null()),
      newsSpreadPoints: v.number(),
      rolloverSpreadPoints: v.number(),
      newsUntil: v.union(v.number(), v.null()),
      exactSpread: v.optional(v.boolean()),
      tradingHours: v.union(v.object({ from: v.string(), to: v.string() }), v.null()),
      maxLeverage: v.number(),
      stopsLevelPoints: v.number(),
      staleAfterSeconds: v.number(),
      session: v.union(v.literal("fx"), v.literal("always")),
      alltickCode: v.string(),
    }),
  ),
  handler: async (ctx) => {
    const pricing = await loadPricing(ctx);
    return SYMBOLS.map((s) => pricing.boardSpec(s.symbol)!);
  },
});

/**
 * Every symbol's latest quote plus feed status, in one small document. The app derives live /
 * stale / idle states, change %, and live P/L from this on the client.
 */
export const board = query({
  args: {},
  returns: v.object({
    quotes: v.record(v.string(), boardQuote),
    live: v.record(v.string(), v.number()),
    feed: feedV,
    serverNow: v.number(),
  }),
  handler: async (ctx) => {
    const b = await readBoard(ctx);
    const { runnerId: _r, nextMaintenanceAt: _n, ...feed } = b.feed;
    return { quotes: b.quotes, live: b.live, feed, serverNow: Date.now() };
  },
});

export const status = query({
  args: {},
  returns: v.object({
    provider: v.union(v.literal("alltick"), v.literal("mock")),
    plan: v.string(),
    /** Symbols with market data on the current plan. */
    symbols: v.array(v.string()),
    maxLiveSymbols: v.union(v.number(), v.null()),
    liveSymbols: v.array(v.string()),
    connected: v.boolean(),
    restCallsToday: v.union(v.number(), v.null()),
    restDailyLimit: v.union(v.number(), v.null()),
    outage: v.boolean(),
  }),
  handler: async (ctx) => {
    const cfg = marketConfig();
    const s = await readFeedStatus(ctx);
    const gate = await ctx.db
      .query("kv")
      .withIndex("by_key", (q) => q.eq("key", "alltick-rest"))
      .unique();
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    return {
      provider: cfg.provider,
      plan: cfg.plan,
      symbols: cfg.symbols,
      maxLiveSymbols: cfg.maxLive,
      liveSymbols: s.liveSymbols,
      connected: s.connected,
      restCallsToday: cfg.provider === "alltick" ? (gate?.day === today ? gate.count : 0) : null,
      restDailyLimit: cfg.provider === "alltick" ? cfg.restDailyLimit : null,
      outage: s.outage,
    };
  },
});

/** The newest `limit` bars (oldest first) plus sync state. Live updates come from the board's 1m candle. */
export const candles = query({
  args: { symbol: v.string(), tf: timeframe, limit: v.number() },
  returns: v.object({
    candles: v.array(v.object(candleFields)),
    offset: v.number(),
    pending: v.boolean(),
    exhausted: v.boolean(),
  }),
  handler: async (ctx, { symbol, tf, limit }) => {
    const rows = await ctx.db
      .query("candles")
      .withIndex("by_symbol_tf_time", (q) => q.eq("symbol", symbol).eq("tf", tf))
      .order("desc")
      .take(Math.max(10, Math.min(limit, 1500)));
    const meta = await getMeta(ctx, symbol, tf);
    return {
      candles: rows.reverse().map(({ time, open, high, low, close }) => ({ time, open, high, low, close })),
      offset: meta?.offset ?? 0,
      pending: meta?.pendingSince != null,
      exhausted: meta?.exhausted ?? false,
    };
  },
});

/**
 * Makes sure history for a chart is present and current, fetching from the provider when needed.
 * Latest bars are refetched only when the symbol hasn't been streaming continuously since the last
 * sync (while it streams, the feed rolls live candles itself). `olderThan` asks for an older page.
 */
export const ensureHistory = mutation({
  args: { symbol: v.string(), tf: timeframe, olderThan: v.optional(v.number()) },
  returns: v.union(v.literal("fresh"), v.literal("fetching"), v.literal("cooldown"), v.literal("exhausted")),
  handler: async (ctx, { symbol, tf, olderThan }) => {
    if (!getSpec(symbol) || !marketConfig().symbols.includes(symbol)) return "fresh" as const;
    const now = Date.now();
    const meta = await getMeta(ctx, symbol, tf);
    if (olderThan !== undefined && meta?.exhausted) return "exhausted" as const;
    if (olderThan === undefined && !(await needsRefresh(ctx, symbol, tf, now))) return "fresh" as const;

    if (marketConfig().provider === "mock") {
      await storeBars(ctx, symbol, tf, olderThan ?? null, mockKlines(symbol, tf, olderThan ?? null, FETCH_COUNT, now), now);
      return "fresh" as const;
    }
    if (meta?.pendingSince != null && now - meta.pendingSince < PENDING_TIMEOUT_MS) return "fetching" as const;
    if (meta?.failedAt != null && now - meta.failedAt < FAILURE_COOLDOWN_MS) return "cooldown" as const;

    let endSec: number | null = null;
    if (olderThan !== undefined) {
      const oldest = await ctx.db
        .query("candles")
        .withIndex("by_symbol_tf_time", (q) => q.eq("symbol", symbol).eq("tf", tf))
        .first();
      endSec = Math.min(oldest?.time ?? olderThan, olderThan);
    }
    await patchMeta(ctx, symbol, tf, { pendingSince: now });
    await ctx.scheduler.runAfter(0, internal.alltick.fetchHistory, { symbol, tf, endSec, attempt: 0 });
    return "fetching" as const;
  },
});

async function needsRefresh(ctx: MutationCtx, symbol: string, tf: Timeframe, now: number): Promise<boolean> {
  const meta = await getMeta(ctx, symbol, tf);
  if (!meta || meta.syncedAt === 0) return true;
  const b = await readBoard(ctx);
  const since = b.live[symbol];
  if (since !== undefined && feedAlive(b.feed, now) && meta.syncedAt >= since) return false;
  return now - meta.syncedAt > TF_SECONDS[tf] * 1000;
}

async function storeBars(
  ctx: MutationCtx,
  symbol: string,
  tf: Timeframe,
  endSec: number | null,
  bars: Array<{ time: number; open: string; high: string; low: string; close: string }>,
  now: number,
) {
  for (const bar of bars) await upsertCandle(ctx, symbol, tf, bar);
  if (endSec === null) {
    const offset = detectOffset(bars, tf);
    await patchMeta(ctx, symbol, tf, { syncedAt: now, offset, pendingSince: null, failedAt: null });
    if (tf === "1d") {
      // Previous daily close drives the change % column.
      const today = bucketStart(Math.floor(now / 1000), "1d", offset);
      const prev = [...bars].reverse().find((b) => b.time < today);
      const current = bars.find((b) => b.time === today);
      const board = await ensureBoard(ctx);
      const q = board.quotes[symbol];
      if (q && (prev || current)) {
        // Today's bar also seeds the day range, so it covers the whole session, not just our uptime.
        const dayHigh = current ? (q.dayHigh && Number(q.dayHigh) > Number(current.high) ? q.dayHigh : current.high) : q.dayHigh;
        const dayLow = current ? (q.dayLow && Number(q.dayLow) < Number(current.low) ? q.dayLow : current.low) : q.dayLow;
        const next = {
          ...q,
          ...(prev ? { prevClose: prev.close } : {}),
          ...(dayHigh ? { dayHigh } : {}),
          ...(dayLow ? { dayLow } : {}),
        };
        await saveBoard(ctx, board, { quotes: { ...board.quotes, [symbol]: next } });
      }
    }
  } else {
    await patchMeta(ctx, symbol, tf, { pendingSince: null, exhausted: bars.length === 0 });
  }
}

export const storeHistory = internalMutation({
  args: {
    symbol: v.string(),
    tf: timeframe,
    endSec: v.union(v.number(), v.null()),
    bars: v.array(v.object(candleFields)),
  },
  returns: v.null(),
  handler: async (ctx, { symbol, tf, endSec, bars }) => {
    await storeBars(ctx, symbol, tf, endSec, bars, Date.now());
    return null;
  },
});

export const historyFailed = internalMutation({
  args: { symbol: v.string(), tf: timeframe },
  returns: v.null(),
  handler: async (ctx, { symbol, tf }) => {
    await patchMeta(ctx, symbol, tf, { pendingSince: null, failedAt: Date.now() });
    return null;
  },
});

/** Testing aid (simulated feed only): stop all ticks to exercise the stale-price handling. */
export const setOutage = mutation({
  args: { on: v.boolean() },
  returns: v.boolean(),
  handler: async (ctx, { on }) => {
    if (marketConfig().provider !== "mock") return false;
    const board = await ensureBoard(ctx);
    await saveBoard(ctx, board, { feed: { ...board.feed, outage: on } });
    return true;
  },
});

/** Deletes cached candles and sync state in batches (run when the market-data source changes). */
export const purgeMarketData = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const candles = await ctx.db.query("candles").take(2000);
    for (const c of candles) await ctx.db.delete(c._id);
    if (candles.length === 2000) {
      await ctx.scheduler.runAfter(0, internal.market.purgeMarketData, {});
      return null;
    }
    for (const m of await ctx.db.query("historyMeta").take(1000)) await ctx.db.delete(m._id);
    return null;
  },
});
