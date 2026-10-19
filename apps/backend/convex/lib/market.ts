import {
  ACCOUNT_TYPES,
  SYMBOLS,
  dec,
  feedStateOf,
  pointOf,
  getSpec,
  tierQuote,
  type AccountType,
  type BidAsk,
  type RateLookup,
  type RejectCode,
  type SymbolSpec,
} from "@protrade/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { PRESENCE_TTL_MS, marketConfig } from "./config";

export type Board = Doc<"board">;
export type BoardFields = Omit<Board, "_id" | "_creationTime">;

export function emptyBoard(): BoardFields {
  const cfg = marketConfig();
  return {
    quotes: {},
    live: {},
    recent: [],
    feed: {
      provider: cfg.provider,
      plan: cfg.plan,
      maxLive: cfg.maxLive,
      runnerId: null,
      heartbeatAt: 0,
      connected: false,
      outage: false,
      nextMaintenanceAt: 0,
    },
  };
}

export async function readBoard(ctx: QueryCtx): Promise<BoardFields> {
  return (await ctx.db.query("board").first()) ?? emptyBoard();
}

export async function ensureBoard(ctx: MutationCtx): Promise<Board> {
  const existing = await ctx.db.query("board").first();
  if (existing) return existing;
  const id = await ctx.db.insert("board", emptyBoard());
  return (await ctx.db.get(id))!;
}

/** Admin overrides per symbol (Markets & risk). Missing fields fall back to the shared spec. */
export type SymbolOverrides = Record<string, Omit<Doc<"symbolSettings">, "_id" | "_creationTime" | "symbol" | "note" | "updatedAt">>;

export async function loadOverrides(ctx: QueryCtx): Promise<SymbolOverrides> {
  const out: SymbolOverrides = {};
  for (const row of await ctx.db.query("symbolSettings").take(100)) out[row.symbol] = row;
  return out;
}

/** The shared spec with the admin's overrides applied. */
export function mergeSpec(base: SymbolSpec, o: SymbolOverrides[string] | undefined): SymbolSpec {
  if (!o) return base;
  const pricing = { ...base.pricing };
  // A pre-account-types markup override still prices Standard until `pricing.standard` replaces it.
  if (o.spreadMarkupPoints !== null && o.pricing?.standard?.spreadPoints === undefined) {
    pricing.standard = { ...pricing.standard, spreadPoints: o.spreadMarkupPoints };
  }
  for (const t of ACCOUNT_TYPES) {
    const p = o.pricing?.[t];
    if (p) pricing[t] = { spreadPoints: p.spreadPoints ?? pricing[t].spreadPoints, commissionPerSide: p.commissionPerSide ?? pricing[t].commissionPerSide };
  }
  return {
    ...base,
    pricing,
    ...(o.maxLeverage !== null ? { maxLeverage: o.maxLeverage } : {}),
    ...(o.spreadType !== undefined ? { spreadType: o.spreadType } : {}),
    ...(o.minSpreadPoints !== undefined ? { minSpreadPoints: o.minSpreadPoints } : {}),
    ...(o.maxSpreadPoints !== undefined ? { maxSpreadPoints: o.maxSpreadPoints } : {}),
    ...(o.newsSpreadPoints !== undefined ? { newsSpreadPoints: o.newsSpreadPoints } : {}),
    ...(o.rolloverSpreadPoints !== undefined ? { rolloverSpreadPoints: o.rolloverSpreadPoints } : {}),
    ...(o.newsUntil !== undefined ? { newsUntil: o.newsUntil } : {}),
    ...(o.minLot !== undefined ? { minLot: o.minLot } : {}),
    ...(o.maxLot !== undefined ? { maxLot: o.maxLot } : {}),
    ...(o.tradingHours !== undefined ? { tradingHours: o.tradingHours } : {}),
  };
}

/** `getSpec` plus the admin's overrides; the engine and the quote markup use this. */
export async function specFor(ctx: QueryCtx, symbol: string): Promise<SymbolSpec | undefined> {
  const base = getSpec(symbol);
  if (!base) return undefined;
  const row = await ctx.db
    .query("symbolSettings")
    .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
    .unique();
  return mergeSpec(base, row ?? undefined);
}

export interface QuoteDetail extends BidAsk {
  rawBid: string | null;
  rawAsk: string | null;
  markupPoints: number | null;
}

