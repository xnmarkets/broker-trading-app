import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  accountById,
  addFunds as addFundsTx,
  createAccount,
  ordersOf,
  positionsOf,
  resetAccount,
  setLeverage as setLeverageTx,
} from "./lib/engine";
import { loadMarket } from "./lib/market";
import { orderV, positionV, rejectV, toOrder, toPosition, toTrade, tradeV } from "./lib/shape";
import { ledgerType, notificationKind } from "./schema";

// Demo accounts have no login: the app keeps its account id on the device. Ids are unguessable.

const okV = v.union(v.object({ ok: v.literal(true) }), rejectV);

export const create = mutation({
  args: {},
  returns: v.object({ id: v.string() }),
  handler: async (ctx) => ({ id: await createAccount(ctx) }),
});

/** Account, open positions and pending orders. Live P/L is computed on the client from the board. */
export const get = query({
  args: { accountId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      id: v.string(),
      number: v.string(),
      leverage: v.number(),
      balance: v.string(),
      marginCallLevel: v.string(),
      stopOutLevel: v.string(),
      createdAt: v.number(),
      positions: v.array(positionV),
      orders: v.array(orderV),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc) return null;
    const positions = (await positionsOf(ctx, acc._id)).sort((a, b) => b.openedAt - a.openedAt);
    const orders = (await ordersOf(ctx, acc._id)).sort((a, b) => b.createdAt - a.createdAt);
    return {
      id: acc._id,
      number: acc.number,
      leverage: acc.leverage,
      balance: acc.balance,
      marginCallLevel: acc.marginCallLevel,
      stopOutLevel: acc.stopOutLevel,
      createdAt: Math.floor(acc._creationTime),
      positions: positions.map(toPosition),
      orders: orders.map(toOrder),
    };
  },
});

export const setLeverage = mutation({
  args: { accountId: v.string(), leverage: v.number() },
  returns: okV,
  handler: async (ctx, { accountId, leverage }) => await setLeverageTx(ctx, accountId, leverage),
});

export const addFunds = mutation({
  args: { accountId: v.string(), amount: v.string() },
  returns: okV,
  handler: async (ctx, { accountId, amount }) => await addFundsTx(ctx, accountId, amount),
});

export const reset = mutation({
  args: { accountId: v.string(), balance: v.optional(v.string()) },
  returns: okV,
  handler: async (ctx, { accountId, balance }) => {
    if (balance !== undefined && !/^\d{1,7}(\.\d{1,2})?$/.test(balance)) {
      return { ok: false as const, code: "INVALID_REQUEST", message: "Invalid balance" };
    }
    return await resetAccount(ctx, await loadMarket(ctx), accountId, balance);
  },
});

export const trades = query({
  args: { accountId: v.string(), from: v.optional(v.number()) },
  returns: v.array(tradeV),
  handler: async (ctx, { accountId, from }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc) return [];
    const rows = await ctx.db
      .query("trades")
      .withIndex("by_account_closedAt", (q) => q.eq("accountId", acc._id).gte("closedAt", from ?? 0))
      .order("desc")
      .take(500);
    return rows.map(toTrade);
  },
});

export const ledger = query({
  args: { accountId: v.string() },
  returns: v.array(
    v.object({
      id: v.string(),
      type: ledgerType,
      amount: v.string(),
      balanceAfter: v.string(),
      refId: v.union(v.string(), v.null()),
      note: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc) return [];
    const rows = await ctx.db
      .query("ledger")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(200);
    return rows.map((r) => ({
      id: r._id,
      type: r.type,
      amount: r.amount,
      balanceAfter: r.balanceAfter,
      refId: r.refId,
      note: r.note,
      createdAt: Math.floor(r._creationTime),
    }));
  },
});

export const notifications = query({
  args: { accountId: v.string() },
  returns: v.object({
    unread: v.number(),
    items: v.array(
      v.object({
        id: v.string(),
        kind: notificationKind,
        title: v.string(),
        body: v.string(),
        symbol: v.union(v.string(), v.null()),
        refId: v.union(v.string(), v.null()),
        createdAt: v.number(),
        read: v.boolean(),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc) return { unread: 0, items: [] };
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(60);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_account_read", (q) => q.eq("accountId", acc._id).eq("read", false))
      .take(100);
    return {
      unread: unread.length,
      items: rows.map((n) => ({
        id: n._id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        symbol: n.symbol,
        refId: n.refId,
        createdAt: Math.floor(n._creationTime),
        read: n.read,
      })),
    };
  },
});

export const markRead = mutation({
  args: { accountId: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc) return null;
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_account_read", (q) => q.eq("accountId", acc._id).eq("read", false))
      .take(200);
    for (const n of unread) await ctx.db.patch(n._id, { read: true });
    return null;
  },
});
