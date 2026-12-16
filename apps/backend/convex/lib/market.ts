import {
  ACCOUNT_TYPES,
  SYMBOLS,
  accountQuote,
  applyRule,
  customSpreadOf,
  dec,
  feedStateOf,
  pointOf,
  getSpec,
  pickRule,
  resolveRule,
  tierQuote,
  type AccountType,
  type AppliedRule,
  type BidAsk,
  type CustomSpread,
  type RateLookup,
  type RejectCode,
  type SpreadRule,
  type SymbolSpec,
} from "@protrade/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { packQuote, unpackQuote } from "./boardCodec";
import { PRESENCE_TTL_MS, marketConfig } from "./config";

/** The board with its quotes unpacked. */
export type Board = Omit<Doc<"board">, "packed">;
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

function unpackBoard({ packed, ...doc }: Doc<"board">): Board {
  const quotes = { ...doc.quotes };
  for (const [s, q] of Object.entries(packed ?? {})) quotes[s] = unpackQuote(q);
  return { ...doc, quotes };
}

export async function findBoard(ctx: QueryCtx): Promise<Board | null> {
  const doc = await ctx.db.query("board").first();
  return doc && unpackBoard(doc);
}

export async function readBoard(ctx: QueryCtx): Promise<BoardFields> {
  return (await findBoard(ctx)) ?? emptyBoard();
}

export async function ensureBoard(ctx: MutationCtx): Promise<Board> {
  const existing = await findBoard(ctx);
  if (existing) return existing;
  const id = await ctx.db.insert("board", emptyBoard());
  return unpackBoard((await ctx.db.get(id))!);
}

const statusOf = (b: Pick<BoardFields, "live" | "feed">) => ({
  liveSymbols: Object.keys(b.live).sort(),
  connected: b.feed.connected,
  outage: b.feed.outage,
});

/** The only way to change the board: packs the quotes and keeps `feedStatus` in step. Returns the new board. */
export async function saveBoard(ctx: MutationCtx, board: Board, fields: Partial<BoardFields>): Promise<Board> {
  const { quotes, ...rest } = fields;
  await ctx.db.patch(board._id, {
    ...rest,
    ...(quotes ? { quotes: {}, packed: Object.fromEntries(Object.entries(quotes).map(([s, q]) => [s, packQuote(q)])) } : {}),
  });
  const next = { ...board, ...fields };
  const status = statusOf(next);
  if (JSON.stringify(status) !== JSON.stringify(statusOf(board))) {
    const row = await ctx.db.query("feedStatus").first();
    if (row) await ctx.db.patch(row._id, status);
    else await ctx.db.insert("feedStatus", status);
  }
  return next;
}

