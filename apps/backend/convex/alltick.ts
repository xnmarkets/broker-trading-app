import { v } from "convex/values";
import { clientQuotes, getSpec } from "@protrade/shared";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { RateLimitedError, fetchDepth, fetchKlines } from "./lib/alltick";
import { getMeta } from "./lib/candles";
import { marketConfig } from "./lib/config";
import { ensureBoard, loadOverrides, mergeSpec, readBoard } from "./lib/market";
import { timeframe } from "./schema";

const GATE_KEY = "alltick-rest";
/** Symbols not streaming get a fresh REST snapshot this often. */
const IDLE_REFRESH_MS = 20 * 60_000;

const tickV = v.object({ symbol: v.string(), bid: v.string(), ask: v.string(), ts: v.number() });
const gateV = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), waitMs: v.number(), budget: v.boolean() }),
);

/**
 * Shared REST rate gate: one call per plan interval across every action, and a daily cap
 * (AllTick resets daily limits at midnight UTC+8).
 */
export const claim = internalMutation({
  args: {},
  returns: gateV,
  handler: async (ctx) => {
    const cfg = marketConfig();
    const now = Date.now();
    const day = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
    const row = await ctx.db
      .query("kv")
      .withIndex("by_key", (q) => q.eq("key", GATE_KEY))
      .unique();
    const count = row?.day === day ? row.count : 0;
    if (count >= cfg.restDailyLimit) return { ok: false as const, waitMs: 0, budget: true };
    if (row && now < row.nextAt) return { ok: false as const, waitMs: row.nextAt - now, budget: false };
    const next = { key: GATE_KEY, nextAt: now + cfg.restIntervalMs, day, count: count + 1 };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("kv", next);
    return { ok: true as const };
  },
});

/** Fetches up to 500 bars and stores them. Waits its turn at the rate gate by rescheduling itself. */
export const fetchHistory = internalAction({
  args: { symbol: v.string(), tf: timeframe, endSec: v.union(v.number(), v.null()), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const cfg = marketConfig();
    const gate = await ctx.runMutation(internal.alltick.claim, {});
    if (!gate.ok) {
      if (gate.budget || args.attempt >= 30) {
        await ctx.runMutation(internal.market.historyFailed, { symbol: args.symbol, tf: args.tf });
      } else {
        await ctx.scheduler.runAfter(gate.waitMs + 50, internal.alltick.fetchHistory, { ...args, attempt: args.attempt + 1 });
      }
      return null;
    }
    try {
      const bars = await fetchKlines(cfg, args.symbol, args.tf, args.endSec, 500);
      await ctx.runMutation(internal.market.storeHistory, { symbol: args.symbol, tf: args.tf, endSec: args.endSec, bars });
    } catch (e) {
      if (e instanceof RateLimitedError && args.attempt < 30) {
        await ctx.scheduler.runAfter(cfg.restIntervalMs * 3, internal.alltick.fetchHistory, { ...args, attempt: args.attempt + 1 });
      } else {
        console.warn(`history ${args.symbol} ${args.tf}: ${(e as Error).message}`);
        await ctx.runMutation(internal.market.historyFailed, { symbol: args.symbol, tf: args.tf });
      }
    }
    return null;
  },
});

/** What background REST work is due, most urgent first. */
export const maintenancePlan = internalQuery({
  args: {},
  returns: v.union(
    v.object({ kind: v.literal("snapshot"), symbols: v.array(v.string()) }),
    v.object({ kind: v.literal("daily"), symbol: v.string() }),
    v.object({ kind: v.literal("none") }),
  ),
  handler: async (ctx) => {
    const cfg = marketConfig();
    const board = await readBoard(ctx);
    const now = Date.now();
    const all = cfg.symbols;
    const missing = all.filter((s) => !board.quotes[s]);
    if (missing.length) return { kind: "snapshot" as const, symbols: missing.slice(0, cfg.codesPerRequest) };
    for (const s of all) {
      const meta = await getMeta(ctx, s, "1d");
      if (!meta || now - meta.syncedAt > 20 * 3600_000) {
        if (!meta?.failedAt || now - meta.failedAt > 10 * 60_000) return { kind: "daily" as const, symbol: s };
      }
    }
    const idle = all.filter((s) => board.live[s] === undefined && now - (board.quotes[s]?.at ?? 0) > IDLE_REFRESH_MS);
    if (idle.length) return { kind: "snapshot" as const, symbols: idle.slice(0, cfg.codesPerRequest) };
    return { kind: "none" as const };
  },
});

/** At most one REST call per run: seeds missing quotes, loads daily bars for the change %, refreshes idle symbols. */
export const maintain = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cfg = marketConfig();
    if (cfg.provider !== "alltick") return null;
    const plan = await ctx.runQuery(internal.alltick.maintenancePlan, {});
    if (plan.kind === "none") return null;
    const gate = await ctx.runMutation(internal.alltick.claim, {});
    if (!gate.ok) return null;
    try {
      if (plan.kind === "snapshot") {
        const ticks = await fetchDepth(cfg, plan.symbols);
        await ctx.runMutation(internal.alltick.storeSnapshots, { ticks });
      } else {
        const bars = await fetchKlines(cfg, plan.symbol, "1d", null, 30);
        await ctx.runMutation(internal.market.storeHistory, { symbol: plan.symbol, tf: "1d", endSec: null, bars });
      }
    } catch (e) {
      console.warn(`maintenance ${plan.kind}: ${(e as Error).message}`);
      if (plan.kind === "daily") await ctx.runMutation(internal.market.historyFailed, { symbol: plan.symbol, tf: "1d" });
    }
    return null;
  },
});

/** REST snapshots update prices of symbols that aren't streaming (they don't make a symbol live). */
export const storeSnapshots = internalMutation({
  args: { ticks: v.array(tickV) },
  returns: v.null(),
  handler: async (ctx, { ticks }) => {
    const board = await ensureBoard(ctx);
    const quotes = { ...board.quotes };
    const now = Date.now();
    const overrides = await loadOverrides(ctx);
    for (const t of ticks) {
      const base = getSpec(t.symbol);
      const prev = quotes[t.symbol];
      if (!base || (prev && prev.ts >= t.ts)) continue;
      // The admin's pricing applies to snapshots too, so a snapshot price matches what the stream shows.
      const spec = mergeSpec(base, overrides[t.symbol]);
      const priced = clientQuotes(t, spec, now);
      quotes[t.symbol] = {
        ...(prev ?? {}),
        bid: priced.standard.bid,
        ask: priced.standard.ask,
        tiers: { zero: priced.zero, raw: priced.raw },
        rawBid: t.bid,
        rawAsk: t.ask,
        ts: t.ts,
        at: now,
        streamed: false,
      };
    }
    await ctx.db.patch(board._id, { quotes });
    return null;
  },
});
