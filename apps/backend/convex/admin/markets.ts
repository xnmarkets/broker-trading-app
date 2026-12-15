import { paginationOptsValidator } from "convex/server";
import { v, type Infer } from "convex/values";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO, SYMBOLS, closePriceFor, dec, getSpec, isTimeHHMM, money, pnlUsd, type SpreadRule, type SymbolSpec } from "@protrade/shared";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { marketConfig } from "../lib/config";
import { cancelOrder as cancelOrderTx, closeInTx, typeOf } from "../lib/engine";
import { maskPhone } from "../lib/ids";
import { rateLimiter } from "../lib/limits";
import { customSpreadV } from "../lib/shape";
import { recordSpreadChange, repriceBoard, type StateOf } from "../lib/spreads";
import { activeClients, loadMarket, loadPricing, makeMarket, mergeSpec, readBoard } from "../lib/market";
import { accountType, closeReason, pendingType, side } from "../schema";
import { audit, invalid, requireAdmin, requireReason } from "./lib";
import { pageV } from "./shape";
import { positionView } from "./users";

// Markets & risk (admin section 6.7). Symbol overrides apply to new orders immediately: the engine
// and the quote markup read them through `loadPricing`.

const tierV = v.object({ spreadPoints: v.number(), commissionPerSide: v.string() });
/** The admin-editable part of a symbol's spec (see SymbolSpec in @protrade/shared). */
const settingsV = v.object({
  spreadType: v.union(v.literal("floating"), v.literal("fixed")),
  pricing: v.object({ standard: tierV, zero: tierV, raw: tierV }),
  minSpreadPoints: v.number(),
  maxSpreadPoints: v.union(v.number(), v.null()),
  newsSpreadPoints: v.number(),
  rolloverSpreadPoints: v.number(),
  minLot: v.string(),
  maxLot: v.string(),
  tradingHours: v.union(v.object({ from: v.string(), to: v.string() }), v.null()),
  maxLeverage: v.number(),
});
export type Settings = Infer<typeof settingsV>;

export const settingsOf = (s: SymbolSpec): Settings => ({
  spreadType: s.spreadType,
  pricing: s.pricing,
  minSpreadPoints: s.minSpreadPoints,
  maxSpreadPoints: s.maxSpreadPoints,
  newsSpreadPoints: s.newsSpreadPoints,
  rolloverSpreadPoints: s.rolloverSpreadPoints,
  minLot: s.minLot,
  maxLot: s.maxLot,
  tradingHours: s.tradingHours,
  maxLeverage: s.maxLeverage,
});

