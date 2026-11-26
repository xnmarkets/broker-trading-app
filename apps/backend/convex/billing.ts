import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, env, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx } from "./_generated/server";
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
import { patchOwned } from "./lib/owner";
import { needsKyc } from "./lib/kyc";
import { getAppConfig } from "./lib/appConfig";
import { ownedAccount, viewerId } from "./lib/auth";
import { accountById, ledger, notify } from "./lib/engine";
import { maskPhone } from "./lib/ids";
import { allPlans, checkCoupon, planByCode } from "./lib/plans";
import { dec, money } from "@protrade/shared";
import { paymentFields, paymentStatus } from "./schema";
import { normalizeUtr, UPI_ORDER_TTL_MS, upiConfig, upiLink, upiRef } from "./lib/upi";

// Flow: the app asks for an order (createOrder for Pro, createDepositOrder for demo funds), pays in
// Razorpay Checkout, then sends the signed result here (confirm). The server checks the signature and
// asks Razorpay for the payment before activating Pro or crediting the funds. `sync` and the webhook
// catch payments whose app closed before confirming.

const failV = v.object({ ok: v.literal(false), message: v.string() });
const paymentDocV = v.object({ _id: v.id("payments"), _creationTime: v.number(), ...paymentFields });
const fail = (message: string) => ({ ok: false as const, message });
type Fail = ReturnType<typeof fail>;

/** Orders an account may create per hour, so a stuck client can't spam Razorpay. */
const MAX_ORDERS_PER_HOUR = 10;
/** How far back `sync` looks for unconfirmed payments. */
const SYNC_WINDOW_MS = 48 * 3600_000;

/** `plan` of a payment that buys virtual demo funds instead of Pro. */
export const FUNDS_PLAN = "funds";
/**
 * Price of virtual demo funds: paise per virtual $1 ($10,000 = ₹100). Demo funds have no cash value
 * and are never paid out; this is a purchase of practice money, like an in-app top-up.
 */
export const DEPOSIT_PAISE_PER_USD = 1;
/** Smallest and largest single deposit, in virtual USD (Razorpay's minimum charge is ₹1). */
export const DEPOSIT_MIN_USD = 100;
export const DEPOSIT_MAX_USD = 100_000;

/** Active plans from the `plans` table (the admin edits them), in display order. */
export const plans = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    testMode: v.boolean(),
    keyId: v.union(v.string(), v.null()),
    couponsEnabled: v.boolean(),
    /** Razorpay Checkout is available. */
    razorpay: v.boolean(),
    /** Direct UPI is available (pay to this VPA, admin confirms). */
    upi: v.union(v.null(), v.object({ vpa: v.string(), payee: v.string() })),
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
    const upi = upiConfig();
    const enabled = app.proEnabled && (cfg.enabled || upi !== null);
    return {
      enabled,
      testMode: cfg.testMode,
      keyId: enabled && cfg.enabled ? cfg.keyId : null,
      couponsEnabled: app.couponsEnabled,
      razorpay: enabled && cfg.enabled,
      upi: enabled ? upi : null,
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

const upiOrderV = v.object({
  orderId: v.string(),
  plan: v.string(),
  amount: v.number(),
  createdAt: v.number(),
  state: v.union(v.literal("awaiting_utr"), v.literal("review"), v.literal("rejected")),
  utr: v.union(v.string(), v.null()),
  reason: v.union(v.string(), v.null()),
  link: v.union(v.string(), v.null()),
});

type UpiOrder = typeof upiOrderV.type;

function upiOrdersOf(rows: Doc<"payments">[], now: number): UpiOrder[] {
  const cfg = upiConfig();
  return rows
    .filter((r) => r.provider === "upi" && r.plan !== FUNDS_PLAN)
    .flatMap((r): UpiOrder[] => {
      const base = { orderId: r.orderId, plan: r.plan, amount: r.amount, createdAt: r._creationTime, utr: r.utr ?? null, reason: r.rejectReason ?? null };
      if (r.status === "created" && r.utr) return [{ ...base, state: "review" as const, link: null }];
      if (r.status === "created" && now - r._creationTime < UPI_ORDER_TTL_MS)
        return [{ ...base, state: "awaiting_utr" as const, link: cfg ? upiLink(cfg, r.amount, r.orderId) : null }];
      if (r.status === "failed" && r.rejectReason && now - r._creationTime < 7 * 86_400_000) return [{ ...base, state: "rejected" as const, link: null }];
      return [];
    })
    .slice(0, 5);
}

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
    /** Open UPI orders: waiting for a UTR, under review, or rejected (last 7 days). */
    upiOrders: v.array(upiOrderV),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return { proUntil: null, receipts: [], upiOrders: [] };
    const rows = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(100);
    return {
      proUntil: acc.proUntil ?? null,
      receipts: rows
        .filter((r) => r.plan !== FUNDS_PLAN && r.paidAt !== null && r.status !== "created" && r.status !== "failed")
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
      upiOrders: upiOrdersOf(rows, Date.now()),
    };
  },
});



