import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, env, internalMutation, internalQuery, query, type ActionCtx } from "./_generated/server";
import {
  PRO_PLANS,
  PRO_PLAN_IDS,
  billingConfig,
  checkoutSignatureValid,
  extendPro,
  formatDay,
  razorpay,
  type BillingConfig,
  type RzpOrder,
  type RzpPayment,
} from "./lib/billing";
import { ownedAccount, viewerId } from "./lib/auth";
import { accountById } from "./lib/engine";
import { paymentFields, proPlan } from "./schema";

// Flow: the app asks for an order (createOrder), pays in Razorpay Checkout, then sends the signed
// result here (confirm). The server checks the signature and asks Razorpay for the payment before
// activating Pro. `sync` and the webhook catch payments whose app closed before confirming.

const failV = v.object({ ok: v.literal(false), message: v.string() });
const paymentDocV = v.object({ _id: v.id("payments"), _creationTime: v.number(), ...paymentFields });
const fail = (message: string) => ({ ok: false as const, message });
type Fail = ReturnType<typeof fail>;

/** Orders an account may create per hour, so a stuck client can't spam Razorpay. */
const MAX_ORDERS_PER_HOUR = 10;
/** How far back `sync` looks for unconfirmed payments. */
const SYNC_WINDOW_MS = 48 * 3600_000;

export const plans = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    testMode: v.boolean(),
    keyId: v.union(v.string(), v.null()),
    plans: v.array(
      v.object({ id: proPlan, label: v.string(), days: v.number(), amount: v.number(), currency: v.literal("INR") }),
    ),
  }),
  handler: async () => {
    const cfg = billingConfig();
    return {
      enabled: cfg.enabled,
      testMode: cfg.testMode,
      keyId: cfg.enabled ? cfg.keyId : null,
      plans: PRO_PLAN_IDS.map((id) => ({ id, ...PRO_PLANS[id], currency: "INR" as const })),
    };
  },
});

/** Pro expiry and paid receipts for an account. */
export const status = query({
  args: { accountId: v.string() },
  returns: v.object({
    proUntil: v.union(v.number(), v.null()),
    receipts: v.array(
      v.object({
        id: v.string(),
        plan: proPlan,
        amount: v.number(),
        currency: v.literal("INR"),
        paymentId: v.union(v.string(), v.null()),
        method: v.union(v.string(), v.null()),
        paidAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return { proUntil: null, receipts: [] };
    const rows = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(100);
    return {
      proUntil: acc.proUntil ?? null,
      receipts: rows
        .filter((r) => r.status === "paid")
        .map((r) => ({
          id: r._id,
          plan: r.plan,
          amount: r.amount,
          currency: r.currency,
          paymentId: r.paymentId,
          method: r.method,
          paidAt: r.paidAt ?? r._creationTime,
        })),
    };
  },
});

export const createOrder = action({
  args: { accountId: v.string(), plan: proPlan },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      orderId: v.string(),
      amount: v.number(),
      currency: v.literal("INR"),
      keyId: v.string(),
      description: v.string(),
      /** Checkout redirect mode posts the result here (keeps bank / 3-D Secure pages in one window). */
      callbackUrl: v.string(),
    }),
    failV,
  ),
  handler: async (ctx, { accountId, plan }) => {
    const cfg = billingConfig();
    if (!cfg.enabled) return fail("Payments aren’t set up on this server yet.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to buy Pro.");
    const guard = await ctx.runQuery(internal.billing.orderGuard, { accountId, owner });
    if (!guard) return fail("Account not found.");
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    const p = PRO_PLANS[plan];
    let order: RzpOrder;
    try {
      order = await razorpay<RzpOrder>(cfg, "POST", "/orders", {
        amount: p.amount,
        currency: "INR",
        receipt: `pro-${plan}-${Date.now().toString(36)}`,
        notes: { accountId: guard.id, plan },
      });
    } catch (e) {
      console.warn(`createOrder: ${(e as Error).message}`);
      return fail("Couldn’t reach Razorpay. Check your connection and try again.");
    }
    await ctx.runMutation(internal.billing.recordOrder, { accountId: guard.id, plan, amount: p.amount, orderId: order.id });
    return {
      ok: true as const,
      orderId: order.id,
      amount: p.amount,
      currency: "INR" as const,
      keyId: cfg.keyId,
      description: p.label,
      callbackUrl: `${env.CONVEX_SITE_URL}/razorpay/callback`,
    };
  },
});

/** Called with Checkout's success response. Pro activates only after Razorpay confirms the payment. */
export const confirm = action({
  args: { accountId: v.string(), orderId: v.string(), paymentId: v.string(), signature: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), proUntil: v.number() }), failV),
  handler: async (ctx, args): Promise<{ ok: true; proUntil: number } | Fail> => {
    const owner = await viewerId(ctx);
    if (!owner || !(await ctx.runQuery(internal.billing.orderGuard, { accountId: args.accountId, owner }))) return fail("Unknown order.");
    return await confirmPayment(ctx, args);
  },
});

/**
 * Verifies Checkout's signed result, then asks Razorpay for the payment before activating Pro.
 * Used by `confirm` (handler mode) and the redirect-mode callback (no account id there: the order
 * itself says whose it is).
 */