export const symbols = query({
  args: {},
  returns: v.array(
    v.object({
      symbol: v.string(),
      name: v.string(),
      type: v.string(),
      digits: v.number(),
      pipSize: v.string(),
      lotStep: v.string(),
      contractSize: v.string(),
      quote: v.string(),
      base: settingsV,
      effective: settingsV,
      newsUntil: v.union(v.number(), v.null()),
      tradingPaused: v.boolean(),
      note: v.union(v.string(), v.null()),
      updatedAt: v.union(v.number(), v.null()),
      covered: v.boolean(),
      openPositions: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const covered = new Set(marketConfig().symbols);
    const overrides = await ctx.db.query("symbolSettings").take(100);
    const out = [];
    for (const s of SYMBOLS) {
      const o = overrides.find((r) => r.symbol === s.symbol);
      const eff = mergeSpec(s, o);
      const open = await ctx.db.query("positions").withIndex("by_symbol", (q) => q.eq("symbol", s.symbol)).take(1000);
      out.push({
        symbol: s.symbol,
        name: s.name,
        type: s.type,
        digits: s.digits,
        pipSize: s.pipSize,
        lotStep: s.lotStep,
        contractSize: s.contractSize,
        quote: s.quote,
        base: settingsOf(s),
        effective: settingsOf(eff),
        newsUntil: eff.newsUntil,
        tradingPaused: o?.tradingPaused ?? false,
        note: o?.note ?? null,
        updatedAt: o?.updatedAt ?? null,
        covered: covered.has(s.symbol),
        openPositions: open.length,
      });
    }
    return out;
  },
});

const isPoints = (n: number) => Number.isInteger(n) && n >= 0 && n <= 1_000_000;
const isUsd = (s: string) => /^\d{1,4}(\.\d{1,2})?$/.test(s) && dec(s).lte(1000);

export function checkSettings(spec: SymbolSpec, x: Settings) {
  for (const t of ACCOUNT_TYPES) {
    if (!isPoints(x.pricing[t].spreadPoints)) throw invalid(`${ACCOUNT_TYPE_INFO[t].name} spread: a whole number of points.`);
    if (!isUsd(x.pricing[t].commissionPerSide)) throw invalid(`${ACCOUNT_TYPE_INFO[t].name} commission: USD per lot per side, 0–1000.`);
  }
  for (const [label, n] of [["Minimum spread", x.minSpreadPoints], ["News spread", x.newsSpreadPoints], ["Rollover spread", x.rolloverSpreadPoints]] as const) {
    if (!isPoints(n)) throw invalid(`${label}: a whole number of points.`);
  }
  if (x.maxSpreadPoints !== null && (!isPoints(x.maxSpreadPoints) || x.maxSpreadPoints < x.minSpreadPoints)) {
    throw invalid("Maximum spread: whole points, at least the minimum spread.");
  }
  const lot = (s: string) => /^\d{1,4}(\.\d{1,2})?$/.test(s) && dec(s).gt(0) && dec(s).mod(spec.lotStep).isZero();
  if (!lot(x.minLot) || !lot(x.maxLot) || dec(x.minLot).gt(x.maxLot)) {
    throw invalid(`Lots: minimum ≤ maximum, in steps of ${spec.lotStep}.`);
  }
  if (x.tradingHours && (!isTimeHHMM(x.tradingHours.from) || !isTimeHHMM(x.tradingHours.to) || x.tradingHours.from === x.tradingHours.to)) {
    throw invalid("Trading hours: two different HH:MM times.");
  }
  if (!Number.isInteger(x.maxLeverage) || x.maxLeverage < 1 || x.maxLeverage > 2000) throw invalid("Max leverage: 1–2000.");
}

/** The overrides to store: only what differs from the default (a field at its default has none). */
export function overridesOf(base: Settings, x: Settings) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const pricing: Record<string, { spreadPoints?: number; commissionPerSide?: string }> = {};
  for (const t of ACCOUNT_TYPES) {
    const p: { spreadPoints?: number; commissionPerSide?: string } = {};
    if (x.pricing[t].spreadPoints !== base.pricing[t].spreadPoints) p.spreadPoints = x.pricing[t].spreadPoints;
    if (!dec(x.pricing[t].commissionPerSide).eq(base.pricing[t].commissionPerSide)) p.commissionPerSide = money(x.pricing[t].commissionPerSide);
    if (Object.keys(p).length) pricing[t] = p;
  }
  const pick = <K extends keyof Settings>(k: K) => (same(x[k], base[k]) ? undefined : x[k]);
  return {
    spreadType: pick("spreadType"),
    pricing: Object.keys(pricing).length ? pricing : undefined,
    minSpreadPoints: pick("minSpreadPoints"),
    maxSpreadPoints: pick("maxSpreadPoints"),
    newsSpreadPoints: pick("newsSpreadPoints"),
    rolloverSpreadPoints: pick("rolloverSpreadPoints"),
    minLot: dec(x.minLot).eq(base.minLot) ? undefined : x.minLot,
    maxLot: dec(x.maxLot).eq(base.maxLot) ? undefined : x.maxLot,
    tradingHours: pick("tradingHours"),
    maxLeverage: x.maxLeverage === base.maxLeverage ? null : x.maxLeverage,
    // Superseded by `pricing`.
    spreadMarkupPoints: null,
    commissionPerLot: null,
  };
}

/** A symbol's spread settings as kept in the spread history (the global rule sits beside them). */
export const symbolSpreadOf = (s: Settings, rule: SpreadRule | null): StateOf<"symbol">["spread"] => ({
  spreadType: s.spreadType,
  standard: s.pricing.standard.spreadPoints,
  zero: s.pricing.zero.spreadPoints,
  raw: s.pricing.raw.spreadPoints,
  minSpreadPoints: s.minSpreadPoints,
  maxSpreadPoints: s.maxSpreadPoints,
  newsSpreadPoints: s.newsSpreadPoints,
  rolloverSpreadPoints: s.rolloverSpreadPoints,
  rule,
});

/** Flattened settings for the audit diff, e.g. { "pricing.zero.commissionPerSide": "3.50" }. */
function flat(x: Record<string, unknown>, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(x)) {
    if (val && typeof val === "object" && !Array.isArray(val) && k !== "tradingHours") Object.assign(out, flat(val as Record<string, unknown>, `${prefix}${k}.`));
    else out[`${prefix}${k}`] = val;
  }
  return out;
}