/** A point-in-time view of prices used by the engine. */
export interface Market {
  now: number;
  /** Symbol spec with admin overrides. */
  spec(symbol: string): SymbolSpec | undefined;
  /** New orders are refused while an admin has paused the symbol; closing stays allowed. */
  paused(symbol: string): boolean;
  /** The last quote an account type trades on (Standard when no type is given). */
  lastQuote(symbol: string, type?: AccountType): BidAsk | undefined;
  /** The last quote with the market prices it was built from, for the execution log. */
  quoteDetail(symbol: string, type?: AccountType): QuoteDetail | undefined;
  /** Conversion rates use the last valid quote; they don't need to be tick-fresh. */
  rates: RateLookup;
  tradable(symbol: string, type?: AccountType): { ok: true; quote: BidAsk } | { ok: false; code: RejectCode };
}

export function makeMarket(
  board: Pick<BoardFields, "quotes" | "live" | "feed">,
  now: number,
  overrides: SymbolOverrides = {},
): Market {
  const lastQuote = (symbol: string, type: AccountType = "standard"): BidAsk | undefined => {
    const q = board.quotes[symbol];
    return q ? tierQuote(q, type) : undefined;
  };
  const spec = (symbol: string) => {
    const base = getSpec(symbol);
    return base ? mergeSpec(base, overrides[symbol]) : undefined;
  };
  return {
    now,
    spec,
    paused: (symbol) => overrides[symbol]?.tradingPaused === true,
    lastQuote,
    quoteDetail(symbol, type = "standard") {
      const q = board.quotes[symbol];
      const s = spec(symbol);
      if (!q || !s) return undefined;
      const t = tierQuote(q, type);
      const rawBid = q.rawBid ?? null;
      const rawAsk = q.rawAsk ?? null;
      // What this account type's spread adds to the market spread, in points.
      const markupPoints =
        rawBid !== null && rawAsk !== null
          ? dec(t.ask).minus(t.bid).minus(dec(rawAsk).minus(rawBid)).div(pointOf(s)).round().toNumber()
          : null;
      return { ...t, rawBid, rawAsk, markupPoints };
    },
    rates: (symbol) => lastQuote(symbol),
    tradable(symbol, type = "standard") {
      const s = spec(symbol);
      if (!s) return { ok: false, code: "INVALID_SYMBOL" };
      const state = feedStateOf(s, board, now);
      if (state === "closed") return { ok: false, code: "MARKET_CLOSED" };
      if (state === "idle") return { ok: false, code: "NOT_STREAMING" };
      const q = lastQuote(symbol, type);
      if (state !== "live" || !q) return { ok: false, code: "PRICES_UNAVAILABLE" };
      return { ok: true, quote: q };
    },
  };
}

export async function loadMarket(ctx: QueryCtx): Promise<Market> {
  return makeMarket(await readBoard(ctx), Date.now(), await loadOverrides(ctx));
}

const DEFAULTS = ["EURUSD", "XAUUSD", "BTCUSD", "GBPUSD", "USDJPY", ...SYMBOLS.map((s) => s.symbol)];

/** Symbols that must stream because someone has a position or pending order in them. */
export async function exposedSymbols(ctx: QueryCtx): Promise<string[]> {
  const out: string[] = [];
  for (const s of SYMBOLS) {
    const hit =
      (await ctx.db
        .query("positions")
        .withIndex("by_symbol", (q) => q.eq("symbol", s.symbol))
        .first()) ??
      (await ctx.db
        .query("orders")
        .withIndex("by_symbol", (q) => q.eq("symbol", s.symbol))
        .first());
    if (hit) out.push(s.symbol);
  }
  return out;
}

export async function activeClients(ctx: QueryCtx, now: number) {
  return await ctx.db
    .query("presence")
    .withIndex("by_seenAt", (q) => q.gte("seenAt", now - PRESENCE_TTL_MS))
    .take(100);
}

/**
 * Chooses which symbols stream when the data plan caps live symbols (AllTick free = 5).
 * Order of claim: symbols with open positions / pending orders, what users look at now,
 * recently viewed, then defaults.
 */
export function chooseLive(args: {
  exposed: string[];
  focus: string[];
  recent: string[];
  maxLive: number | null;
  /** Symbols the data plan covers; nothing else can stream. */
  available: string[];
}): string[] {
  const ok = new Set(args.available);
  const all = [...new Set([...args.exposed, ...args.focus, ...args.recent, ...DEFAULTS])].filter((s) => ok.has(s));
  return args.maxLive === null ? all : all.slice(0, args.maxLive);
}
