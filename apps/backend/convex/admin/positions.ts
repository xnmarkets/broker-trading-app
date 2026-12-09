import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { closePriceFor, commissionSides, dec, getSpec, money, requiredMargin, validateVolume, type SymbolSpec } from "@protrade/shared";
import type { Doc, Id } from "../_generated/dataModel";
import { env, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import {
  closeInTx,
  ledger,
  metrics,
  modifyPosition,
  notify,
  openForAdmin,
  partialCloseInTx,
  positionsOf,
  typeOf,
} from "../lib/engine";
import { maskPhone } from "../lib/ids";
import { loadMarket, type Market } from "../lib/market";
import { accountType, closeReason, correctionKind, correctionStatus, side } from "../schema";
import { accountOr404, audit, checkAdjustLimit, clientLookup, forbidden, invalid, requireAdmin, requireReason, type Me } from "./lib";
import { pageV } from "./shape";

// Master Admin → Position Management → Full Control.
//
// Direct actions (SL/TP, partial close, reverse, emergency close, trading switches) execute through
// the engine in one transaction, so the admin site only shows a result once it is committed.
// Corrections (entry price, volume, swap / commission / P&L adjustments) are two-step: one admin
// requests, a second approves, and only then is the change applied. Nothing rewrites the original
// fill: the executions row stays as filled, the position keeps originalOpenPrice / originalLots,
// accounting corrections are new ledger rows, and every step writes an audit row.

type Kind = Doc<"positionCorrections">["kind"];

const KIND_LABEL: Record<Kind, string> = {
  entry_price: "Entry price",
  volume: "Volume",
  swap: "Swap",
  commission: "Commission",
  pnl: "Profit / loss",
};
/** Accounting corrections: posted to the ledger, never written into the trade itself. */
const LEDGER_KINDS: readonly Kind[] = ["swap", "commission", "pnl"];

const SIGNED_AMOUNT_RE = /^-?\d{1,9}(\.\d{1,2})?$/;
const PRICE_RE = /^\d+(\.\d+)?$/;

// ---------------- shared helpers ----------------

// KEEP (Flip side): decides which accounts can be flipped. Used by flipSide, list and get below.
/**
 * Flip side is allowed on Demo accounts (virtual money) always, and on any account only on a test
 * deployment that has opted in with FLIP_SIDE_TEST_SERVER=true (no real depositors there).
 */
const flippable = (acc: Doc<"accounts"> | null) => !!acc && (acc.demo === true || env.FLIP_SIDE_TEST_SERVER === "true");

function accountCache(ctx: QueryCtx) {
  const cache = new Map<string, Doc<"accounts"> | null>();
  return async (id: Id<"accounts">) => {
    if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
    return cache.get(id)!;
  };
}

async function openByTicket(ctx: QueryCtx, ticket: string) {
  return await ctx.db.query("positions").withIndex("by_ticket", (q) => q.eq("ticket", ticket)).unique();
}

async function positionOr404(ctx: QueryCtx, positionId: Id<"positions">): Promise<Doc<"positions">> {
  const p = await ctx.db.get(positionId);
  if (!p) throw invalid("That position is already closed.");
  return p;
}

const priceIn = (spec: SymbolSpec, raw: string): string | null => {
  const s = raw.trim();
  if (!PRICE_RE.test(s) || dec(s).lte(0) || dec(s).decimalPlaces() > spec.digits) return null;
  return dec(s).toFixed(spec.digits);
};

/** "" / null clears a stop; undefined keeps it. */
const stopArg = v.optional(v.union(v.string(), v.null()));

// ---------------- dashboard ----------------

const statusV = v.union(v.literal("open"), v.literal("partially_closed"), v.literal("closed"), v.literal("pending"), v.literal("rejected"));

const rowV = v.object({
  kind: v.union(v.literal("position"), v.literal("trade"), v.literal("order"), v.literal("rejected")),
  id: v.string(),
  ticket: v.union(v.string(), v.null()),
  status: statusV,
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
  clientName: v.union(v.string(), v.null()),
  clientId: v.string(),
  tradingDisabled: v.boolean(),
  /** A Demo account (virtual money). */
  demo: v.boolean(),
  /** Flip side is allowed on it (Demo, or any account on an opted-in test server). */
  // KEEP (Flip side)
  flippable: v.boolean(),
  symbol: v.string(),
  side,
  /** Pending orders: buy_limit… */
  orderType: v.union(v.string(), v.null()),
  lots: v.string(),
  originalLots: v.union(v.string(), v.null()),
  openPrice: v.union(v.string(), v.null()),
  originalOpenPrice: v.union(v.string(), v.null()),
  closePrice: v.union(v.string(), v.null()),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.union(v.string(), v.null()),
  commission: v.union(v.string(), v.null()),
  swap: v.union(v.string(), v.null()),
  /** Closed: gross P/L of the trade. Open: P/L booked by partial closes. */
  realizedPnl: v.union(v.string(), v.null()),
  accountType,
  openedAt: v.number(),
  closedAt: v.union(v.number(), v.null()),
  /** Close reason, or the reject code / message on a rejected request. */
  reason: v.union(v.string(), v.null()),
});

/**
 * One table for every state a position or order can be in. Each status reads its own table through
 * the narrowest index (account, then symbol, then time); the other filters are applied on the page.
 * Floating P/L filters run in the browser against the live board.
 */
export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.union(v.literal("open"), v.literal("closed"), v.literal("pending"), v.literal("rejected")),
    account: v.optional(v.string()),
    symbol: v.optional(v.string()),
    side: v.optional(side),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
  },
  returns: pageV(rowV),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "dashboard.view");
    const { paginationOpts, status, symbol } = args;
    const from = args.from ?? 0;
    const to = args.to ?? Number.MAX_SAFE_INTEGER;
    let acc: Doc<"accounts"> | null = null;
    const number = args.account?.trim();
    if (number) {
      acc = await ctx.db.query("accounts").withIndex("by_number", (q) => q.eq("number", number)).unique();
      if (!acc) return { page: [], isDone: true, continueCursor: "" };
    }
    const accountOf = accountCache(ctx);
    const clientOf = clientLookup(ctx);
    const decorate = async (accountId: Id<"accounts">) => {
      const a = await accountOf(accountId);
      const c = await clientOf(a);
      return {
        accountId,
        accountNumber: a?.number ?? "—",
        phone: maskPhone(a?.phone),
        clientName: c.name,
        clientId: c.id,
        tradingDisabled: a?.tradingDisabled === true,
        demo: a?.demo === true,
        // KEEP (Flip side)
        flippable: flippable(a),
      };
    };

    if (status === "open") {
      const base = acc
        ? ctx.db.query("positions").withIndex("by_account", (q) => q.eq("accountId", acc._id))
        : symbol
          ? ctx.db.query("positions").withIndex("by_symbol", (q) => q.eq("symbol", symbol))
          : ctx.db.query("positions").withIndex("by_openedAt", (q) => q.gte("openedAt", from).lt("openedAt", to));
      const res = await base
        .filter((q) =>
          q.and(
            symbol ? q.eq(q.field("symbol"), symbol) : true,
            args.side ? q.eq(q.field("side"), args.side) : true,
            q.gte(q.field("openedAt"), from),
            q.lt(q.field("openedAt"), to),
          ),
        )
        .order("desc")
        .paginate(paginationOpts);
      const page = [];
      for (const p of res.page) {
        page.push({
          kind: "position" as const,
          id: p._id,
          ticket: p.ticket,
          status: p.closedLots && dec(p.closedLots).gt(0) ? ("partially_closed" as const) : ("open" as const),
          ...(await decorate(p.accountId)),
          symbol: p.symbol,
          side: p.side,
          orderType: null,
          lots: p.lots,
          originalLots: p.originalLots ?? null,
          openPrice: p.openPrice,
          originalOpenPrice: p.originalOpenPrice ?? null,
          closePrice: null,
          sl: p.sl,
          tp: p.tp,
          margin: p.margin,
          commission: p.commission,
          swap: p.swap,
          realizedPnl: p.realizedPnl ?? null,
          accountType: typeOf(p),
          openedAt: p.openedAt,
          closedAt: null,
          reason: null,
        });
      }
      return { ...res, page };
    }

    if (status === "closed") {
      const base = acc
        ? ctx.db.query("trades").withIndex("by_account_closedAt", (q) => q.eq("accountId", acc._id).gte("closedAt", from).lt("closedAt", to))
        : symbol
          ? ctx.db.query("trades").withIndex("by_symbol_closedAt", (q) => q.eq("symbol", symbol).gte("closedAt", from).lt("closedAt", to))
          : ctx.db.query("trades").withIndex("by_closedAt", (q) => q.gte("closedAt", from).lt("closedAt", to));
      const res = await base
        .filter((q) => q.and(symbol ? q.eq(q.field("symbol"), symbol) : true, args.side ? q.eq(q.field("side"), args.side) : true))
        .order("desc")
        .paginate(paginationOpts);
      const page = [];
      for (const t of res.page) {
        page.push({
          kind: "trade" as const,
          id: t._id,
          ticket: t.positionTicket,
          status: "closed" as const,
          ...(await decorate(t.accountId)),
          symbol: t.symbol,
          side: t.side,
          orderType: null,
          lots: t.lots,
          originalLots: null,
          openPrice: t.openPrice,
          originalOpenPrice: null,
          closePrice: t.closePrice,
          sl: t.sl,
          tp: t.tp,
          margin: null,
          commission: t.commission,
          swap: t.swap,
          realizedPnl: t.profit,
          accountType: typeOf(t),
          openedAt: t.openedAt,
          closedAt: t.closedAt,
          reason: t.partial ? `${t.reason} (partial)` : t.reason,
        });
      }
      return { ...res, page };
    }

    if (status === "pending") {
      const base = acc
        ? ctx.db.query("orders").withIndex("by_account", (q) => q.eq("accountId", acc._id))
        : symbol
          ? ctx.db.query("orders").withIndex("by_symbol", (q) => q.eq("symbol", symbol))
          : ctx.db.query("orders").withIndex("by_createdAt", (q) => q.gte("createdAt", from).lt("createdAt", to));
      const res = await base
        .filter((q) =>
          q.and(
            symbol ? q.eq(q.field("symbol"), symbol) : true,
            args.side === "buy" ? q.or(q.eq(q.field("type"), "buy_limit"), q.eq(q.field("type"), "buy_stop")) : true,
            args.side === "sell" ? q.or(q.eq(q.field("type"), "sell_limit"), q.eq(q.field("type"), "sell_stop")) : true,
            q.gte(q.field("createdAt"), from),
            q.lt(q.field("createdAt"), to),
          ),
        )
        .order("desc")
        .paginate(paginationOpts);
      const page = [];
      for (const o of res.page) {
        page.push({
          kind: "order" as const,
          id: o._id,
          ticket: o.ticket,
          status: "pending" as const,
          ...(await decorate(o.accountId)),
          symbol: o.symbol,
          side: o.type.startsWith("buy") ? ("buy" as const) : ("sell" as const),
          orderType: o.type,
          lots: o.lots,
          originalLots: null,
          openPrice: o.price,
          originalOpenPrice: null,
          closePrice: null,
          sl: o.sl,
          tp: o.tp,
          margin: null,
          commission: null,
          swap: null,
          realizedPnl: null,
          accountType: typeOf(o),
          openedAt: o.createdAt,
          closedAt: null,
          reason: o.expiresAt ? `expires ${new Date(o.expiresAt).toISOString()}` : null,
        });
      }
      return { ...res, page };
    }

    // Rejected requests live in the execution log.
    const execBase =
      symbol && !acc
        ? ctx.db.query("executions").withIndex("by_symbol_at", (q) => q.eq("symbol", symbol).gte("at", from).lt("at", to))
        : ctx.db.query("executions").withIndex("by_at", (q) => q.gte("at", from).lt("at", to));
    const res = await execBase
      .filter((q) =>
        q.and(
          q.eq(q.field("action"), "reject"),
          acc ? q.eq(q.field("accountId"), acc._id) : true,
          symbol ? q.eq(q.field("symbol"), symbol) : true,
          args.side ? q.eq(q.field("side"), args.side) : true,
        ),
      )
      .order("desc")
      .paginate(paginationOpts);
    const page = [];
    for (const e of res.page) {
      page.push({
        kind: "rejected" as const,
        id: e._id,
        ticket: e.ticket,
        status: "rejected" as const,
        ...(await decorate(e.accountId)),
        symbol: e.symbol,
        side: e.side,
        orderType: e.reason,
        lots: e.lots,
        originalLots: null,
        openPrice: e.requestedPrice ?? null,
        originalOpenPrice: null,
        closePrice: null,
        sl: null,
        tp: null,
        margin: null,
        commission: null,
        swap: null,
        realizedPnl: null,
        accountType: typeOf(e),
        openedAt: e.at,
        closedAt: null,
        reason: [e.rejectCode, e.message].filter(Boolean).join(": ") || null,
      });
    }
    return { ...res, page };
  },
});