export const updateSymbol = mutation({
  args: {
    symbol: v.string(),
    tradingPaused: v.boolean(),
    settings: settingsV,
    note: v.union(v.string(), v.null()),
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { symbol, tradingPaused, settings, note: rawNote, reason }) => {
    const me = await requireAdmin(ctx, "markets.manage");
    const why = requireReason(reason);
    const spec = getSpec(symbol);
    if (!spec) throw invalid("Unknown symbol.");
    checkSettings(spec, settings);
    const note = rawNote?.trim() || null;
    const row = await ctx.db.query("symbolSettings").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).unique();
    const beforeSettings = settingsOf(mergeSpec(spec, row ?? undefined));
    const next = { tradingPaused, ...overridesOf(settingsOf(spec), settings), note, updatedAt: Date.now() };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("symbolSettings", { symbol, ...next });
    const before = flat({ tradingPaused: row?.tradingPaused ?? false, ...beforeSettings });
    const after = flat({ tradingPaused, ...settings });
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
    const action = before.tradingPaused !== after.tradingPaused ? (tradingPaused ? "symbol.pause" : "symbol.resume") : "symbol.update";
    await audit(ctx, me, {
      action,
      targetType: "symbol",
      targetId: symbol,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])),
      after: Object.fromEntries(changed.map((k) => [k, after[k]])),
      reason: why,
    });
    // Spread edits made here belong in Spread control's history too, where they can be restored.
    const global = await ctx.db.query("spreadGlobal").first();
    const rule = global?.rules.find((r) => r.symbol === symbol) ?? null;
    const spreadBefore = symbolSpreadOf(beforeSettings, rule);
    const spreadAfter = symbolSpreadOf(settings, rule);
    if (JSON.stringify(spreadBefore) !== JSON.stringify(spreadAfter)) {
      await repriceBoard(ctx);
      await recordSpreadChange(ctx, me.admin, { target: symbol, label: symbol, before: { scope: "symbol", spread: spreadBefore }, after: { scope: "symbol", spread: spreadAfter }, reason: why });
    }
    return null;
  },
});

/**
 * News mode: every account type's spread is at least the news spread until it ends. `minutes`
 * null ends it now.
 */
export const setNewsMode = mutation({
  args: { symbol: v.string(), minutes: v.union(v.number(), v.null()), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { symbol, minutes, reason }) => {
    const me = await requireAdmin(ctx, "markets.manage");
    const why = requireReason(reason);
    if (!getSpec(symbol)) throw invalid("Unknown symbol.");
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60)) throw invalid("News mode: 1 minute to 24 hours.");
    const newsUntil = minutes === null ? null : Date.now() + minutes * 60_000;
    const row = await ctx.db.query("symbolSettings").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).unique();
    const before = row?.newsUntil ?? null;
    if (row) await ctx.db.patch(row._id, { newsUntil, updatedAt: Date.now() });
    else {
      await ctx.db.insert("symbolSettings", {
        symbol,
        tradingPaused: false,
        spreadMarkupPoints: null,
        commissionPerLot: null,
        maxLeverage: null,
        newsUntil,
        note: null,
        updatedAt: Date.now(),
      });
    }
    await audit(ctx, me, {
      action: minutes === null ? "symbol.news_end" : "symbol.news_start",
      targetType: "symbol",
      targetId: symbol,
      before: { newsUntil: before },
      after: { newsUntil },
      reason: why,
    });
    return null;
  },
});

