import { v } from "convex/values";
import { SYMBOLS } from "@protrade/shared";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { clientRecord } from "../lib/clientLimits";
import { notify, placeOrder as placeOrderTx, positionsOf, reject, typeOf } from "../lib/engine";
import { needsKyc } from "../lib/kyc";
import { loadMarket, loadPricing } from "../lib/market";
import { ownedSiblings } from "../lib/owner";
import { customSpreadV, rejectV } from "../lib/shape";
import { accountType, pendingType, side } from "../schema";
import { accountOr404, audit, clientLookup, invalid, requireAdmin, requireReason } from "./lib";

// Admin trade execution: an authorised admin places a market or pending order on a client's trading
// account. It goes through the engine's own placeOrder, so it meets the same checks (volume, margin,
// stops, market hours, paused symbols) and fills at the same price, with the same commission, as if
// the client had placed it. Nothing here sets a price.

const SYMBOL_CODES = SYMBOLS.map((s) => s.symbol);

/** Why new orders can't be placed on an account, or null. The engine checks again when placing. */
async function blockedBecause(ctx: QueryCtx, acc: Doc<"accounts">): Promise<string | null> {
  if (acc.kind === "fiat") return "The fiat wallet can’t trade.";
  if (acc.status !== "ACTIVE") return "This account is blocked.";
  if (acc.archived) return "This wallet is archived.";
  if (acc.tradingDisabled) return "Trading is switched off for this account.";
  if (await needsKyc(ctx, acc)) return "The client hasn’t passed KYC yet.";
  return null;
}

/** A client's trading accounts with what the order form needs. Live prices and equity come from the board. */
export const accounts = query({
  args: { accountId: v.id("accounts") },
  returns: v.union(
    v.null(),
    v.object({
      number: v.string(),
      name: v.union(v.string(), v.null()),
      accounts: v.array(
        v.object({
          id: v.id("accounts"),
          number: v.string(),
          label: v.union(v.string(), v.null()),
          accountType,
          demo: v.boolean(),
          balance: v.string(),
          leverage: v.number(),
          blocked: v.union(v.string(), v.null()),
          positions: v.array(
            v.object({ symbol: v.string(), side, lots: v.string(), openPrice: v.string(), margin: v.string(), swap: v.string(), accountType, spread: v.union(customSpreadV, v.null()) }),
          ),
        }),
      ),
      /** Symbols where the client has their own spread. */
      spreads: v.array(customSpreadV),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "trading.execute");
    const acc = await ctx.db.get(accountId);
    if (!acc) return null;
    const client = await clientLookup(ctx)(await clientRecord(ctx, acc));
    const pricing = await loadPricing(ctx);
    const spread = await pricing.client(accountId);
    const out = [];
    for (const a of await ownedSiblings(ctx, acc)) {
      if (a.kind === "fiat") continue;
      out.push({
        id: a._id,
        number: a.number,
        label: a.label ?? null,
        accountType: typeOf(a),
        demo: a.demo === true,
        balance: a.balance,
        leverage: a.leverage,
        blocked: await blockedBecause(ctx, a),
        positions: (await positionsOf(ctx, a._id)).map((p) => ({
          symbol: p.symbol,
          side: p.side,
          lots: p.lots,
          openPrice: p.openPrice,
          margin: p.margin,
          swap: p.swap,
          accountType: typeOf(p),
          spread: spread.custom(p.symbol),
        })),
      });
    }
    return { number: client.id, name: client.name, accounts: out, spreads: SYMBOL_CODES.map((s) => spread.custom(s)).filter((s) => s !== null) };
  },
});

const resultV = v.object({
  ok: v.literal(true),
  kind: v.union(v.literal("position"), v.literal("order")),
  /** The order ID: the ticket the client and every admin page know it by. */
  orderId: v.string(),
  symbol: v.string(),
  type: v.union(side, pendingType),
  lots: v.string(),
  /** Market orders: the price it filled at. Pending orders: the price it waits for. */
  price: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.union(v.string(), v.null()),
  commission: v.union(v.string(), v.null()),
  at: v.number(),
});

const nullablePrice = v.union(v.string(), v.null());

/**
 * Places an order on a client's trading account. A refusal (not enough margin, market closed, …) is
 * returned, not thrown, so the engine's record of the refused request is kept.
 */
export const placeOrder = mutation({
  args: {
    accountId: v.id("accounts"),
    symbol: v.string(),
    type: v.union(side, pendingType),
    lots: v.string(),
    /** Pending orders only. */
    price: nullablePrice,
    sl: nullablePrice,
    tp: nullablePrice,
    expiresAt: v.union(v.number(), v.null()),
    /** Market orders: the price the admin saw, for the slippage record. */
    expectedPrice: nullablePrice,
    /** One per order: sending the same one again returns the first result instead of a second order. */
    idempotencyKey: v.string(),
    reason: v.string(),
  },
  returns: v.union(resultV, rejectV),
  handler: async (ctx, { accountId, reason, idempotencyKey, price, expectedPrice, ...order }) => {
    const me = await requireAdmin(ctx, "trading.execute");
    const why = requireReason(reason);
    if (idempotencyKey.length < 8 || idempotencyKey.length > 80 || order.lots.length > 12) throw invalid("Invalid request.");
    const acc = await accountOr404(ctx, accountId);
    const key = `admin:${idempotencyKey}`;
    const repeated = await ctx.db
      .query("idempotency")
      .withIndex("by_account_key", (q) => q.eq("accountId", acc._id).eq("key", key))
      .unique();
    if (!repeated) {
      const blocked = await blockedBecause(ctx, acc);
      if (blocked) return { ...reject(acc.tradingDisabled ? "TRADING_DISABLED" : "INVALID_REQUEST"), message: blocked };
    }
    const market = order.type === "buy" || order.type === "sell";
    const res = await placeOrderTx(ctx, await loadMarket(ctx), accountId, {
      ...order,
      ...(market ? (expectedPrice !== null ? { expectedPrice } : {}) : price !== null ? { price } : {}),
      idempotencyKey: key,
    });
    if (!res.ok) return res;
    const p = res.kind === "position" ? res.position : res.order;
    const out = {
      ok: true as const,
      kind: res.kind,
      orderId: p.ticket,
      symbol: p.symbol,
      type: order.type,
      lots: p.lots,
      price: res.kind === "position" ? res.position.openPrice : res.order.price,
      sl: p.sl,
      tp: p.tp,
      margin: res.kind === "position" ? res.position.margin : null,
      commission: res.kind === "position" ? res.position.commission : null,
      at: res.kind === "position" ? res.position.openedAt : res.order.createdAt,
    };
    if (repeated) return out;
    const label = order.type.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
    await notify(ctx, accountId, "admin_message", "Order placed by support", `${label} ${out.lots} ${out.symbol} @ ${out.price}, order #${out.orderId}, was placed on your account by support.`, out.symbol, out.orderId);
    await audit(ctx, me, {
      action: res.kind === "position" ? "trade.open" : "trade.place_pending",
      targetType: "position",
      targetId: out.orderId,
      after: { account: accountId, symbol: out.symbol, type: out.type, lots: out.lots, price: out.price, sl: out.sl, tp: out.tp, ...(order.expiresAt ? { expiresAt: order.expiresAt } : {}) },
      reason: why,
    });
    return out;
  },
});