/** Whether deposits can be paid right now, and their price, for the wallet's deposit sheet. */
export const depositInfo = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    testMode: v.boolean(),
    paisePerUsd: v.number(),
    minUsd: v.number(),
    maxUsd: v.number(),
  }),
  handler: async () => {
    const cfg = billingConfig();
    return { enabled: cfg.enabled, testMode: cfg.testMode, paisePerUsd: DEPOSIT_PAISE_PER_USD, minUsd: DEPOSIT_MIN_USD, maxUsd: DEPOSIT_MAX_USD };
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

/**
 * Starts a direct UPI order for Pro: a row with a readable reference, and the upi://pay link the app
 * opens. Nothing activates until the user submits the UTR and an admin approves it.
 */
export const createUpiOrder = action({
  args: { accountId: v.string(), plan: v.string(), couponCode: v.optional(v.string()) },
  returns: v.union(
    v.object({ ok: v.literal(true), orderId: v.string(), amount: v.number(), vpa: v.string(), payee: v.string(), link: v.string() }),
    failV,
  ),
  handler: async (ctx, { accountId, plan, couponCode }): Promise<
    { ok: true; orderId: string; amount: number; vpa: string; payee: string; link: string } | Fail
  > => {
    const upi = upiConfig();
    if (!upi) return fail("UPI payments aren’t available right now.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to buy Pro.");
    const guard: OrderGuard = await ctx.runQuery(internal.billing.orderGuard, { accountId, owner, plan, couponCode });
    if (!guard) return fail("Account not found.");
    if (!guard.ok) return fail(guard.message);
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    const orderId = upiRef();
    await ctx.runMutation(internal.billing.recordOrder, {
      accountId: guard.id,
      plan,
      amount: guard.amount,
      listAmount: guard.listAmount,
      days: guard.days,
      orderId,
      provider: "upi",
      ...(guard.couponId ? { couponId: guard.couponId } : {}),
    });
    return { ok: true as const, orderId, amount: guard.amount, vpa: upi.vpa, payee: upi.payee, link: upiLink(upi, guard.amount, orderId) };
  },
});

/** The user paid over UPI and sends the 12-digit UTR. The order then waits for an admin to confirm it. */
export const submitUtr = mutation({
  args: { accountId: v.string(), orderId: v.string(), utr: v.string() },
  returns: v.union(v.object({ ok: v.literal(true) }), failV),
  handler: async (ctx, { accountId, orderId, utr }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const u = normalizeUtr(utr);
    if (!u) return fail("Enter the 12-digit UTR / UPI reference number from your UPI app.");
    const row = await ctx.db.query("payments").withIndex("by_order", (q) => q.eq("orderId", orderId)).unique();
    if (!row || row.provider !== "upi") return fail("Unknown order.");
    const owner = await ctx.db.get(row.accountId);
    if (!owner || owner.owner !== acc.owner) return fail("Unknown order.");
    if (row.status === "paid") return fail("This payment is already confirmed.");
    if (row.status !== "created" && !(row.status === "failed" && row.rejectReason)) return fail("This order can’t take a UTR any more. Start a new payment.");
    if (row.status === "created" && !row.utr && Date.now() - row._creationTime > UPI_ORDER_TTL_MS) return fail("This order expired. Start a new payment.");
    const taken = await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", u)).take(2);
    if (taken.some((t) => t._id !== row._id)) return fail("This UTR was already used for another payment. Contact support if that’s wrong.");
    await ctx.db.patch(row._id, { status: "created", utr: u, submittedAt: Date.now(), rejectReason: undefined, method: "upi" });
    await ctx.db.insert("activity", {
      kind: "pro_purchase",
      accountId: acc._id,
      text: `${maskPhone(acc.phone)} submitted UPI payment ${row.orderId} · ₹${(row.amount / 100).toLocaleString("en-IN")} · awaiting review`,
      refId: row._id,
    });
    return { ok: true as const };
  },
});

/** Marks unsubmitted UPI orders past their TTL as failed (cron). */
export const expireUpi = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = Date.now() - UPI_ORDER_TTL_MS;
    const rows = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "created")).take(500);
    let n = 0;
    for (const r of rows) {
      if (r.provider === "upi" && !r.utr && r._creationTime < cutoff) {
        await ctx.db.patch(r._id, { status: "failed" });
        n++;
      }
    }
    return n;
  },
});

