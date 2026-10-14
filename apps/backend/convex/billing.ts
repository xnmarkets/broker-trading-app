import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, env, internalMutation, internalQuery, query, type ActionCtx } from "./_generated/server";
import {
  billingConfig,
  checkoutSignatureValid,
  extendPro,
  formatDay,
  razorpay,
  type BillingConfig,
  type RzpOrder,
  type RzpPayment,
} from "./lib/billing";
import { patchAccount, recordPaidPayment } from "./lib/aggregates";
import { getAppConfig } from "./lib/appConfig";
import { ownedAccount, viewerId } from "./lib/auth";
import { accountById } from "./lib/engine";
import { maskPhone } from "./lib/ids";
import { allPlans, checkCoupon, planByCode } from "./lib/plans";
import { paymentFields, paymentStatus } from "./schema";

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

/** Active plans from the `plans` table (the admin edits them), in display order. */
export const plans = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    testMode: v.boolean(),
    keyId: v.union(v.string(), v.null()),
    couponsEnabled: v.boolean(),
    plans: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        days: v.number(),
        amount: v.number(),
        currency: v.literal("INR"),
        badge: v.union(v.string(), v.null()),
        featureBullets: v.array(v.string()),
      }),
    ),
  }),
  handler: async (ctx) => {
    const cfg = billingConfig();
    const app = await getAppConfig(ctx);
    const enabled = cfg.enabled && app.proEnabled;
    return {
      enabled,
      testMode: cfg.testMode,
      keyId: enabled ? cfg.keyId : null,
      couponsEnabled: app.couponsEnabled,
      plans: (await allPlans(ctx))
        .filter((p) => p.active)
        .map((p) => ({
          id: p.code,
          label: p.name,
          days: p.durationDays,
          amount: p.priceInr,
          currency: "INR" as const,
          badge: p.badge,
          featureBullets: p.featureBullets,
        })),
    };
  },
});

/** The price of a plan with a coupon applied, for the Pro screen. */
export const previewCoupon = query({
  args: { accountId: v.string(), plan: v.string(), code: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), amount: v.number(), discount: v.number(), code: v.string() }),
    failV,
  ),
  handler: async (ctx, { accountId, plan, code }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    if (!(await getAppConfig(ctx)).couponsEnabled) return fail("Coupons aren’t available right now.");
    const p = await planByCode(ctx, plan);
    if (!p || !p.active) return fail("That plan isn’t available.");
    const res = await checkCoupon(ctx, code, p, acc._id, Date.now());
    return res.ok ? { ok: true as const, amount: res.amount, discount: res.discount, code: res.coupon.code } : fail(res.message);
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
        plan: v.string(),
        amount: v.number(),
        currency: v.literal("INR"),
        paymentId: v.union(v.string(), v.null()),
        method: v.union(v.string(), v.null()),
        paidAt: v.number(),
        status: paymentStatus,
        amountRefunded: v.number(),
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
        .filter((r) => r.paidAt !== null && r.status !== "created" && r.status !== "failed")
        .map((r) => ({
          id: r._id,
          plan: r.plan,
          amount: r.amount,
          currency: r.currency,
          paymentId: r.paymentId,
          method: r.method,
          paidAt: r.paidAt ?? r._creationTime,
          status: r.status,
          amountRefunded: r.amountRefunded ?? 0,
        })),
    };
  },
});

type CreateOrderResult =
  | { ok: true; orderId: string; amount: number; currency: "INR"; keyId: string; description: string; callbackUrl: string }
  | Fail;
type OrderGuard =
  | null
  | { ok: false; message: string }
  | {
      ok: true;
      id: Id<"accounts">;
      recentOrders: number;
      amount: number;
      listAmount: number;
      days: number;
      label: string;
      couponId: Id<"coupons"> | null;
      couponCode: string | null;
    };