export async function confirmPayment(
  ctx: ActionCtx,
  args: { orderId: string; paymentId: string; signature: string; accountId?: string },
): Promise<{ ok: true; proUntil: number } | Fail> {
  const cfg = billingConfig();
  if (!cfg.enabled) return fail("Payments aren’t set up on this server yet.");
  const row = await ctx.runQuery(internal.billing.paymentByOrder, { orderId: args.orderId });
  if (!row || (args.accountId !== undefined && row.accountId !== args.accountId)) return fail("Unknown order.");
  if (!(await checkoutSignatureValid(cfg.keySecret, args.orderId, args.paymentId, args.signature))) {
    return fail("The payment signature didn’t match, so Pro wasn’t activated. Contact support if money left your account.");
  }
  try {
    const payment = await razorpay<RzpPayment>(cfg, "GET", `/payments/${encodeURIComponent(args.paymentId)}`);
    const res = await settle(ctx, cfg, row, payment);
    return res ? { ok: true as const, proUntil: res.proUntil } : fail("Razorpay hasn’t confirmed this payment yet. Pro activates automatically once it does.");
  } catch (e) {
    console.warn(`confirm ${args.orderId}: ${(e as Error).message}`);
    return fail("Couldn’t verify the payment with Razorpay. Pro activates automatically once it’s confirmed.");
  }
}

/** Activates any recent payment of this account that went through but was never confirmed. */
export const sync = action({
  args: { accountId: v.string() },
  returns: v.object({ activated: v.number() }),
  handler: async (ctx, { accountId }): Promise<{ activated: number }> => {
    const cfg = billingConfig();
    if (!cfg.enabled) return { activated: 0 };
    const owner = await viewerId(ctx);
    if (!owner) return { activated: 0 };
    const open = await ctx.runQuery(internal.billing.openOrders, { accountId, owner });
    let activated = 0;
    for (const row of open) {
      try {
        const list = await razorpay<{ items: RzpPayment[] }>(cfg, "GET", `/orders/${encodeURIComponent(row.orderId)}/payments`);
        const payment = list.items.find((p) => p.status === "captured") ?? list.items.find((p) => p.status === "authorized");
        if (payment && (await settle(ctx, cfg, row, payment))) activated++;
      } catch (e) {
        console.warn(`sync ${row.orderId}: ${(e as Error).message}`);
      }
    }
    return { activated };
  },
});

/** Captures an authorized payment if needed, then activates Pro. Null if the payment isn't good. */
async function settle(
  ctx: ActionCtx,
  cfg: BillingConfig,
  row: Doc<"payments">,
  payment: RzpPayment,
): Promise<{ proUntil: number } | null> {
  if (payment.order_id !== row.orderId || payment.amount !== row.amount || payment.currency !== row.currency) {
    console.warn(`settle ${row.orderId}: payment ${payment.id} doesn't match the order`);
    return null;
  }
  let status = payment.status;
  if (status === "authorized") {
    const captured = await razorpay<RzpPayment>(cfg, "POST", `/payments/${encodeURIComponent(payment.id)}/capture`, {
      amount: row.amount,
      currency: row.currency,
    });
    status = captured.status;
  }
  if (status !== "captured") return null;
  return await ctx.runMutation(internal.billing.markPaid, {
    orderId: row.orderId,
    paymentId: payment.id,
    amount: payment.amount,
    currency: payment.currency,
    method: payment.method ?? null,
  });
}

export const orderGuard = internalQuery({
  args: { accountId: v.string(), owner: v.string() },
  returns: v.union(v.null(), v.object({ id: v.id("accounts"), recentOrders: v.number() })),
  handler: async (ctx, { accountId, owner }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return null;
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    return { id: acc._id, recentOrders: recent.filter((r) => r._creationTime > since).length };
  },
});

export const recordOrder = internalMutation({
  args: { accountId: v.id("accounts"), plan: proPlan, amount: v.number(), orderId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert("payments", { ...args, currency: "INR", status: "created", paymentId: null, method: null, paidAt: null });
    return null;
  },
});

export const paymentByOrder = internalQuery({
  args: { orderId: v.string() },
  returns: v.union(v.null(), paymentDocV),
  handler: async (ctx, { orderId }) =>
    await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique(),
});

export const openOrders = internalQuery({
  args: { accountId: v.string(), owner: v.string() },
  returns: v.array(paymentDocV),
  handler: async (ctx, { accountId, owner }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return [];
    const since = Date.now() - SYNC_WINDOW_MS;
    const rows = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(20);
    return rows.filter((r) => r.status === "created" && r._creationTime > since).slice(0, 5);
  },
});

/**
 * Marks an order paid and extends Pro. Idempotent: confirm, sync and the webhook may all report the
 * same payment. Returns null if the order is unknown or the amount doesn't match.
 */
export const markPaid = internalMutation({
  args: { orderId: v.string(), paymentId: v.string(), amount: v.number(), currency: v.string(), method: v.union(v.string(), v.null()) },
  returns: v.union(v.null(), v.object({ proUntil: v.number() })),
  handler: async (ctx, { orderId, paymentId, amount, currency, method }) => {
    const row = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique();
    if (!row || row.amount !== amount || row.currency !== currency) return null;
    const acc = await ctx.db.get(row.accountId);
    if (!acc) return null;
    if (row.status === "paid") return { proUntil: acc.proUntil ?? 0 };
    const now = Date.now();
    const proUntil = extendPro(acc.proUntil, now, PRO_PLANS[row.plan].days);
    await ctx.db.patch(row._id, { status: "paid", paymentId, method, paidAt: now });
    await ctx.db.patch(acc._id, { proUntil });
    await ctx.db.insert("notifications", {
      accountId: acc._id,
      kind: "pro_activated",
      title: "ProTrade Pro is active",
      body: `Payment received. Pro is active until ${formatDay(proUntil)}.`,
      symbol: null,
      refId: paymentId,
      read: false,
    });
    return { proUntil };
  },
});