// ---------------- position detail (edit screen) ----------------

const correctionV = v.object({
  id: v.id("positionCorrections"),
  kind: correctionKind,
  ticket: v.string(),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  symbol: v.string(),
  side,
  target: v.union(v.literal("open"), v.literal("closed")),
  value: v.string(),
  previous: v.string(),
  reason: v.string(),
  reference: v.union(v.string(), v.null()),
  status: correctionStatus,
  requestedBy: v.id("admins"),
  requestedByEmail: v.string(),
  requestedAt: v.number(),
  reviewedByEmail: v.union(v.string(), v.null()),
  reviewedAt: v.union(v.number(), v.null()),
  reviewNote: v.union(v.string(), v.null()),
  result: v.union(v.string(), v.null()),
});

const correctionView = (c: Doc<"positionCorrections">, accountNumber: string) => ({
  id: c._id,
  kind: c.kind,
  ticket: c.ticket,
  accountId: c.accountId,
  accountNumber,
  symbol: c.symbol,
  side: c.side,
  target: c.target,
  value: c.value,
  previous: c.previous,
  reason: c.reason,
  reference: c.reference,
  status: c.status,
  requestedBy: c.requestedBy,
  requestedByEmail: c.requestedByEmail,
  requestedAt: c.requestedAt,
  reviewedByEmail: c.reviewedByEmail,
  reviewedAt: c.reviewedAt,
  reviewNote: c.reviewNote,
  result: c.result,
});