export const createOrder = action({
  args: { accountId: v.string(), plan: v.string(), couponCode: v.optional(v.string()) },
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
  handler: async (ctx, { accountId, plan, couponCode }): Promise<CreateOrderResult> => {
    const cfg = billingConfig();
    if (!cfg.enabled) return fail("Payments aren’t set up on this server yet.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to buy Pro.");
    const guard: OrderGuard = await ctx.runQuery(internal.billing.orderGuard, { accountId, owner, plan, couponCode });
    if (!guard) return fail("Account not found.");
    if (!guard.ok) return fail(guard.message);
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    let order: RzpOrder;
    try {
      order = await razorpay<RzpOrder>(cfg, "POST", "/orders", {
        amount: guard.amount,
        currency: "INR",
        receipt: `pro-${plan}-${Date.now().toString(36)}`,
        notes: { accountId: guard.id, plan, ...(guard.couponId ? { coupon: guard.couponCode } : {}) },
      });
    } catch (e) {
      console.warn(`createOrder: ${(e as Error).message}`);
      return fail("Couldn’t reach Razorpay. Check your connection and try again.");
    }
    await ctx.runMutation(internal.billing.recordOrder, {
      accountId: guard.id,
      plan,
      amount: guard.amount,
      listAmount: guard.listAmount,
      days: guard.days,
      orderId: order.id,
      ...(guard.couponId ? { couponId: guard.couponId } : {}),
    });
    return {
      ok: true as const,
      orderId: order.id,
      amount: guard.amount,
      currency: "INR" as const,
      keyId: cfg.keyId,
      description: guard.label,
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
    ...(typeof payment.fee === "number" ? { fee: payment.fee } : {}),
    ...(typeof payment.tax === "number" ? { tax: payment.tax } : {}),
  });
}

/** Checks an account may buy this plan now, and prices it (coupon included). Null = not the owner's account. */
export const orderGuard = internalQuery({
  args: { accountId: v.string(), owner: v.string(), plan: v.optional(v.string()), couponCode: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({ ok: v.literal(false), message: v.string() }),
    v.object({
      ok: v.literal(true),
      id: v.id("accounts"),
      recentOrders: v.number(),
      amount: v.number(),
      listAmount: v.number(),
      days: v.number(),
      label: v.string(),
      couponId: v.union(v.id("coupons"), v.null()),
      couponCode: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { accountId, owner, plan, couponCode }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return null;
    const no = (message: string) => ({ ok: false as const, message });
    if (acc.status !== "ACTIVE") return no("Your account is blocked. Contact support.");
    const app = await getAppConfig(ctx);
    if (!app.proEnabled) return no("XN Markets Pro isn’t available right now.");
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    const p = plan === undefined ? null : await planByCode(ctx, plan);
    if (!p || !p.active) return no("That plan isn’t available.");
    let amount = p.priceInr;
    let coupon: Doc<"coupons"> | null = null;
    if (couponCode && couponCode.trim() !== "") {
      if (!app.couponsEnabled) return no("Coupons aren’t available right now.");
      const c = await checkCoupon(ctx, couponCode, p, acc._id, Date.now());
      if (!c.ok) return no(c.message);
      amount = c.amount;
      coupon = c.coupon;
    }
    return {
      ok: true as const,
      id: acc._id,
      recentOrders: recent.filter((r) => r._creationTime > since).length,
      amount,
      listAmount: p.priceInr,
      days: p.durationDays,
      label: p.name,
      couponId: coupon?._id ?? null,
      couponCode: coupon?.code ?? null,
    };
  },
});

export const recordOrder = internalMutation({
  args: {
    accountId: v.id("accounts"),
    plan: v.string(),
    amount: v.number(),
    listAmount: v.number(),
    days: v.number(),
    orderId: v.string(),
    couponId: v.optional(v.id("coupons")),
  },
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
  args: {
    orderId: v.string(),
    paymentId: v.string(),
    amount: v.number(),
    currency: v.string(),
    method: v.union(v.string(), v.null()),
    fee: v.optional(v.number()),
    tax: v.optional(v.number()),
  },
  returns: v.union(v.null(), v.object({ proUntil: v.number(), fresh: v.boolean() })),
  handler: async (ctx, { orderId, paymentId, amount, currency, method, fee, tax }) => {
    const row = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique();
    if (!row || row.amount !== amount || row.currency !== currency) return null;
    const acc = await ctx.db.get(row.accountId);
    if (!acc) return null;
    if (row.status !== "created" && row.status !== "failed") {
      if (fee !== undefined && row.fee === undefined) await ctx.db.patch(row._id, { fee, ...(tax !== undefined ? { tax } : {}) });
      return { proUntil: acc.proUntil ?? 0, fresh: false };
    }
    const now = Date.now();
    const days = row.days ?? (await planByCode(ctx, row.plan))?.durationDays ?? 30;
    const proUntil = extendPro(acc.proUntil, now, days);
    await ctx.db.patch(row._id, {
      status: "paid",
      paymentId,
      method,
      paidAt: now,
      days,
      ...(fee !== undefined ? { fee } : {}),
      ...(tax !== undefined ? { tax } : {}),
    });
    await patchAccount(ctx, acc._id, { proUntil, ...(acc.firstPaidAt === undefined ? { firstPaidAt: now } : {}) });
    await recordPaidPayment(ctx, (await ctx.db.get(row._id))!);
    if (row.couponId) {
      const coupon = await ctx.db.get(row.couponId);
      if (coupon) {
        await ctx.db.patch(coupon._id, { redemptions: coupon.redemptions + 1 });
        await ctx.db.insert("couponRedemptions", {
          couponId: coupon._id,
          accountId: acc._id,
          paymentId: row._id,
          discount: (row.listAmount ?? row.amount) - row.amount,
        });
      }
    }
    // A payment that activates late closes any "paid but not activated" alert for it.
    for (const alert of await ctx.db
      .query("alerts")
      .withIndex("by_ref", (q) => q.eq("refType", "payment").eq("refId", row._id))
      .take(10)) {
      if (alert.resolvedAt === null && alert.kind === "payment_not_activated") await ctx.db.patch(alert._id, { resolvedAt: now });
    }
    const rupees = `₹${(amount / 100).toLocaleString("en-IN")}`;
    await ctx.db.insert("activity", {
      kind: "pro_purchase",
      accountId: acc._id,
      text: `${maskPhone(acc.phone)} bought Pro · ${days >= 360 ? "12 months" : `${days} days`} · ${rupees}`,
      refId: row._id,
    });
    await ctx.db.insert("notifications", {
      accountId: acc._id,
      kind: "pro_activated",
      title: "XN Markets Pro is active",
      body: `Payment received. Pro is active until ${formatDay(proUntil)}.`,
      symbol: null,
      refId: paymentId,
      read: false,
      route: "/pro",
    });
    return { proUntil, fresh: true };
  },
});

/** Razorpay reported the payment failed: mark the order failed unless it already went through. */
export const markFailed = internalMutation({
  args: { orderId: v.string(), paymentId: v.string(), method: v.union(v.string(), v.null()) },
  returns: v.boolean(),
  handler: async (ctx, { orderId, paymentId, method }) => {
    const row = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique();
    if (!row || row.status !== "created") return false;
    await ctx.db.patch(row._id, { status: "failed", paymentId, method });
    return true;
  },
});