/** Open positions grouped by symbol: net lots, notional at the open price, users exposed. */
export const exposure = query({
  args: {},
  returns: v.array(
    v.object({
      symbol: v.string(),
      positions: v.number(),
      users: v.number(),
      longLots: v.string(),
      shortLots: v.string(),
      netLots: v.string(),
      notionalUsd: v.string(),
      floatingPnl: v.string(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const market = await loadMarket(ctx);
    const out = [];
    for (const s of SYMBOLS) {
      const rows = await ctx.db.query("positions").withIndex("by_symbol", (q) => q.eq("symbol", s.symbol)).take(2000);
      if (rows.length === 0) continue;
      let long = dec(0);
      let short = dec(0);
      let notional = dec(0);
      let pnl = dec(0);
      for (const p of rows) {
        if (p.side === "buy") long = long.plus(p.lots);
        else short = short.plus(p.lots);
        const quoteUsd = s.quote === "USD" ? dec(1) : s.base === "USD" ? dec(1).div(p.openPrice) : dec(0);
        notional = notional.plus(dec(p.lots).mul(s.contractSize).mul(p.openPrice).mul(quoteUsd));
        const q = (await market.forAccount(p.accountId)).lastQuote(p.symbol, typeOf(p));
        if (q) {
          try {
            pnl = pnl.plus(pnlUsd({ spec: market.spec(p.symbol)!, side: p.side, lots: p.lots, openPrice: p.openPrice, closePrice: closePriceFor(p.side, q), rates: market.rates }));
          } catch {
            // no conversion rate: leave it out
          }
        }
      }
      out.push({
        symbol: s.symbol,
        positions: rows.length,
        users: new Set(rows.map((r) => r.accountId)).size,
        longLots: long.toFixed(2),
        shortLots: short.toFixed(2),
        netLots: long.minus(short).toFixed(2),
        notionalUsd: money(notional),
        floatingPnl: money(pnl),
      });
    }
    return out;
  },
});

const globalPositionV = v.object({
  id: v.string(),
  ticket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  openPrice: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.string(),
  commission: v.string(),
  swap: v.string(),
  accountType,
  openedAt: v.number(),
  spread: v.union(customSpreadV, v.null()),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
});

async function withAccount<T extends { accountId: Id<"accounts"> }>(ctx: QueryCtx, rows: T[]) {
  const cache = new Map<string, Doc<"accounts"> | null>();
  const out = [];
  for (const r of rows) {
    if (!cache.has(r.accountId)) cache.set(r.accountId, await ctx.db.get(r.accountId));
    const acc = cache.get(r.accountId);
    out.push({ row: r, accountNumber: acc?.number ?? "—", phone: maskPhone(acc?.phone) });
  }
  return out;
}

export const positions = query({
  args: { paginationOpts: paginationOptsValidator, symbol: v.optional(v.string()) },
  returns: pageV(globalPositionV),
  handler: async (ctx, { paginationOpts, symbol }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = symbol
      ? await ctx.db.query("positions").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("positions").order("desc").paginate(paginationOpts);
    const rows = await withAccount(ctx, res.page);
    const pricing = await loadPricing(ctx);
    const page = [];
    for (const { row, accountNumber, phone } of rows) {
      const spread = (await pricing.client(row.accountId)).custom(row.symbol);
      page.push({ ...positionView(row, spread), accountId: row.accountId, accountNumber, phone });
    }
    return { ...res, page };
  },
});

export const orders = query({
  args: { paginationOpts: paginationOptsValidator, symbol: v.optional(v.string()) },
  returns: pageV(
    v.object({
      id: v.id("orders"),
      ticket: v.string(),
      symbol: v.string(),
      type: pendingType,
      lots: v.string(),
      price: v.string(),
      sl: v.union(v.string(), v.null()),
      tp: v.union(v.string(), v.null()),
      expiresAt: v.union(v.number(), v.null()),
      createdAt: v.number(),
      accountId: v.id("accounts"),
      accountNumber: v.string(),
      phone: v.string(),
    }),
  ),
  handler: async (ctx, { paginationOpts, symbol }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = symbol
      ? await ctx.db.query("orders").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("orders").order("desc").paginate(paginationOpts);
    const rows = await withAccount(ctx, res.page);
    return {
      ...res,
      page: rows.map(({ row: o, accountNumber, phone }) => ({
        id: o._id,
        ticket: o.ticket,
        symbol: o.symbol,
        type: o.type,
        lots: o.lots,
        price: o.price,
        sl: o.sl,
        tp: o.tp,
        expiresAt: o.expiresAt,
        createdAt: o.createdAt,
        accountId: o.accountId,
        accountNumber,
        phone,
      })),
    };
  },
});

export const riskEvents = query({
  args: { paginationOpts: paginationOptsValidator, from: v.optional(v.number()) },
  returns: pageV(
    v.object({
      id: v.id("riskEvents"),
      kind: v.union(v.literal("margin_call"), v.literal("stop_out")),
      marginLevel: v.string(),
      at: v.number(),
      accountId: v.id("accounts"),
      accountNumber: v.string(),
      phone: v.string(),
    }),
  ),
  handler: async (ctx, { paginationOpts, from }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = await ctx.db.query("riskEvents").withIndex("by_at", (q) => q.gte("at", from ?? 0)).order("desc").paginate(paginationOpts);
    const rows = await withAccount(ctx, res.page);
    return {
      ...res,
      page: rows.map(({ row, accountNumber, phone }) => ({ id: row._id, kind: row.kind, marginLevel: row.marginLevel, at: row.at, accountId: row.accountId, accountNumber, phone })),
    };
  },
});

/** Every fill with the market quote, client quote and markup behind it. Newest first. */
export const executions = query({
  args: { paginationOpts: paginationOptsValidator, symbol: v.optional(v.string()), ticket: v.optional(v.string()) },
  returns: pageV(
    v.object({
      id: v.id("executions"),
      at: v.number(),
      ticket: v.union(v.string(), v.null()),
      symbol: v.string(),
      side,
      lots: v.string(),
      action: v.union(v.literal("open"), v.literal("close"), v.literal("reject")),
      accountType,
      reason: v.union(v.literal("market"), v.literal("pending"), closeReason),
      rawBid: v.union(v.string(), v.null()),
      rawAsk: v.union(v.string(), v.null()),
      bid: v.union(v.string(), v.null()),
      ask: v.union(v.string(), v.null()),
      markupPoints: v.union(v.number(), v.null()),
      price: v.union(v.string(), v.null()),
      requestedPrice: v.union(v.string(), v.null()),
      slippage: v.union(v.string(), v.null()),
      commission: v.union(v.string(), v.null()),
      rejectCode: v.union(v.string(), v.null()),
      message: v.union(v.string(), v.null()),
      accountId: v.id("accounts"),
      accountNumber: v.string(),
      phone: v.string(),
    }),
  ),
  handler: async (ctx, { paginationOpts, symbol, ticket }) => {
    await requireAdmin(ctx, "dashboard.view");
    const t = ticket?.trim();
    const res = t
      ? await ctx.db.query("executions").withIndex("by_ticket", (q) => q.eq("ticket", t)).order("desc").paginate(paginationOpts)
      : symbol
        ? await ctx.db.query("executions").withIndex("by_symbol_at", (q) => q.eq("symbol", symbol)).order("desc").paginate(paginationOpts)
        : await ctx.db.query("executions").withIndex("by_at").order("desc").paginate(paginationOpts);
    const rows = await withAccount(ctx, res.page);
    return {
      ...res,
      page: rows.map(({ row: r, accountNumber, phone }) => ({
        id: r._id,
        at: r.at,
        ticket: r.ticket,
        symbol: r.symbol,
        side: r.side,
        lots: r.lots,
        action: r.action,
        accountType: r.accountType ?? "standard",
        reason: r.reason,
        rawBid: r.rawBid,
        rawAsk: r.rawAsk,
        bid: r.bid,
        ask: r.ask,
        markupPoints: r.markupPoints,
        price: r.price,
        requestedPrice: r.requestedPrice ?? null,
        slippage: r.slippage ?? null,
        commission: r.commission ?? null,
        rejectCode: r.rejectCode ?? null,
        message: r.message ?? null,
        accountId: r.accountId,
        accountNumber,
        phone,
      })),
    };
  },
});

export const feedStatus = query({
  args: {},
  returns: v.object({
    provider: v.union(v.literal("alltick"), v.literal("mock")),
    plan: v.string(),
    licensedSymbols: v.array(v.string()),
    connected: v.boolean(),
    runnerActive: v.boolean(),
    heartbeatAt: v.number(),
    outage: v.boolean(),
    liveSymbols: v.array(v.string()),
    maxLive: v.union(v.number(), v.null()),
    restCallsToday: v.union(v.number(), v.null()),
    restDailyLimit: v.union(v.number(), v.null()),
    clientsOnline: v.number(),
    tokenSet: v.boolean(),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const cfg = marketConfig();
    const b = await readBoard(ctx);
    const gate = await ctx.db.query("kv").withIndex("by_key", (q) => q.eq("key", "alltick-rest")).unique();
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const now = Date.now();
    return {
      provider: cfg.provider,
      plan: cfg.plan,
      licensedSymbols: cfg.symbols,
      connected: b.feed.connected,
      runnerActive: b.feed.runnerId !== null && now - b.feed.heartbeatAt < 12_000,
      heartbeatAt: b.feed.heartbeatAt,
      outage: b.feed.outage,
      liveSymbols: Object.keys(b.live),
      maxLive: cfg.maxLive,
      restCallsToday: cfg.provider === "alltick" ? (gate?.day === today ? gate.count : 0) : null,
      restDailyLimit: cfg.provider === "alltick" ? cfg.restDailyLimit : null,
      clientsOnline: (await activeClients(ctx, now)).length,
      tokenSet: cfg.token !== "",
    };
  },
});

export const purgeCandles = mutation({
  args: { symbol: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { symbol, reason }) => {
    const me = await requireAdmin(ctx, "markets.manage");
    const why = requireReason(reason);
    if (!getSpec(symbol)) throw invalid("Unknown symbol.");
    await audit(ctx, me, { action: "feed.purge_candles", targetType: "symbol", targetId: symbol, reason: why });
    await ctx.scheduler.runAfter(0, internal.admin.markets.purgeBatch, { symbol });
    return null;
  },
});

export const purgeBatch = internalMutation({
  args: { symbol: v.string() },
  returns: v.null(),
  handler: async (ctx, { symbol }) => {
    let deleted = 0;
    for (const tf of ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const) {
      const rows = await ctx.db.query("candles").withIndex("by_symbol_tf_time", (q) => q.eq("symbol", symbol).eq("tf", tf)).take(500);
      for (const r of rows) await ctx.db.delete(r._id);
      deleted += rows.length;
      if (deleted >= 1500) break;
    }
    if (deleted > 0) {
      await ctx.scheduler.runAfter(0, internal.admin.markets.purgeBatch, { symbol });
      return null;
    }
    for (const tf of ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const) {
      const meta = await ctx.db.query("historyMeta").withIndex("by_symbol_tf", (q) => q.eq("symbol", symbol).eq("tf", tf)).unique();
      if (meta) await ctx.db.delete(meta._id);
    }
    return null;
  },
});

// ---------------- outage: close all at the last valid price ----------------

/** What "close all" would do right now: shown in the confirmation dialog. */
export const outagePreview = query({
  args: { symbol: v.optional(v.string()) },
  returns: v.object({
    positions: v.number(),
    users: v.number(),
    pendingOrders: v.number(),
    totalPnl: v.string(),
    quotes: v.array(v.object({ symbol: v.string(), bid: v.union(v.string(), v.null()), ask: v.union(v.string(), v.null()), at: v.union(v.number(), v.null()), positions: v.number() })),
  }),
  handler: async (ctx, { symbol }) => {
    await requireAdmin(ctx, "markets.manage");
    const board = await readBoard(ctx);
    const market = makeMarket(board, Date.now(), await loadPricing(ctx));
    const symbols = symbol ? [symbol] : SYMBOLS.map((s) => s.symbol);
    let positions = 0;
    let orders = 0;
    let total = dec(0);
    const users = new Set<string>();
    const quotes = [];
    for (const s of symbols) {
      const rows = await ctx.db.query("positions").withIndex("by_symbol", (q) => q.eq("symbol", s)).take(2000);
      const pend = await ctx.db.query("orders").withIndex("by_symbol", (q) => q.eq("symbol", s)).take(2000);
      orders += pend.length;
      const q = board.quotes[s];
      if (rows.length === 0 && !symbol) continue;
      positions += rows.length;
      for (const p of rows) {
        users.add(p.accountId);
        const pq = (await market.forAccount(p.accountId)).lastQuote(s, typeOf(p));
        if (!pq) continue;
        try {
          total = total.plus(pnlUsd({ spec: market.spec(s)!, side: p.side, lots: p.lots, openPrice: p.openPrice, closePrice: closePriceFor(p.side, pq), rates: market.rates }));
        } catch {
          // no conversion rate
        }
      }
      quotes.push({ symbol: s, bid: q?.bid ?? null, ask: q?.ask ?? null, at: q?.at ?? null, positions: rows.length });
    }
    return { positions, users: users.size, pendingOrders: orders, totalPnl: money(total), quotes };
  },
});

const BATCH = 150;

/**
 * Feed outage: closes every open position (all symbols or one) at the last valid quote (buys at the
 * bid, sells at the ask) and cancels pending orders; every affected user gets a notification.
 * Naturally idempotent: a second run finds nothing left to close. Large books run in batches.
 */
export const closeAllAtLastPrice = mutation({
  args: { symbol: v.optional(v.string()), reason: v.string() },
  returns: v.object({ closed: v.number(), cancelled: v.number(), continuing: v.boolean(), skipped: v.array(v.string()) }),
  handler: async (ctx, { symbol, reason }) => {
    const me = await requireAdmin(ctx, "markets.manage");
    const why = requireReason(reason);
    if (symbol && !getSpec(symbol)) throw invalid("Unknown symbol.");
    await rateLimiter.limit(ctx, "outage", { key: me.admin._id, throws: true });
    const res = await closeBatch(ctx, symbol);
    await audit(ctx, me, {
      action: "outage.close_all",
      targetType: "symbol",
      targetId: symbol ?? "ALL",
      after: { closedPositions: res.closed, cancelledOrders: res.cancelled, profitVirtualUsd: res.profit, skippedNoQuote: res.skipped, continuing: res.continuing },
      reason: why,
    });
    if (res.continuing) await ctx.scheduler.runAfter(0, internal.admin.markets.closeAllContinue, { symbol, adminEmail: me.admin.email });
    return { closed: res.closed, cancelled: res.cancelled, continuing: res.continuing, skipped: res.skipped };
  },
});

export const closeAllContinue = internalMutation({
  args: { symbol: v.optional(v.string()), adminEmail: v.string() },
  returns: v.null(),
  handler: async (ctx, { symbol, adminEmail }) => {
    const res = await closeBatch(ctx, symbol);
    await audit(ctx, { system: `outage (started by ${adminEmail})` }, {
      action: "outage.close_all.batch",
      targetType: "symbol",
      targetId: symbol ?? "ALL",
      after: { closedPositions: res.closed, cancelledOrders: res.cancelled, profitVirtualUsd: res.profit },
    });
    if (res.continuing) await ctx.scheduler.runAfter(0, internal.admin.markets.closeAllContinue, { symbol, adminEmail });
    return null;
  },
});

async function closeBatch(ctx: MutationCtx, symbol: string | undefined) {
  const board = await readBoard(ctx);
  const market = makeMarket(board, Date.now(), await loadPricing(ctx));
  const symbols = symbol ? [symbol] : SYMBOLS.map((s) => s.symbol);
  let closed = 0;
  let cancelled = 0;
  let profit = dec(0);
  let budget = BATCH;
  const skipped: string[] = [];
  for (const s of symbols) {
    const rows = await ctx.db.query("positions").withIndex("by_symbol", (x) => x.eq("symbol", s)).take(budget + 1);
    if (rows.length > 0 && !board.quotes[s]) {
      skipped.push(s);
      continue;
    }
    for (const p of rows.slice(0, budget)) {
      const q = (await market.forAccount(p.accountId)).lastQuote(s, typeOf(p))!;
      const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, q), "outage");
      profit = profit.plus(trade.profit);
      closed++;
    }
    budget -= Math.min(rows.length, budget);
    const pend = await ctx.db.query("orders").withIndex("by_symbol", (x) => x.eq("symbol", s)).take(Math.max(0, budget));
    for (const o of pend) {
      await cancelOrderTx(ctx, o.accountId, o._id);
      cancelled++;
    }
    budget -= pend.length;
    if (budget <= 0) return { closed, cancelled, profit: money(profit), skipped, continuing: true };
  }
  return { closed, cancelled, profit: money(profit), skipped, continuing: false };
}