/** Starts a Razorpay order for virtual demo funds. The funds are credited only after Razorpay confirms the payment. */
export const createDepositOrder = action({
  args: { accountId: v.string(), amount: v.string() },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      orderId: v.string(),
      amount: v.number(),
      currency: v.literal("INR"),
      keyId: v.string(),
      description: v.string(),
      callbackUrl: v.string(),
    }),
    failV,
  ),
  handler: async (ctx, { accountId, amount }): Promise<CreateOrderResult> => {
    const cfg = billingConfig();
    if (!cfg.enabled) return fail("Payments aren’t set up on this server yet.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to deposit.");
    const guard: DepositGuard = await ctx.runQuery(internal.billing.depositGuard, { accountId, owner, amount });
    if (!guard) return fail("Account not found.");
    if (!guard.ok) return fail(guard.message);
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    let order: RzpOrder;
    try {
      order = await razorpay<RzpOrder>(cfg, "POST", "/orders", {
        amount: guard.paise,
        currency: "INR",
        receipt: `funds-${Date.now().toString(36)}`,
        notes: { accountId: guard.id, plan: FUNDS_PLAN, credit: guard.credit },
      });
    } catch (e) {
      console.warn(`createDepositOrder: ${(e as Error).message}`);
      return fail("Couldn’t reach Razorpay. Check your connection and try again.");
    }
    await ctx.runMutation(internal.billing.recordOrder, {
      accountId: guard.id,
      plan: FUNDS_PLAN,
      amount: guard.paise,
      listAmount: guard.paise,
      days: 0,
      orderId: order.id,
      credit: guard.credit,
    });
    return {
      ok: true as const,
      orderId: order.id,
      amount: guard.paise,
      currency: "INR" as const,
      keyId: cfg.keyId,
      description: `Deposit $${Number(guard.credit).toLocaleString("en-US")}`,
      callbackUrl: `${env.CONVEX_SITE_URL}/razorpay/callback`,
    };
  },
});

