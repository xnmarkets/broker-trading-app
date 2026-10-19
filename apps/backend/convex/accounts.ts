import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { ConvexError } from "convex/values";
import {
  accountById,
  addFunds as addFundsTx,
  createAccount,
  reject,
  ordersOf,
  positionsOf,
  resetAccount,
  setLeverage as setLeverageTx,
  withdrawFunds as withdrawFundsTx,
} from "./lib/engine";
import { isAdminToken, ownedAccount } from "./lib/auth";
import { getAppConfig } from "./lib/appConfig";
import { maskPhone, searchTextOf } from "./lib/ids";
import { loadMarket } from "./lib/market";
import { orderV, positionV, rejectV, toOrder, toPosition, toTrade, tradeV } from "./lib/shape";
import { accountType, ledgerType, notificationKind } from "./schema";

// Every account belongs to a signed-in user (Clerk phone login). Account functions take the
// account id and check ownership; someone else's account looks the same as a missing one.

const okV = v.union(v.object({ ok: v.literal(true) }), rejectV);

/**
 * The signed-in user's account, created on first sign-in. A device that used the app before login
 * existed passes its old account id, and that account (balance, history, Pro) moves to the user,
 * as long as nobody has claimed it yet.
 */
export const claim = mutation({
  args: { deviceAccountId: v.optional(v.string()) },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, { deviceAccountId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in to open your account.");
    if (isAdminToken(identity)) throw new ConvexError("Admin accounts can't open a trading account.");
    const owner = identity.tokenIdentifier;
    const phone = identity.phoneNumber ? { phone: identity.phoneNumber } : {};
    const mine = await ctx.db
      .query("accounts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .first();
    if (mine) return { id: mine._id };
    const legacy = deviceAccountId ? await accountById(ctx, deviceAccountId) : null;
    const id = legacy && legacy.owner === undefined ? legacy._id : await createAccount(ctx);
    const acc = (await ctx.db.get(id))!;
    await ctx.db.patch(id, { owner, ...phone, search: searchTextOf({ number: acc.number, owner, ...phone }) });
    await ctx.db.insert("activity", {
      kind: "signup",
      accountId: id,
      text: `${maskPhone(identity.phoneNumber)} signed up · #${acc.number}`,
      refId: null,
    });
    return { id };
  },
});

const notMine = () => reject("NOT_FOUND");

/** Account, open positions and pending orders. Live P/L is computed on the client from the board. */
export const get = query({
  args: { accountId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      id: v.string(),
      number: v.string(),
      status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
      /** Null until the user picks one (priced as Standard meanwhile). */
      accountType: v.union(accountType, v.null()),
      leverage: v.number(),
      leverageOptions: v.array(v.number()),
      balance: v.string(),
      marginCallLevel: v.string(),
      stopOutLevel: v.string(),
      createdAt: v.number(),
      positions: v.array(positionV),
      orders: v.array(orderV),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    const positions = (await positionsOf(ctx, acc._id)).sort((a, b) => b.openedAt - a.openedAt);
    const orders = (await ordersOf(ctx, acc._id)).sort((a, b) => b.createdAt - a.createdAt);
    return {
      id: acc._id,
      number: acc.number,
      status: acc.status,
      accountType: acc.accountType ?? null,
      leverage: acc.leverage,
      leverageOptions: (await getAppConfig(ctx)).leverageOptions,
      balance: acc.balance,
      marginCallLevel: acc.marginCallLevel,
      stopOutLevel: acc.stopOutLevel,
      createdAt: Math.floor(acc._creationTime),
      positions: positions.map(toPosition),
      orders: orders.map(toOrder),
    };
  },
});

/**
 * Picks the account type (Standard, Zero Spread, Raw Spread). Positions and pending orders are
 * priced on the type they opened under, so switching needs none open.
 */
export const setAccountType = mutation({
  args: { accountId: v.string(), type: accountType },
  returns: okV,
  handler: async (ctx, { accountId, type }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    if (acc.status !== "ACTIVE") return reject("ACCOUNT_BLOCKED");
    if (acc.accountType === type) return { ok: true as const };
    const busy = (await positionsOf(ctx, acc._id)).length > 0 || (await ordersOf(ctx, acc._id)).length > 0;
    if (busy) return reject("INVALID_REQUEST", "close your open positions and pending orders before switching account type");
    await ctx.db.patch(acc._id, { accountType: type });
    return { ok: true as const };
  },
});

export const setLeverage = mutation({
  args: { accountId: v.string(), leverage: v.number() },
  returns: okV,
  handler: async (ctx, { accountId, leverage }) =>
    (await ownedAccount(ctx, accountId)) ? await setLeverageTx(ctx, accountId, leverage) : notMine(),
});

/** Free top-up, for tests and tooling only: users deposit through Razorpay (billing.createDepositOrder). */
export const addFunds = internalMutation({
  args: { accountId: v.string(), amount: v.string() },
  returns: okV,
  handler: async (ctx, { accountId, amount }) => await addFundsTx(ctx, accountId, amount),
});

export const withdraw = mutation({
  args: { accountId: v.string(), amount: v.string() },
  returns: okV,
  handler: async (ctx, { accountId, amount }) =>
    (await ownedAccount(ctx, accountId)) ? await withdrawFundsTx(ctx, await loadMarket(ctx), accountId, amount) : notMine(),
});

export const reset = mutation({
  args: { accountId: v.string(), balance: v.optional(v.string()) },
  returns: okV,
  handler: async (ctx, { accountId, balance }) => {
    if (!(await ownedAccount(ctx, accountId))) return notMine();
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
    const acc = await ownedAccount(ctx, accountId);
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
    const acc = await ownedAccount(ctx, accountId);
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
        route: v.union(v.string(), v.null()),
        createdAt: v.number(),
        read: v.boolean(),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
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
        route: n.route ?? null,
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
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_account_read", (q) => q.eq("accountId", acc._id).eq("read", false))
      .take(200);
    for (const n of unread) await ctx.db.patch(n._id, { read: true });
    return null;
  },
});
