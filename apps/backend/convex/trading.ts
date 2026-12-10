import { v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import {
  cancelOrder as cancelOrderTx,
  closePosition as closePositionTx,
  expireOrders,
  modifyOrder as modifyOrderTx,
  modifyPosition as modifyPositionTx,
  placeOrder as placeOrderTx,
  positionsOf,
  reject,
} from "./lib/engine";
import { ownedAccount } from "./lib/auth";
import { needsKyc } from "./lib/kyc";
import { loadMarket } from "./lib/market";
import { orderV, positionV, rejectV, tradeV } from "./lib/shape";
import { pendingType, side } from "./schema";

// Clients send intents; fills always use the server's current quote. Every call is checked against
// the signed-in user's account; someone else's account looks the same as a missing one.

const notMine = () => reject("NOT_FOUND");

const nullablePrice = v.optional(v.union(v.string(), v.null()));

export const placeOrder = mutation({
  args: {
    accountId: v.string(),
    symbol: v.string(),
    type: v.union(side, pendingType),
    lots: v.string(),
    price: v.optional(v.string()),
    sl: nullablePrice,
    tp: nullablePrice,
    expiresAt: v.optional(v.union(v.number(), v.null())),
    /** Market orders: the price the user saw, for the slippage record. */
    expectedPrice: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), kind: v.literal("position"), position: positionV }),
    v.object({ ok: v.literal(true), kind: v.literal("order"), order: orderV }),
    rejectV,
  ),
  handler: async (ctx, { accountId, ...req }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    // Only opening is gated: closing, SL/TP edits and cancels always work.
    if (await needsKyc(ctx, acc)) return reject("KYC_REQUIRED");
    if (acc.archived) return { ok: false as const, code: "INVALID_REQUEST" as const, message: "This wallet is archived. Enable it to trade." };
    if (req.idempotencyKey.length < 8 || req.lots.length > 12) {
      return { ok: false as const, code: "INVALID_REQUEST", message: "Invalid request" };
    }
    return await placeOrderTx(ctx, await loadMarket(ctx), accountId, req);
  },
});

export const modifyPosition = mutation({
  args: { accountId: v.string(), positionId: v.string(), sl: v.union(v.string(), v.null()), tp: v.union(v.string(), v.null()) },
  returns: v.union(v.object({ ok: v.literal(true), position: positionV }), rejectV),
  handler: async (ctx, { accountId, positionId, sl, tp }) =>
    (await ownedAccount(ctx, accountId))
      ? await modifyPositionTx(ctx, await loadMarket(ctx), accountId, positionId, sl, tp)
      : notMine(),
});

export const closePosition = mutation({
  args: { accountId: v.string(), positionId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), trade: tradeV }), rejectV),
  handler: async (ctx, { accountId, positionId }) =>
    (await ownedAccount(ctx, accountId)) ? await closePositionTx(ctx, await loadMarket(ctx), accountId, positionId) : notMine(),
});

/**
 * Closes every open position on the wallet, optionally only in one symbol. Positions in a symbol
 * that can't be traded right now (market closed, paused) are left open and counted in `skipped`,
 * so the user can see that not everything went.
 */
export const closeAll = mutation({
  args: { accountId: v.string(), symbol: v.optional(v.string()) },
  returns: v.union(v.object({ ok: v.literal(true), closed: v.number(), skipped: v.number() }), rejectV),
  handler: async (ctx, { accountId, symbol }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    if (acc.status !== "ACTIVE") return reject("ACCOUNT_BLOCKED");
    const market = await loadMarket(ctx);
    const open = (await positionsOf(ctx, acc._id)).filter((p) => symbol === undefined || p.symbol === symbol);
    let closed = 0;
    let skipped = 0;
    for (const p of open) {
      const res = await closePositionTx(ctx, market, accountId, p._id);
      if (res.ok) closed += 1;
      else skipped += 1;
    }
    return { ok: true as const, closed, skipped };
  },
});

export const modifyOrder = mutation({
  args: {
    accountId: v.string(),
    orderId: v.string(),
    price: v.optional(v.string()),
    sl: v.union(v.string(), v.null()),
    tp: v.union(v.string(), v.null()),
  },
  returns: v.union(v.object({ ok: v.literal(true), order: orderV }), rejectV),
  handler: async (ctx, { accountId, orderId, ...patch }) =>
    (await ownedAccount(ctx, accountId)) ? await modifyOrderTx(ctx, await loadMarket(ctx), accountId, orderId, patch) : notMine(),
});

export const cancelOrder = mutation({
  args: { accountId: v.string(), orderId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), order: orderV }), rejectV),
  handler: async (ctx, { accountId, orderId }) =>
    (await ownedAccount(ctx, accountId)) ? await cancelOrderTx(ctx, accountId, orderId) : notMine(),
});

export const expire = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await expireOrders(ctx, Date.now());
    return null;
  },
});
