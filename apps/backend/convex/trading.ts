import { v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import {
  cancelOrder as cancelOrderTx,
  closePosition as closePositionTx,
  expireOrders,
  modifyOrder as modifyOrderTx,
  modifyPosition as modifyPositionTx,
  placeOrder as placeOrderTx,
} from "./lib/engine";
import { loadMarket } from "./lib/market";
import { orderV, positionV, rejectV, tradeV } from "./lib/shape";
import { pendingType, side } from "./schema";

// Clients send intents; fills always use the server's current quote.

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
    idempotencyKey: v.string(),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), kind: v.literal("position"), position: positionV }),
    v.object({ ok: v.literal(true), kind: v.literal("order"), order: orderV }),
    rejectV,
  ),
  handler: async (ctx, { accountId, ...req }) => {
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
    await modifyPositionTx(ctx, await loadMarket(ctx), accountId, positionId, sl, tp),
});

export const closePosition = mutation({
  args: { accountId: v.string(), positionId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), trade: tradeV }), rejectV),
  handler: async (ctx, { accountId, positionId }) =>
    await closePositionTx(ctx, await loadMarket(ctx), accountId, positionId),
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
    await modifyOrderTx(ctx, await loadMarket(ctx), accountId, orderId, patch),
});

export const cancelOrder = mutation({
  args: { accountId: v.string(), orderId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), order: orderV }), rejectV),
  handler: async (ctx, { accountId, orderId }) => await cancelOrderTx(ctx, accountId, orderId),
});

export const expire = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await expireOrders(ctx, Date.now());
    return null;
  },
});