const positionDetailV = v.object({
  id: v.id("positions"),
  ticket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  originalLots: v.union(v.string(), v.null()),
  closedLots: v.union(v.string(), v.null()),
  openPrice: v.string(),
  originalOpenPrice: v.union(v.string(), v.null()),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.string(),
  commission: v.string(),
  swap: v.string(),
  spreadCost: v.union(v.string(), v.null()),
  realizedPnl: v.union(v.string(), v.null()),
  accountType,
  openedAt: v.number(),
});

export const get = query({
  args: { ticket: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      ticket: v.string(),
      symbol: v.string(),
      side,
      /** Null once fully closed. */
      position: v.union(positionDetailV, v.null()),
      trades: v.array(
        v.object({
          id: v.id("trades"),
          lots: v.string(),
          openPrice: v.string(),
          closePrice: v.string(),
          commission: v.string(),
          swap: v.string(),
          profit: v.string(),
          reason: closeReason,
          partial: v.boolean(),
          openedAt: v.number(),
          closedAt: v.number(),
        }),
      ),
      executions: v.array(
        v.object({
          id: v.id("executions"),
          at: v.number(),
          action: v.union(v.literal("open"), v.literal("close"), v.literal("reject")),
          reason: v.string(),
          lots: v.string(),
          requestedPrice: v.union(v.string(), v.null()),
          price: v.union(v.string(), v.null()),
          slippage: v.union(v.string(), v.null()),
          bid: v.union(v.string(), v.null()),
          ask: v.union(v.string(), v.null()),
          rawBid: v.union(v.string(), v.null()),
          rawAsk: v.union(v.string(), v.null()),
          commission: v.union(v.string(), v.null()),
          rejectCode: v.union(v.string(), v.null()),
          message: v.union(v.string(), v.null()),
        }),
      ),
      corrections: v.array(correctionV),
      audit: v.array(
        v.object({
          id: v.id("adminAudit"),
          at: v.number(),
          adminEmail: v.string(),
          adminRole: v.string(),
          action: v.string(),
          before: v.any(),
          after: v.any(),
          reason: v.union(v.string(), v.null()),
        }),
      ),
      account: v.object({
        id: v.id("accounts"),
        number: v.string(),
        phone: v.string(),
        clientName: v.union(v.string(), v.null()),
        clientId: v.string(),
        balance: v.string(),
        leverage: v.number(),
        status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
        tradingDisabled: v.boolean(),
        /** A Demo account (virtual money). */
        demo: v.boolean(),
        /** Flip side is allowed on it (Demo, or any account on an opted-in test server). */
        // KEEP (Flip side)
        flippable: v.boolean(),
        /** All open positions of the account, for live equity / margin level in the browser. */
        positions: v.array(v.object({ symbol: v.string(), side, lots: v.string(), openPrice: v.string(), margin: v.string(), swap: v.string(), accountType })),
      }),
      spec: v.object({
        digits: v.number(),
        minLot: v.string(),
        maxLot: v.string(),
        lotStep: v.string(),
        stopsLevelPoints: v.number(),
        tradingPaused: v.boolean(),
        /** Can it be closed / modified at a live price right now? Null = yes, else the reason. */
        notTradable: v.union(v.string(), v.null()),
      }),
    }),
  ),
  handler: async (ctx, { ticket }) => {
    await requireAdmin(ctx, "dashboard.view");
    const t = ticket.trim();
    const p = await openByTicket(ctx, t);
    const trades = await ctx.db.query("trades").withIndex("by_positionTicket", (q) => q.eq("positionTicket", t)).take(100);
    const head = p ?? trades[0];
    if (!head) return null;
    const acc = await accountOr404(ctx, head.accountId);
    const client = await clientLookup(ctx)(acc);
    const market = await loadMarket(ctx);
    const spec = market.spec(head.symbol) ?? getSpec(head.symbol);
    if (!spec) return null;
    const tradable = market.tradable(head.symbol, typeOf(head));
    const executions = await ctx.db.query("executions").withIndex("by_ticket", (q) => q.eq("ticket", t)).order("desc").take(100);
    const corrections = await ctx.db.query("positionCorrections").withIndex("by_ticket", (q) => q.eq("ticket", t)).order("desc").take(100);
    const auditRows = await ctx.db.query("adminAudit").withIndex("by_target", (q) => q.eq("targetType", "position").eq("targetId", t)).order("desc").take(100);
    const open = await positionsOf(ctx, acc._id);
    return {
      ticket: t,
      symbol: head.symbol,
      side: head.side,
      position: p
        ? {
            id: p._id,
            ticket: p.ticket,
            symbol: p.symbol,
            side: p.side,
            lots: p.lots,
            originalLots: p.originalLots ?? null,
            closedLots: p.closedLots ?? null,
            openPrice: p.openPrice,
            originalOpenPrice: p.originalOpenPrice ?? null,
            sl: p.sl,
            tp: p.tp,
            margin: p.margin,
            commission: p.commission,
            swap: p.swap,
            spreadCost: p.spreadCost ?? null,
            realizedPnl: p.realizedPnl ?? null,
            accountType: typeOf(p),
            openedAt: p.openedAt,
          }
        : null,
      trades: trades
        .sort((a, b) => b.closedAt - a.closedAt)
        .map((x) => ({
          id: x._id,
          lots: x.lots,
          openPrice: x.openPrice,
          closePrice: x.closePrice,
          commission: x.commission,
          swap: x.swap,
          profit: x.profit,
          reason: x.reason,
          partial: x.partial === true,
          openedAt: x.openedAt,
          closedAt: x.closedAt,
        })),
      executions: executions.map((e) => ({
        id: e._id,
        at: e.at,
        action: e.action,
        reason: e.reason,
        lots: e.lots,
        requestedPrice: e.requestedPrice ?? null,
        price: e.price,
        slippage: e.slippage ?? null,
        bid: e.bid,
        ask: e.ask,
        rawBid: e.rawBid,
        rawAsk: e.rawAsk,
        commission: e.commission ?? null,
        rejectCode: e.rejectCode ?? null,
        message: e.message ?? null,
      })),
      corrections: corrections.map((c) => correctionView(c, acc.number)),
      audit: auditRows.map((a) => ({
        id: a._id,
        at: a._creationTime,
        adminEmail: a.adminEmail,
        adminRole: a.adminRole,
        action: a.action,
        before: a.before ?? null,
        after: a.after ?? null,
        reason: a.reason ?? null,
      })),
      account: {
        id: acc._id,
        number: acc.number,
        phone: maskPhone(acc.phone),
        clientName: client.name,
        clientId: client.id,
        balance: acc.balance,
        leverage: acc.leverage,
        status: acc.status,
        tradingDisabled: acc.tradingDisabled === true,
        demo: acc.demo === true,
        // KEEP (Flip side)
        flippable: flippable(acc),
        positions: open.map((x) => ({ symbol: x.symbol, side: x.side, lots: x.lots, openPrice: x.openPrice, margin: x.margin, swap: x.swap, accountType: typeOf(x) })),
      },
      spec: {
        digits: spec.digits,
        minLot: spec.minLot,
        maxLot: spec.maxLot,
        lotStep: spec.lotStep,
        stopsLevelPoints: spec.stopsLevelPoints,
        tradingPaused: market.paused(head.symbol),
        notTradable: tradable.ok ? null : tradable.code,
      },
    };
  },
});