/** Live symbols and connection state. Reads the board itself only until the first change is recorded. */
export async function readFeedStatus(ctx: QueryCtx): Promise<ReturnType<typeof statusOf>> {
  return (await ctx.db.query("feedStatus").first()) ?? statusOf(await readBoard(ctx));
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

/** A client's own spread: their rules and their group's. Symbols neither covers trade on the board quote. */
export interface ClientSpread {
  groupId: Id<"spreadGroups"> | null;
  rule(symbol: string): AppliedRule | null;
  /** The resolved spread for the app and the admin site, which price it from the board themselves. */
  custom(symbol: string): CustomSpread | null;
}

/** Symbol settings plus spread control, loaded once per transaction. */
export interface Pricing {
  overrides: SymbolOverrides;
  /** The global rules in force (without the all-symbols one while it's switched off). */
  global: SpreadRule[];
  /** Symbol spec with the admin's settings and the base spread: what client and group rules build on. */
  spec(symbol: string): SymbolSpec | undefined;
  /** The same with the global rule applied: what the board is priced with, for everyone without their own rule. */
  boardSpec(symbol: string): SymbolSpec | undefined;
  client(accountId: Id<"accounts">): Promise<ClientSpread>;
}

/** Who spread settings are keyed by: the person, so they cover every wallet of theirs. */
export const spreadClientKey = (acc: Pick<Doc<"accounts">, "_id" | "owner">): string => acc.owner ?? acc._id;

export const globalRules = (doc: Pick<Doc<"spreadGlobal">, "enabled" | "rules"> | null): SpreadRule[] =>
  (doc?.rules ?? []).filter((r) => r.symbol !== null || doc!.enabled);

const NO_CLIENT_SPREAD: ClientSpread = { groupId: null, rule: () => null, custom: () => null };

export async function loadPricing(ctx: QueryCtx): Promise<Pricing> {
  const overrides = await loadOverrides(ctx);
  const global = globalRules(await ctx.db.query("spreadGlobal").first());
  // The feed values every exposed account several times a second: while no client has a spread of
  // their own, skip looking each of them up.
  const anyClients = (await ctx.db.query("spreadClients").first()) !== null;
  const spec = (symbol: string) => {
    const base = getSpec(symbol);
    return base ? mergeSpec(base, overrides[symbol]) : undefined;
  };
  const clients = new Map<Id<"accounts">, Promise<ClientSpread>>();
  const groups = new Map<Id<"spreadGroups">, Promise<Doc<"spreadGroups"> | null>>();
  const load = async (accountId: Id<"accounts">): Promise<ClientSpread> => {
    const acc = await ctx.db.get(accountId);
    if (!acc) return NO_CLIENT_SPREAD;
    const row = await ctx.db
      .query("spreadClients")
      .withIndex("by_clientKey", (q) => q.eq("clientKey", spreadClientKey(acc)))
      .unique();
    if (!row) return NO_CLIENT_SPREAD;
    const { groupId } = row;
    if (groupId && !groups.has(groupId)) groups.set(groupId, ctx.db.get(groupId));
    const group = groupId ? await groups.get(groupId)! : null;
    const rule = (symbol: string) => resolveRule({ client: row.rules, group: group?.rules ?? [] }, symbol);
    return {
      groupId: group ? groupId : null,
      rule,
      custom: (symbol) => {
        const r = rule(symbol);
        const s = spec(symbol);
        return r && s ? customSpreadOf(s, r.rule) : null;
      },
    };
  };
  return {
    overrides,
    global,
    spec,
    boardSpec: (symbol) => {
      const s = spec(symbol);
      return s && applyRule(s, pickRule(global, symbol));
    },
    client: (accountId) => {
      if (!anyClients) return Promise.resolve(NO_CLIENT_SPREAD);
      let hit = clients.get(accountId);
      if (!hit) clients.set(accountId, (hit = load(accountId)));
      return hit;
    },
  };
}

export interface QuoteDetail extends BidAsk {
  rawBid: string | null;
  rawAsk: string | null;
  markupPoints: number | null;
}

/** The prices one account trades on: its type's board quote, or its own when a client or group rule applies. */
export interface AccountPrices {
  lastQuote(symbol: string, type: AccountType): BidAsk | undefined;
  /** The last quote with the market prices it was built from, for the execution log. */
  quoteDetail(symbol: string, type: AccountType): QuoteDetail | undefined;
  tradable(symbol: string, type: AccountType): { ok: true; quote: BidAsk } | { ok: false; code: RejectCode };
}

/** A point-in-time view of prices used by the engine. */
export interface Market {
  now: number;
  pricing: Pricing;
  /** Symbol spec with admin overrides. */
  spec(symbol: string): SymbolSpec | undefined;
  /** New orders are refused while an admin has paused the symbol; closing stays allowed. */
  paused(symbol: string): boolean;
  /** Anything that fills, values or checks an account uses these, never the board directly. */
  forAccount(accountId: Id<"accounts">): Promise<AccountPrices>;
  /** Conversion rates use the last valid quote; they don't need to be tick-fresh. */
  rates: RateLookup;
  /** Null when the symbol has a live price right now, else why it can't be traded. */
  closedReason(symbol: string): RejectCode | null;
}

export function makeMarket(board: Pick<BoardFields, "quotes" | "live" | "feed">, now: number, pricing: Pricing): Market {
  const { spec } = pricing;
  const closedReason = (symbol: string): RejectCode | null => {
    const s = spec(symbol);
    if (!s) return "INVALID_SYMBOL";
    const state = feedStateOf(s, board, now);
    if (state === "closed") return "MARKET_CLOSED";
    if (state === "idle") return "NOT_STREAMING";
    return state !== "live" || !board.quotes[symbol] ? "PRICES_UNAVAILABLE" : null;
  };
  const pricesFor = (client: ClientSpread): AccountPrices => {
    const lastQuote = (symbol: string, type: AccountType): BidAsk | undefined => {
      const q = board.quotes[symbol];
      if (!q) return undefined;
      const own = client.rule(symbol);
      const s = own ? spec(symbol) : undefined;
      return accountQuote(q, type, own && s ? applyRule(s, own.rule) : null);
    };
    return {
      lastQuote,
      quoteDetail(symbol, type) {
        const q = board.quotes[symbol];
        const s = spec(symbol);
        const t = lastQuote(symbol, type);
        if (!q || !s || !t) return undefined;
        const rawBid = q.rawBid ?? null;
        const rawAsk = q.rawAsk ?? null;
        // What this client's spread adds to the market spread, in points.
        const markupPoints =
          rawBid !== null && rawAsk !== null
            ? dec(t.ask).minus(t.bid).minus(dec(rawAsk).minus(rawBid)).div(pointOf(s)).round().toNumber()
            : null;
        return { ...t, rawBid, rawAsk, markupPoints };
      },
      tradable(symbol, type) {
        const code = closedReason(symbol);
        if (code) return { ok: false, code };
        return { ok: true, quote: lastQuote(symbol, type)! };
      },
    };
  };
  return {
    now,
    pricing,
    spec,
    paused: (symbol) => pricing.overrides[symbol]?.tradingPaused === true,
    forAccount: async (accountId) => pricesFor(await pricing.client(accountId)),
    rates: (symbol) => {
      const q = board.quotes[symbol];
      return q ? tierQuote(q, "standard") : undefined;
    },
    closedReason,
  };
}

export async function loadMarket(ctx: QueryCtx): Promise<Market> {
  return makeMarket(await readBoard(ctx), Date.now(), await loadPricing(ctx));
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

/** Admins with a price page of the console open (see `admin/presence.heartbeat`). */
export async function activeAdmins(ctx: QueryCtx, now: number) {
  return await ctx.db
    .query("adminPresence")
    .withIndex("by_seenAt", (q) => q.gte("seenAt", now - PRESENCE_TTL_MS))
    .take(50);
}

/**
 * Chooses which symbols stream when the data plan caps live symbols (AllTick free = 5).
 * Order of claim: what admins are working on, symbols with open positions / pending orders, what users look at now,
 * recently viewed, then defaults.
 */
export function chooseLive(args: {
  /** What admins are working on right now (placing or closing a client's trade): claimed first. */
  admin?: string[];
  exposed: string[];
  focus: string[];
  recent: string[];
  maxLive: number | null;
  /** Symbols the data plan covers; nothing else can stream. */
  available: string[];
}): string[] {
  const ok = new Set(args.available);
  const all = [...new Set([...(args.admin ?? []), ...args.exposed, ...args.focus, ...args.recent, ...DEFAULTS])].filter((s) => ok.has(s));
  return args.maxLive === null ? all : all.slice(0, args.maxLive);
}