/** Called with Checkout's success response. Pro activates (or funds are credited) only after Razorpay confirms the payment. */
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
  const what = row.plan === FUNDS_PLAN ? "your deposit is credited" : "Pro activates";
  if (!(await checkoutSignatureValid(cfg.keySecret, args.orderId, args.paymentId, args.signature))) {
    return fail(`The payment signature didn’t match, so nothing was applied. Contact support if money left your account.`);
  }
  try {
    const payment = await razorpay<RzpPayment>(cfg, "GET", `/payments/${encodeURIComponent(args.paymentId)}`);
    const res = await settle(ctx, cfg, row, payment);
    return res ? { ok: true as const, proUntil: res.proUntil } : fail(`Razorpay hasn’t confirmed this payment yet. ${what[0]!.toUpperCase()}${what.slice(1)} automatically once it does.`);
  } catch (e) {
    console.warn(`confirm ${args.orderId}: ${(e as Error).message}`);
    return fail(`Couldn’t verify the payment with Razorpay. ${what[0]!.toUpperCase()}${what.slice(1)} automatically once it’s confirmed.`);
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

type DepositGuard =
  | null
  | { ok: false; message: string }
  | { ok: true; id: Id<"accounts">; recentOrders: number; paise: number; credit: string };

/** Checks an account may deposit this amount now, and prices it. Null = not the owner's account. */
export const depositGuard = internalQuery({
  args: { accountId: v.string(), owner: v.string(), amount: v.string() },
  returns: v.union(
    v.null(),
    v.object({ ok: v.literal(false), message: v.string() }),
    v.object({ ok: v.literal(true), id: v.id("accounts"), recentOrders: v.number(), paise: v.number(), credit: v.string() }),
  ),
  handler: async (ctx, { accountId, owner, amount }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return null;
    const no = (message: string) => ({ ok: false as const, message });
    if (acc.demo) return no("Switch to your live account to deposit.");
    if (acc.status !== "ACTIVE") return no("Your account is blocked. Contact support.");
    if (await needsKyc(ctx, acc)) return no("Verify your identity (KYC) before you deposit.");
    if (!/^\d{1,9}$/.test(amount)) return no("Enter a whole-dollar amount.");
    const usd = Number(amount);
    if (usd < DEPOSIT_MIN_USD || usd > DEPOSIT_MAX_USD) {
      return no(`Deposit between $${DEPOSIT_MIN_USD.toLocaleString("en-US")} and $${DEPOSIT_MAX_USD.toLocaleString("en-US")}.`);
    }
    const cap = (await getAppConfig(ctx)).maxVirtualBalance;
    if (dec(acc.balance).plus(usd).gt(cap)) return no(`Balance is capped at $${Number(cap).toLocaleString("en-US")}.`);
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    return {
      ok: true as const,
      id: acc._id,
      recentOrders: recent.filter((r) => r._creationTime > since).length,
      paise: usd * DEPOSIT_PAISE_PER_USD,
      credit: money(usd),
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
    credit: v.optional(v.string()),
    provider: v.optional(v.literal("upi")),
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
    return rows.filter((r) => r.status === "created" && r.provider !== "upi" && r._creationTime > since).slice(0, 5);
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
    if (row.plan === FUNDS_PLAN) return await creditDeposit(ctx, row, acc, { paymentId, method, now, fee, tax });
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
    // Pro is bought by the person, so it applies across every wallet they own.
    await patchOwned(ctx, acc, { proUntil, ...(acc.firstPaidAt === undefined ? { firstPaidAt: now } : {}) });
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

/** Marks a demo-funds payment paid and credits its virtual funds to the balance. */
async function creditDeposit(
  ctx: MutationCtx,
  row: Doc<"payments">,
  acc: Doc<"accounts">,
  { paymentId, method, now, fee, tax }: { paymentId: string; method: string | null; now: number; fee?: number; tax?: number },
): Promise<{ proUntil: number; fresh: boolean }> {
  const credit = money(row.credit ?? dec(row.amount).div(DEPOSIT_PAISE_PER_USD));
  await ctx.db.patch(row._id, {
    status: "paid",
    paymentId,
    method,
    paidAt: now,
    ...(fee !== undefined ? { fee } : {}),
    ...(tax !== undefined ? { tax } : {}),
  });
  // firstPaidAt is a per-person flag (paying users, conversion), so it goes on every wallet the
  // owner has — matching the Pro path above and landing on the row the user aggregates index.
  if (acc.firstPaidAt === undefined) await patchOwned(ctx, acc, { firstPaidAt: now });
  await recordPaidPayment(ctx, (await ctx.db.get(row._id))!);
  await ledger(ctx, acc._id, "DEPOSIT", credit, paymentId, "Deposit via Razorpay");
  for (const alert of await ctx.db
    .query("alerts")
    .withIndex("by_ref", (q) => q.eq("refType", "payment").eq("refId", row._id))
    .take(10)) {
    if (alert.resolvedAt === null && alert.kind === "payment_not_activated") await ctx.db.patch(alert._id, { resolvedAt: now });
  }
  await ctx.db.insert("activity", {
    kind: "deposit",
    accountId: acc._id,
    text: `${maskPhone(acc.phone)} deposited $${Number(credit).toLocaleString("en-US")} · ₹${(row.amount / 100).toLocaleString("en-IN")}`,
    refId: row._id,
  });
  await notify(ctx, acc._id, "funds_added", "Deposit received", `Payment received. $${credit} credited to your account.`, null, paymentId);
  return { proUntil: acc.proUntil ?? 0, fresh: true };
}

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