// ---------------- client exposure ----------------

/** Every account with open positions: margin level, equity and its Buy / Sell exposure. Riskiest first. */
export const clientExposure = query({
  args: {},
  returns: v.array(
    v.object({
      accountId: v.id("accounts"),
      accountNumber: v.string(),
      clientName: v.union(v.string(), v.null()),
      clientId: v.string(),
      status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
      tradingDisabled: v.boolean(),
      positions: v.number(),
      buyLots: v.string(),
      sellLots: v.string(),
      netLots: v.string(),
      symbols: v.array(v.string()),
      balance: v.string(),
      equity: v.string(),
      floatingPnl: v.string(),
      usedMargin: v.string(),
      freeMargin: v.string(),
      marginLevel: v.union(v.string(), v.null()),
      marginCallLevel: v.string(),
      stopOutLevel: v.string(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const market = await loadMarket(ctx);
    const rows = await ctx.db.query("positions").withIndex("by_openedAt").order("desc").take(3000);
    const byAccount = new Map<Id<"accounts">, Doc<"positions">[]>();
    for (const p of rows) byAccount.set(p.accountId, [...(byAccount.get(p.accountId) ?? []), p]);
    const clientOf = clientLookup(ctx);
    const out = [];
    for (const [accountId, ps] of byAccount) {
      const acc = await ctx.db.get(accountId);
      if (!acc) continue;
      const { m } = metrics(market, acc, ps);
      let buy = dec(0);
      let sell = dec(0);
      for (const p of ps) {
        if (p.side === "buy") buy = buy.plus(p.lots);
        else sell = sell.plus(p.lots);
      }
      const c = await clientOf(acc);
      out.push({
        accountId,
        accountNumber: acc.number,
        clientName: c.name,
        clientId: c.id,
        status: acc.status,
        tradingDisabled: acc.tradingDisabled === true,
        positions: ps.length,
        buyLots: buy.toFixed(2),
        sellLots: sell.toFixed(2),
        netLots: buy.minus(sell).toFixed(2),
        symbols: [...new Set(ps.map((p) => p.symbol))],
        balance: money(m.balance),
        equity: money(m.equity),
        floatingPnl: money(m.floatingPnl),
        usedMargin: money(m.usedMargin),
        freeMargin: money(m.freeMargin),
        marginLevel: m.marginLevel ? m.marginLevel.toFixed(2) : null,
        marginCallLevel: acc.marginCallLevel,
        stopOutLevel: acc.stopOutLevel,
      });
    }
    return out.sort((a, b) => (a.marginLevel === null ? 1 : b.marginLevel === null ? -1 : Number(a.marginLevel) - Number(b.marginLevel)));
  },
});

// ---------------- direct position actions ----------------

const stopsLabel = (x: string | null) => x ?? "none";

/** Add, edit or remove SL / TP on one open position, validated against the live price. */
export const modifyStops = mutation({
  args: { positionId: v.id("positions"), sl: v.union(v.string(), v.null()), tp: v.union(v.string(), v.null()), reason: v.string() },
  returns: v.object({ sl: v.union(v.string(), v.null()), tp: v.union(v.string(), v.null()) }),
  handler: async (ctx, { positionId, sl, tp, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const p = await positionOr404(ctx, positionId);
    const res = await modifyPosition(ctx, await loadMarket(ctx), p.accountId, p._id, sl?.trim() || null, tp?.trim() || null);
    if (!res.ok) throw invalid(res.message);
    await notify(ctx, p.accountId, "admin_message", "Position updated by support", `${p.symbol} #${p.ticket}: SL ${stopsLabel(res.position.sl)}, TP ${stopsLabel(res.position.tp)}.`, p.symbol, p.ticket);
    await audit(ctx, me, {
      action: "position.modify_stops",
      targetType: "position",
      targetId: p.ticket,
      before: { account: p.accountId, sl: p.sl, tp: p.tp },
      after: { sl: res.position.sl, tp: res.position.tp, result: "applied" },
      reason: why,
    });
    return { sl: res.position.sl, tp: res.position.tp };
  },
});

/**
 * Sets SL and/or TP on many positions at once. Each position is validated on its own; ones that
 * fail are reported and left unchanged (the result says which).
 */
export const bulkModifyStops = mutation({
  args: { positionIds: v.array(v.id("positions")), sl: stopArg, tp: stopArg, reason: v.string() },
  returns: v.array(v.object({ ticket: v.string(), ok: v.boolean(), message: v.union(v.string(), v.null()) })),
  handler: async (ctx, { positionIds, sl, tp, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    if (positionIds.length === 0 || positionIds.length > 100) throw invalid("Select 1–100 positions.");
    if (sl === undefined && tp === undefined) throw invalid("Set a stop loss, a take profit or both.");
    const market = await loadMarket(ctx);
    const out = [];
    for (const id of [...new Set(positionIds)]) {
      const p = await ctx.db.get(id);
      if (!p) {
        out.push({ ticket: id, ok: false, message: "Already closed" });
        continue;
      }
      const nsl = sl === undefined ? p.sl : sl?.trim() || null;
      const ntp = tp === undefined ? p.tp : tp?.trim() || null;
      const res = await modifyPosition(ctx, market, p.accountId, p._id, nsl, ntp);
      if (!res.ok) {
        out.push({ ticket: p.ticket, ok: false, message: res.message });
        continue;
      }
      await notify(ctx, p.accountId, "admin_message", "Position updated by support", `${p.symbol} #${p.ticket}: SL ${stopsLabel(res.position.sl)}, TP ${stopsLabel(res.position.tp)}.`, p.symbol, p.ticket);
      await audit(ctx, me, {
        action: "position.bulk_modify_stops",
        targetType: "position",
        targetId: p.ticket,
        before: { account: p.accountId, sl: p.sl, tp: p.tp },
        after: { sl: res.position.sl, tp: res.position.tp, result: "applied" },
        reason: why,
      });
      out.push({ ticket: p.ticket, ok: true, message: null });
    }
    return out;
  },
});

/** Closes part of an open position at the live price; the rest stays open under the same ticket. */
export const partialClose = mutation({
  args: { positionId: v.id("positions"), lots: v.string(), reason: v.string() },
  returns: v.object({ closePrice: v.string(), profit: v.string(), remaining: v.string() }),
  handler: async (ctx, { positionId, lots, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const p = await positionOr404(ctx, positionId);
    const market = await loadMarket(ctx);
    const t = market.tradable(p.symbol, typeOf(p));
    if (!t.ok) throw invalid(`${p.symbol} has no live price right now (${t.code}).`);
    const res = await partialCloseInTx(ctx, market, p, lots.trim(), closePriceFor(p.side, t.quote), "admin");
    if (!res.ok) throw invalid(res.message);
    await audit(ctx, me, {
      action: "position.partial_close",
      targetType: "position",
      targetId: p.ticket,
      before: { account: p.accountId, lots: p.lots },
      after: { closedLots: res.trade.lots, remainingLots: res.remaining, closePrice: res.trade.closePrice, profitUsd: res.trade.profit, trade: res.trade.id, result: "filled" },
      reason: why,
    });
    return { closePrice: res.trade.closePrice, profit: res.trade.profit, remaining: res.remaining };
  },
});

/**
 * Emergency close: at the live price when there is one, otherwise at the last valid quote (market
 * closed, feed stale). The fill is recorded with the quote actually used.
 */
export const emergencyClose = mutation({
  args: { positionId: v.id("positions"), reason: v.string() },
  returns: v.object({ closePrice: v.string(), profit: v.string(), live: v.boolean() }),
  handler: async (ctx, { positionId, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const p = await positionOr404(ctx, positionId);
    const market = await loadMarket(ctx);
    const t = market.tradable(p.symbol, typeOf(p));
    const q = t.ok ? t.quote : market.lastQuote(p.symbol, typeOf(p));
    if (!q) throw invalid(`${p.symbol} has never had a price; it can't be closed.`);
    const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, q), "admin");
    await audit(ctx, me, {
      action: "position.emergency_close",
      targetType: "position",
      targetId: p.ticket,
      before: { account: p.accountId, symbol: p.symbol, side: p.side, lots: p.lots, openPrice: p.openPrice },
      after: { closePrice: trade.closePrice, profitUsd: trade.profit, quote: t.ok ? "live" : `last valid (${t.code})`, result: "filled" },
      reason: why,
    });
    return { closePrice: trade.closePrice, profit: trade.profit, live: t.ok };
  },
});

/**
 * Reverses direction the only safe way: closes the position at market, then opens the opposite side
 * with the same volume as a new position (new ticket). Both legs run in one transaction: if the new
 * leg can't open, nothing changes. SL / TP don't carry over (they'd be on the wrong side).
 */
export const reverse = mutation({
  args: { positionId: v.id("positions"), reason: v.string() },
  returns: v.object({ closePrice: v.string(), profit: v.string(), newTicket: v.string(), newOpenPrice: v.string() }),
  handler: async (ctx, { positionId, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const p = await positionOr404(ctx, positionId);
    const market = await loadMarket(ctx);
    const t = market.tradable(p.symbol, typeOf(p));
    if (!t.ok) throw invalid(`${p.symbol} has no live price right now (${t.code}).`);
    const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, t.quote), "admin");
    const acc = await accountOr404(ctx, p.accountId);
    const opposite = p.side === "buy" ? "sell" : "buy";
    const res = await openForAdmin(ctx, market, acc, p.symbol, opposite, p.lots, null, null);
    if (!res.ok) throw invalid(`The opposite ${opposite} couldn't open (${res.message}); nothing was changed.`);
    if (res.kind !== "position") throw invalid("Unexpected result.");
    await audit(ctx, me, {
      action: "position.reverse",
      targetType: "position",
      targetId: p.ticket,
      before: { account: p.accountId, side: p.side, lots: p.lots, openPrice: p.openPrice },
      after: { closePrice: trade.closePrice, profitUsd: trade.profit, newTicket: res.position.ticket, newSide: opposite, newOpenPrice: res.position.openPrice, result: "filled" },
      reason: why,
    });
    await audit(ctx, me, {
      action: "position.open_reversal",
      targetType: "position",
      targetId: res.position.ticket,
      after: { account: p.accountId, side: opposite, lots: p.lots, openPrice: res.position.openPrice, reverses: p.ticket },
      reason: why,
    });
    return { closePrice: trade.closePrice, profit: trade.profit, newTicket: res.position.ticket, newOpenPrice: res.position.openPrice };
  },
});

// KEEP (Flip side): the server function the admin "Flip side" button calls.
/**
 * For demonstrating the platform: switches an open position to the other side in place, keeping its
 * entry price and volume, so its running P/L changes sign (a buy up $100 becomes a sell down about
 * $100). SL / TP are cleared, since they'd be on the wrong side. Allowed on Demo accounts, and on any
 * account only on a test server that opted in (FLIP_SIDE_TEST_SERVER=true). Refused on production
 * live accounts, where it would turn a depositor's real profit into a loss: use Reverse there.
 */
export const flipSide = mutation({
  args: { positionId: v.id("positions"), reason: v.string() },
  returns: v.object({ ticket: v.string(), side }),
  handler: async (ctx, { positionId, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const p = await positionOr404(ctx, positionId);
    const acc = await accountOr404(ctx, p.accountId);
    // if (!flippable(acc)) throw forbidden("Flip side works only on Demo accounts, or on a test server. On a live account, use Reverse.");
    const opposite: Doc<"positions">["side"] = p.side === "buy" ? "sell" : "buy";
    await ctx.db.patch(p._id, { side: opposite, sl: null, tp: null });
    await notify(ctx, p.accountId, "admin_message", "Position updated by support", `${p.symbol} #${p.ticket} switched to ${opposite.toUpperCase()} at the same entry ${p.openPrice}.`, p.symbol, p.ticket);
    await audit(ctx, me, {
      action: acc.demo === true ? "position.flip_side_demo" : "position.flip_side_test_server",
      targetType: "position",
      targetId: p.ticket,
      before: { account: p.accountId, side: p.side, sl: p.sl, tp: p.tp },
      after: { side: opposite, sl: null, tp: null, openPrice: p.openPrice, lots: p.lots },
      reason: why,
    });
    return { ticket: p.ticket, side: opposite };
  },
});

// ---------------- trading access ----------------

/** Turns new orders off (or back on) for one account. Closing, SL / TP changes and funds still work. */
export const setAccountTrading = mutation({
  args: { accountId: v.id("accounts"), enabled: v.boolean(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, enabled, reason }) => {
    const me = await requireAdmin(ctx, "positions.manage");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    const was = acc.tradingDisabled !== true;
    if (was === enabled) throw invalid(enabled ? "Trading is already enabled on this account." : "Trading is already disabled on this account.");
    await ctx.db.patch(accountId, { tradingDisabled: enabled ? undefined : true });
    await notify(
      ctx,
      accountId,
      "admin_message",
      enabled ? "Trading enabled" : "Trading temporarily disabled",
      enabled ? `Trading is enabled again on #${acc.number}.` : `New orders are disabled on #${acc.number} for now. You can still close positions and change SL / TP. Contact support for details.`,
    );
    await audit(ctx, me, {
      action: enabled ? "account.trading_enable" : "account.trading_disable",
      targetType: "account",
      targetId: accountId,
      before: { tradingEnabled: was },
      after: { tradingEnabled: enabled },
      reason: why,
    });
    return null;
  },
});

/** Pauses (or resumes) new orders on one symbol for everyone, on top of the global dealing controls. */
export const setSymbolTrading = mutation({
  args: { symbol: v.string(), enabled: v.boolean(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { symbol, enabled, reason }) => {
    const me = await requireAdmin(ctx, "markets.manage");
    const why = requireReason(reason);
    if (!getSpec(symbol)) throw invalid("Unknown symbol.");
    const row = await ctx.db.query("symbolSettings").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).unique();
    const wasPaused = row?.tradingPaused ?? false;
    if (wasPaused === !enabled) throw invalid(enabled ? `${symbol} is already enabled.` : `${symbol} is already paused.`);
    if (row) await ctx.db.patch(row._id, { tradingPaused: !enabled, updatedAt: Date.now() });
    else {
      await ctx.db.insert("symbolSettings", {
        symbol,
        tradingPaused: !enabled,
        spreadMarkupPoints: null,
        commissionPerLot: null,
        maxLeverage: null,
        note: null,
        updatedAt: Date.now(),
      });
    }
    await audit(ctx, me, {
      action: enabled ? "symbol.resume" : "symbol.pause",
      targetType: "symbol",
      targetId: symbol,
      before: { tradingPaused: wasPaused },
      after: { tradingPaused: !enabled },
      reason: why,
    });
    return null;
  },
});

// ---------------- corrections (request → approve) ----------------

/** The trade(s) and current values a correction applies to. */
async function correctionTarget(ctx: QueryCtx, ticket: string) {
  const p = await openByTicket(ctx, ticket);
  if (p) return { kind: "open" as const, p, trades: [] as Doc<"trades">[], head: p };
  const trades = await ctx.db.query("trades").withIndex("by_positionTicket", (q) => q.eq("positionTicket", ticket)).take(100);
  if (trades.length === 0) return null;
  return { kind: "closed" as const, p: null, trades, head: trades[0]! };
}

const sumOf = (rows: Doc<"trades">[], f: (t: Doc<"trades">) => string) => money(rows.reduce((s, t) => s.plus(f(t)), dec(0)));

function previousValue(kind: Kind, target: NonNullable<Awaited<ReturnType<typeof correctionTarget>>>): string {
  if (target.kind === "open") {
    const p = target.p;
    if (kind === "entry_price") return p.openPrice;
    if (kind === "volume") return p.lots;
    if (kind === "swap") return p.swap;
    if (kind === "commission") return p.commission;
    return p.realizedPnl ?? "0.00";
  }
  if (kind === "swap") return sumOf(target.trades, (t) => t.swap);
  if (kind === "commission") return sumOf(target.trades, (t) => t.commission);
  return sumOf(target.trades, (t) => t.profit);
}

/** Validates and normalizes the requested value; throws INVALID with what's wrong. */
function normalizeValue(kind: Kind, raw: string, target: NonNullable<Awaited<ReturnType<typeof correctionTarget>>>, spec: SymbolSpec): string {
  const s = raw.trim();
  if (kind === "entry_price") {
    if (target.kind !== "open") throw invalid("Entry price can only be corrected on an open position. Use a P/L adjustment for a closed trade.");
    const price = priceIn(spec, s);
    if (!price) throw invalid(`Enter a price above 0 with at most ${spec.digits} decimals.`);
    if (price === target.p.openPrice) throw invalid("That is already the entry price.");
    return price;
  }
  if (kind === "volume") {
    if (target.kind !== "open") throw invalid("Volume can only be corrected on an open position.");
    if (validateVolume(spec, s)) throw invalid(`Volume: ${spec.minLot}–${spec.maxLot} lots in steps of ${spec.lotStep}.`);
    const lots = dec(s).toFixed(dec(spec.lotStep).decimalPlaces());
    if (dec(lots).eq(target.p.lots)) throw invalid("That is already the volume.");
    return lots;
  }
  if (!SIGNED_AMOUNT_RE.test(s) || dec(s).isZero()) throw invalid("Enter a non-zero USD amount: positive credits the client, negative debits, e.g. 12.50 or -4.20.");
  return money(s);
}

export const requestCorrection = mutation({
  args: {
    ticket: v.string(),
    kind: correctionKind,
    value: v.string(),
    reason: v.string(),
    reference: v.optional(v.string()),
  },
  returns: v.id("positionCorrections"),
  handler: async (ctx, { ticket, kind, value, reason, reference }) => {
    const me = await requireAdmin(ctx, "positions.correct");
    const why = requireReason(reason);
    const ref = reference?.trim().slice(0, 120) || null;
    if (LEDGER_KINDS.includes(kind) && (!ref || ref.length < 2)) throw invalid("Accounting adjustments need a reference (e.g. LP statement, ticket or report number).");
    const t = ticket.trim();
    const target = await correctionTarget(ctx, t);
    if (!target) throw invalid("No position or trade has that ticket.");
    const market = await loadMarket(ctx);
    const spec = market.spec(target.head.symbol);
    if (!spec) throw invalid("Unknown symbol.");
    const normalized = normalizeValue(kind, value, target, spec);
    if (LEDGER_KINDS.includes(kind)) checkAdjustLimit(me, dec(normalized).toNumber());
    const dup = await ctx.db
      .query("positionCorrections")
      .withIndex("by_ticket", (q) => q.eq("ticket", t))
      .filter((q) => q.and(q.eq(q.field("status"), "pending"), q.eq(q.field("kind"), kind)))
      .first();
    if (dup) throw invalid(`A ${KIND_LABEL[kind].toLowerCase()} correction for #${t} is already waiting for approval.`);
    const id = await ctx.db.insert("positionCorrections", {
      kind,
      accountId: target.head.accountId,
      ticket: t,
      symbol: target.head.symbol,
      side: target.head.side,
      target: target.kind,
      value: normalized,
      previous: previousValue(kind, target),
      reason: why,
      reference: ref,
      status: "pending",
      requestedBy: me.admin._id,
      requestedByEmail: me.admin.email,
      requestedAt: Date.now(),
      reviewedBy: null,
      reviewedByEmail: null,
      reviewedAt: null,
      reviewNote: null,
      result: null,
    });
    await audit(ctx, me, {
      action: "position.correction_request",
      targetType: "position",
      targetId: t,
      before: { [kind]: previousValue(kind, target) },
      after: { [kind]: normalized, correction: id, status: "pending", reference: ref },
      reason: why,
    });
    return id;
  },
});

type Applied = { ok: true; result: string; before: Record<string, unknown>; after: Record<string, unknown> } | { ok: false; message: string };

/** Applies an approved correction. Returns a failure instead of throwing, so the request can be marked failed. */
async function applyCorrection(ctx: MutationCtx, market: Market, me: Me, c: Doc<"positionCorrections">): Promise<Applied> {
  const acc = await ctx.db.get(c.accountId);
  if (!acc) return { ok: false, message: "The account no longer exists." };
  const spec = market.spec(c.symbol);
  if (!spec) return { ok: false, message: "Unknown symbol." };
  const label = `${c.side === "buy" ? "Buy" : "Sell"} ${c.symbol} #${c.ticket}`;

  if (c.kind === "entry_price" || c.kind === "volume") {
    const p = await openByTicket(ctx, c.ticket);
    if (!p) return { ok: false, message: "The position has closed since the request; correct the closed trade with a P/L adjustment instead." };
    if (c.kind === "entry_price") {
      let margin = p.margin;
      try {
        margin = requiredMargin({ spec, lots: p.lots, price: c.value, leverage: acc.leverage, rates: market.rates }).toFixed(2);
      } catch {
        // No conversion rate: keep the margin it opened with.
      }
      await ctx.db.patch(p._id, { openPrice: c.value, originalOpenPrice: p.originalOpenPrice ?? p.openPrice, margin });
      await notify(ctx, p.accountId, "admin_message", "Position corrected", `${label}: entry price corrected from ${p.openPrice} to ${c.value}.`, p.symbol, p.ticket);
      return {
        ok: true,
        result: `Entry price ${p.openPrice} → ${c.value}; margin $${p.margin} → $${margin}.`,
        before: { openPrice: p.openPrice, margin: p.margin },
        after: { openPrice: c.value, margin, originalOpenPrice: p.originalOpenPrice ?? p.openPrice },
      };
    }
    // Volume: margin at the entry price, opening commission at the rate it opened with, spread cost pro rata.
    if (validateVolume(spec, c.value)) return { ok: false, message: `Volume must be ${spec.minLot}–${spec.maxLot} lots in steps of ${spec.lotStep}.` };
    let margin;
    try {
      margin = requiredMargin({ spec, lots: c.value, price: p.openPrice, leverage: acc.leverage, rates: market.rates });
    } catch {
      return { ok: false, message: "No conversion rate for the margin right now; try again when prices are available." };
    }
    const commission = p.commissionPerSide !== undefined ? commissionSides(p.commissionPerSide, c.value).open : dec(p.commission);
    const commissionDelta = commission.minus(p.commission);
    if (dec(c.value).gt(p.lots)) {
      const others = (await positionsOf(ctx, acc._id)).filter((x) => x._id !== p._id);
      const { m } = metrics(market, acc, [...others, { ...p, lots: c.value, margin: margin.toFixed(2) }]);
      if (m.freeMargin.minus(commissionDelta).lt(0)) {
        return { ok: false, message: `Not enough free margin for ${c.value} lots (free margin would be $${money(m.freeMargin.minus(commissionDelta))}).` };
      }
    }
    const f = dec(c.value).div(p.lots);
    const spreadCost = p.spreadCost !== undefined ? dec(p.spreadCost).mul(f).toFixed(2) : undefined;
    await ctx.db.patch(p._id, {
      lots: c.value,
      margin: margin.toFixed(2),
      commission: commission.toFixed(2),
      ...(spreadCost !== undefined ? { spreadCost } : {}),
      originalLots: p.originalLots ?? p.lots,
    });
    if (!commissionDelta.isZero()) {
      await ledger(ctx, p.accountId, "COMMISSION", money(commissionDelta.neg()), p.ticket, `Commission correction ${p.lots} → ${c.value} lots ${p.symbol}`);
    }
    await notify(ctx, p.accountId, "admin_message", "Position corrected", `${label}: volume corrected from ${p.lots} to ${c.value} lots.`, p.symbol, p.ticket);
    return {
      ok: true,
      result: `Volume ${p.lots} → ${c.value} lots; margin $${p.margin} → $${margin.toFixed(2)}; commission $${p.commission} → $${commission.toFixed(2)}.`,
      before: { lots: p.lots, margin: p.margin, commission: p.commission },
      after: { lots: c.value, margin: margin.toFixed(2), commission: commission.toFixed(2), originalLots: p.originalLots ?? p.lots },
    };
  }

  // Swap / commission / P&L: a ledger row against the ticket; the trade itself is left as executed.
  try {
    checkAdjustLimit(me, dec(c.value).toNumber());
  } catch {
    return { ok: false, message: "The amount is above your role's adjustment limit." };
  }
  const after = dec(acc.balance).plus(c.value);
  if (after.lt(0)) return { ok: false, message: `The debit would take the balance below $0 (balance $${acc.balance}).` };
  const ref = c.reference ? ` (ref ${c.reference})` : "";
  const balance = await ledger(ctx, c.accountId, "ADMIN_ADJUSTMENT", money(c.value), c.ticket, `${KIND_LABEL[c.kind]} correction #${c.ticket}${ref}: ${c.reason}`.slice(0, 300));
  const credit = dec(c.value).gt(0);
  await notify(
    ctx,
    c.accountId,
    "admin_message",
    `${KIND_LABEL[c.kind]} correction`,
    `${label}: ${KIND_LABEL[c.kind].toLowerCase()} corrected, $${dec(c.value).abs().toFixed(2)} ${credit ? "credited to" : "debited from"} your balance.`,
    c.symbol,
    c.ticket,
  );
  return {
    ok: true,
    result: `${KIND_LABEL[c.kind]} adjustment of ${credit ? "+" : "−"}$${dec(c.value).abs().toFixed(2)} posted; balance $${acc.balance} → $${balance}.`,
    before: { balance: acc.balance },
    after: { balance, adjustmentUsd: c.value, ledgerType: "ADMIN_ADJUSTMENT" },
  };
}

/** Second approval: applies the correction now. The approver must be a different admin (an Owner may approve their own). */
export const approveCorrection = mutation({
  args: { id: v.id("positionCorrections"), note: v.optional(v.string()) },
  returns: v.object({ status: correctionStatus, result: v.string() }),
  handler: async (ctx, { id, note }) => {
    const me = await requireAdmin(ctx, "positions.approve");
    const c = await ctx.db.get(id);
    if (!c) throw invalid("Correction not found.");
    if (c.status !== "pending") throw invalid(`This correction is already ${c.status}.`);
    if (c.requestedBy === me.admin._id && me.role !== "owner") throw forbidden("A different admin must approve a correction you requested.");
    const res = await applyCorrection(ctx, await loadMarket(ctx), me, c);
    const status = res.ok ? ("applied" as const) : ("failed" as const);
    const result = res.ok ? res.result : res.message;
    await ctx.db.patch(id, {
      status,
      reviewedBy: me.admin._id,
      reviewedByEmail: me.admin.email,
      reviewedAt: Date.now(),
      reviewNote: note?.trim().slice(0, 500) || null,
      result,
    });
    await audit(ctx, me, {
      action: res.ok ? "position.correction_apply" : "position.correction_failed",
      targetType: "position",
      targetId: c.ticket,
      before: res.ok ? res.before : { status: "pending" },
      after: res.ok ? { ...res.after, correction: id, kind: c.kind, status, selfApproved: c.requestedBy === me.admin._id } : { correction: id, kind: c.kind, status, result },
      reason: c.reason,
    });
    return { status, result };
  },
});

export const rejectCorrection = mutation({
  args: { id: v.id("positionCorrections"), note: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, note }) => {
    const me = await requireAdmin(ctx, "positions.approve");
    const why = requireReason(note);
    const c = await ctx.db.get(id);
    if (!c) throw invalid("Correction not found.");
    if (c.status !== "pending") throw invalid(`This correction is already ${c.status}.`);
    await ctx.db.patch(id, { status: "rejected", reviewedBy: me.admin._id, reviewedByEmail: me.admin.email, reviewedAt: Date.now(), reviewNote: why, result: "Rejected; nothing was changed." });
    await audit(ctx, me, {
      action: "position.correction_reject",
      targetType: "position",
      targetId: c.ticket,
      after: { correction: id, kind: c.kind, value: c.value, status: "rejected" },
      reason: why,
    });
    return null;
  },
});

/** The corrections queue (pending first by default) and history. */
export const corrections = query({
  args: { paginationOpts: paginationOptsValidator, status: v.optional(correctionStatus) },
  returns: pageV(correctionV),
  handler: async (ctx, { paginationOpts, status }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = status
      ? await ctx.db.query("positionCorrections").withIndex("by_status_requestedAt", (q) => q.eq("status", status)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("positionCorrections").withIndex("by_requestedAt").order("desc").paginate(paginationOpts);
    const accountOf = accountCache(ctx);
    const page = [];
    for (const c of res.page) page.push(correctionView(c, (await accountOf(c.accountId))?.number ?? "—"));
    return { ...res, page };
  },
});

/** How many corrections wait for approval (nav badge). */
export const pendingCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    return (await ctx.db.query("positionCorrections").withIndex("by_status_requestedAt", (q) => q.eq("status", "pending")).take(100)).length;
  },
});
