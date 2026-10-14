import {
  SYMBOLS,
  feedStateOf,
  getSpec,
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
export type SymbolOverrides = Record<
  string,
  Pick<Doc<"symbolSettings">, "tradingPaused" | "spreadMarkupPoints" | "commissionPerLot" | "maxLeverage">
>;

export async function loadOverrides(ctx: QueryCtx): Promise<SymbolOverrides> {
  const out: SymbolOverrides = {};
  for (const row of await ctx.db.query("symbolSettings").take(100)) out[row.symbol] = row;
  return out;
}

/** The shared spec with the admin's overrides applied. */
export function mergeSpec(base: SymbolSpec, o: SymbolOverrides[string] | undefined): SymbolSpec {
  if (!o) return base;
  return {
    ...base,
    ...(o.spreadMarkupPoints !== null ? { spreadMarkupPoints: o.spreadMarkupPoints } : {}),
    ...(o.commissionPerLot !== null ? { commissionPerLot: o.commissionPerLot } : {}),
    ...(o.maxLeverage !== null ? { maxLeverage: o.maxLeverage } : {}),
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

/** A point-in-time view of prices used by the engine. */
export interface Market {
  now: number;
  /** Symbol spec with admin overrides. */
  spec(symbol: string): SymbolSpec | undefined;
  /** New orders are refused while an admin has paused the symbol; closing stays allowed. */
  paused(symbol: string): boolean;
  lastQuote(symbol: string): BidAsk | undefined;
  /** Conversion rates use the last valid quote; they don't need to be tick-fresh. */
  rates: RateLookup;
  tradable(symbol: string): { ok: true; quote: BidAsk } | { ok: false; code: RejectCode };
}

export function makeMarket(
  board: Pick<BoardFields, "quotes" | "live" | "feed">,
  now: number,
  overrides: SymbolOverrides = {},
): Market {
  const lastQuote = (symbol: string): BidAsk | undefined => {
    const q = board.quotes[symbol];
    return q ? { bid: q.bid, ask: q.ask } : undefined;
  };
  return {
    now,
    spec(symbol) {
      const base = getSpec(symbol);
      return base ? mergeSpec(base, overrides[symbol]) : undefined;
    },
    paused: (symbol) => overrides[symbol]?.tradingPaused === true,
    lastQuote,
    rates: lastQuote,
    tradable(symbol) {
      const spec = getSpec(symbol);
      if (!spec) return { ok: false, code: "INVALID_SYMBOL" };
      const state = feedStateOf(spec, board, now);
      if (state === "closed") return { ok: false, code: "MARKET_CLOSED" };
      if (state === "idle") return { ok: false, code: "NOT_STREAMING" };
      const q = lastQuote(symbol);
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
