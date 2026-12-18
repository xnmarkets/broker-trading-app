import { paginationOptsValidator, type PaginationResult } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { recordRefund } from "../lib/aggregates";
import { formatDay } from "../lib/billing";
import { ensureAppConfig, getAppConfig } from "../lib/appConfig";
import { cleanBankAccount, cleanCryptoDeposit, depositRate, RATE_RE, upiConfig, upiSource, VPA_RE, withdrawRate } from "../lib/upi";
import { maskPhone } from "../lib/ids";
import { emailUser } from "../lib/email";
import { rateLimiter } from "../lib/limits";
import { applyRefundToPayment, refundActivity } from "../lib/refunds";
import { bankAccountV, cryptoDepositV, paymentStatus, refundStatus } from "../schema";
import { audit, invalid, requireAdmin, requireReason, requireUserReason } from "./lib";
import { pageV } from "./shape";

// Payments and refunds (admin section 6.4). All new payments are direct UPI to our merchant VPA,
// confirmed by an admin against the merchant statement; refunds are sent back by hand and recorded
// here. Older Razorpay payments stay in the table as history.

export const paymentRowV = v.object({
  id: v.id("payments"),
  createdAt: v.number(),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
  plan: v.string(),
  amount: v.number(),
  listAmount: v.union(v.number(), v.null()),
  coupon: v.union(v.string(), v.null()),
  method: v.union(v.string(), v.null()),
  status: paymentStatus,
  orderId: v.string(),
  paymentId: v.union(v.string(), v.null()),
  paidAt: v.union(v.number(), v.null()),
  days: v.union(v.number(), v.null()),
  amountRefunded: v.number(),
  fee: v.union(v.number(), v.null()),
  tax: v.union(v.number(), v.null()),
  provider: v.union(v.literal("razorpay"), v.literal("upi")),
  utr: v.union(v.string(), v.null()),
});

export async function paymentRow(ctx: QueryCtx, p: Doc<"payments">) {
  const acc = await ctx.db.get(p.accountId);
  const coupon = p.couponId ? await ctx.db.get(p.couponId) : null;
  return {
    id: p._id,
    createdAt: p.createdAt ?? Math.floor(p._creationTime),
    accountId: p.accountId,
    accountNumber: acc?.number ?? "—",
    phone: maskPhone(acc?.phone),
    plan: p.plan,
    amount: p.amount,
    listAmount: p.listAmount ?? null,
    coupon: coupon?.code ?? null,
    method: p.method,
    status: p.status,
    orderId: p.orderId,
    paymentId: p.paymentId,
    paidAt: p.paidAt,
    days: p.days ?? null,
    amountRefunded: p.amountRefunded ?? 0,
    fee: p.fee ?? null,
    tax: p.tax ?? null,
    provider: p.provider ?? ("razorpay" as const),
    utr: p.utr ?? null,
  };
}

const done = <T>(page: T[]): PaginationResult<T> => ({ page, isDone: true, continueCursor: "" });

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    status: v.optional(paymentStatus),
    plan: v.optional(v.string()),
    method: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    minAmount: v.optional(v.number()),
    maxAmount: v.optional(v.number()),
    refunded: v.optional(v.boolean()),
  },
  returns: pageV(paymentRowV),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "payments.view");
    const term = args.search?.trim();
    let res: PaginationResult<Doc<"payments">>;
    if (term) {
      res = done(await searchPayments(ctx, term));
    } else if (args.status) {
      res = await ctx.db
        .query("payments")
        .withIndex("by_status", (q) => q.eq("status", args.status!))
        .order("desc")
        .paginate(args.paginationOpts);
    } else {
      res = await ctx.db
        .query("payments")
        .withIndex("by_creation_time", (q) => q.gte("_creationTime", args.from ?? 0).lte("_creationTime", args.to ?? Number.MAX_SAFE_INTEGER))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    const rows = res.page.filter(
      (p) =>
        (!args.plan || p.plan === args.plan) &&
        (!args.method || p.method === args.method) &&
        (args.minAmount === undefined || p.amount >= args.minAmount) &&
        (args.maxAmount === undefined || p.amount <= args.maxAmount) &&
        (args.refunded === undefined || (p.amountRefunded ?? 0) > 0 === args.refunded) &&
        (args.from === undefined || (p.createdAt ?? p._creationTime) >= args.from) &&
        (args.to === undefined || (p.createdAt ?? p._creationTime) <= args.to),
    );
    return { ...res, page: await Promise.all(rows.map((p) => paymentRow(ctx, p))) };
  },
});

/** Order id, payment id, refund id, account number or phone. */
async function searchPayments(ctx: QueryCtx, term: string): Promise<Doc<"payments">[]> {
  if (term.startsWith("order_")) {
    const p = await ctx.db.query("payments").withIndex("by_order", (q) => q.eq("orderId", term)).unique();
    return p ? [p] : [];
  }
  if (term.startsWith("pay_")) {
    return await ctx.db.query("payments").withIndex("by_payment", (q) => q.eq("paymentId", term)).take(5);
  }
  if (term.startsWith("rfnd_")) {
    const r = await ctx.db.query("refunds").withIndex("by_rzp", (q) => q.eq("razorpayRefundId", term)).unique();
    const p = r ? await ctx.db.get(r.paymentId) : null;
    return p ? [p] : [];
  }
  const digits = term.replace(/\D/g, "");
  if (!digits) return [];
  if (/^XN[A-Z0-9]{8}$/i.test(term)) {
    const p = await ctx.db.query("payments").withIndex("by_order", (q) => q.eq("orderId", term.toUpperCase())).unique();
    return p ? [p] : [];
  }
  if (digits.length === 12) {
    const byUtr = await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", digits)).take(5);
    if (byUtr.length) return byUtr;
  }
  let acc = await ctx.db.query("accounts").withIndex("by_number", (q) => q.eq("number", digits)).unique();
  if (!acc) {
    const hits = await ctx.db
      .query("accounts")
      .withSearchIndex("search", (q) => q.search("search", digits))
      .take(1);
    acc = hits[0] ?? null;
  }
  if (!acc) return [];
  return await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", acc._id)).order("desc").take(100);
}

const refundRowV = v.object({
  id: v.id("refunds"),
  amount: v.number(),
  status: refundStatus,
  reason: v.string(),
  proAction: v.union(v.literal("revoke"), v.literal("keep")),
  daysRevoked: v.number(),
  razorpayRefundId: v.union(v.string(), v.null()),
  reference: v.union(v.string(), v.null()),
  createdAt: v.number(),
  processedAt: v.union(v.number(), v.null()),
  admin: v.union(v.string(), v.null()),
  error: v.union(v.string(), v.null()),
});

export const get = query({
  args: { paymentId: v.id("payments") },
  returns: v.union(
    v.null(),
    v.object({
      row: paymentRowV,
      account: v.object({
        id: v.id("accounts"),
        number: v.string(),
        phone: v.string(),
        status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
        proUntil: v.union(v.number(), v.null()),
      }),
      daysRevoked: v.number(),
      refundable: v.number(),
      refunds: v.array(refundRowV),
      webhooks: v.array(
        v.object({ id: v.id("webhookEvents"), at: v.number(), event: v.string(), signatureValid: v.boolean(), result: v.string() }),
      ),
      alerts: v.array(v.object({ id: v.id("alerts"), kind: v.string(), message: v.string(), at: v.number(), resolvedAt: v.union(v.number(), v.null()) })),
      timeline: v.array(v.object({ at: v.number(), title: v.string(), detail: v.union(v.string(), v.null()), tone: v.string() })),
    }),
  ),
  handler: async (ctx, { paymentId }) => {
    await requireAdmin(ctx, "payments.view");
    const p = await ctx.db.get(paymentId);
    if (!p) return null;
    const acc = (await ctx.db.get(p.accountId))!;
    const refunds = await ctx.db.query("refunds").withIndex("by_payment", (q) => q.eq("paymentId", p._id)).order("desc").take(50);
    const hooksByOrder = await ctx.db.query("webhookEvents").withIndex("by_order", (q) => q.eq("orderId", p.orderId)).take(50);
    const hooksByPayment = p.paymentId
      ? await ctx.db.query("webhookEvents").withIndex("by_payment", (q) => q.eq("paymentId", p.paymentId)).take(50)
      : [];
    const hooks = [...new Map([...hooksByOrder, ...hooksByPayment].map((h) => [h._id, h])).values()].sort((a, b) => a._creationTime - b._creationTime);
    const alerts = await ctx.db.query("alerts").withIndex("by_ref", (q) => q.eq("refType", "payment").eq("refId", p._id)).take(20);
    const pending = refunds.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0);
    const admins = new Map<string, string>();
    for (const r of refunds) {
      if (r.adminId && !admins.has(r.adminId)) admins.set(r.adminId, (await ctx.db.get(r.adminId))?.email ?? "admin");
    }
    const timeline: Array<{ at: number; title: string; detail: string | null; tone: string }> = [
      { at: p.createdAt ?? Math.floor(p._creationTime), title: "Order created", detail: p.orderId, tone: "neutral" },
    ];
    for (const h of hooks) {
      timeline.push({ at: Math.floor(h._creationTime), title: `Webhook ${h.event}`, detail: `${h.signatureValid ? "signature valid" : "INVALID signature"} · ${h.result}`, tone: h.signatureValid ? "neutral" : "bad" });
    }
    if (p.status === "failed") timeline.push({ at: p.createdAt ?? Math.floor(p._creationTime), title: p.provider === "upi" ? (p.rejectReason ? "Rejected" : "Expired") : "Checkout failed", detail: p.paymentId, tone: "bad" });
    if (p.paidAt) {
      timeline.push({ at: p.paidAt, title: p.plan === "funds" ? "Paid and funds credited" : "Paid and Pro activated", detail: `${p.paymentId ?? ""} · +${p.days ?? "?"} days`, tone: "good" });
    }
    for (const r of refunds) {
      timeline.push({
        at: r.createdAt,
        title: `Refund ${r.status}`,
        detail: `₹${(r.amount / 100).toLocaleString("en-IN")} · ${r.proAction === "revoke" ? `revoked ${r.daysRevoked} days` : "kept Pro"} · ${r.reason}`,
        tone: r.status === "failed" ? "bad" : "neutral",
      });
    }
    return {
      row: await paymentRow(ctx, p),
      account: { id: acc._id, number: acc.number, phone: maskPhone(acc.phone), status: acc.status, proUntil: acc.proUntil ?? null },
      daysRevoked: p.daysRevoked ?? 0,
      refundable: p.paidAt ? Math.max(0, p.amount - pending) : 0,
      refunds: refunds.map((r) => ({
        id: r._id,
        amount: r.amount,
        status: r.status,
        reason: r.reason,
        proAction: r.proAction,
        daysRevoked: r.daysRevoked,
        razorpayRefundId: r.razorpayRefundId,
        reference: r.reference ?? null,
        createdAt: r.createdAt,
        processedAt: r.processedAt,
        admin: r.adminId ? admins.get(r.adminId) ?? null : null,
        error: r.error,
      })),
      webhooks: hooks.map((h) => ({ id: h._id, at: Math.floor(h._creationTime), event: h.event, signatureValid: h.signatureValid, result: h.result })),
      alerts: alerts.map((a) => ({ id: a._id, kind: a.kind, message: a.message, at: Math.floor(a._creationTime), resolvedAt: a.resolvedAt })),
      timeline: timeline.sort((a, b) => a.at - b.at),
    };
  },
});

// ---------------- alerts ----------------

export const alerts = query({
  args: {},
  returns: v.array(
    v.object({ id: v.id("alerts"), kind: v.string(), message: v.string(), refType: v.string(), refId: v.string(), at: v.number() }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "payments.view");
    const rows = await ctx.db.query("alerts").withIndex("by_resolved", (q) => q.eq("resolvedAt", null)).order("desc").take(100);
    return rows.map((a) => ({ id: a._id, kind: a.kind, message: a.message, refType: a.refType, refId: a.refId, at: Math.floor(a._creationTime) }));
  },
});

export const resolveAlert = mutation({
  args: { alertId: v.id("alerts"), note: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { alertId, note }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const a = await ctx.db.get(alertId);
    if (!a) throw invalid("Alert not found.");
    if (a.resolvedAt !== null) return null;
    await ctx.db.patch(alertId, { resolvedAt: Date.now(), resolvedBy: me.admin._id });
    await audit(ctx, me, { action: "alert.resolve", targetType: a.refType, targetId: a.refId, before: { kind: a.kind }, after: { resolved: true }, ...(note ? { reason: note } : {}) });
    return null;
  },
});

// ---------------- refunds ----------------

/**
 * Records a refund the admin sent back by hand over UPI (from the merchant app), and applies it:
 * payment status, optional Pro revoke, revenue totals and a notification. Nothing is sent from here.
 */
export const refund = mutation({
  args: {
    paymentId: v.id("payments"),
    amount: v.number(),
    reason: v.string(),
    proAction: v.union(v.literal("revoke"), v.literal("keep")),
    idempotencyKey: v.string(),
    /** UTR of the refund transfer, if the admin has it. */
    reference: v.optional(v.string()),
  },
  returns: v.object({ refundId: v.id("refunds"), status: refundStatus, message: v.string() }),
  handler: async (ctx, { paymentId, amount, reason, proAction, idempotencyKey, reference }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const why = requireReason(reason);
    if (idempotencyKey.length < 8 || idempotencyKey.length > 64) throw invalid("Missing idempotency key.");
    const prior = await ctx.db.query("refunds").withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey)).unique();
    if (prior) return { refundId: prior._id, status: prior.status, message: "This refund was already recorded." };
    if (!Number.isInteger(amount) || amount < 100) throw invalid("Refund at least ₹1 (amounts are in paise).");
    const ref = reference?.replace(/\s/g, "") || null;
    if (ref !== null && !/^[A-Za-z0-9]{6,35}$/.test(ref)) throw invalid("The refund reference should be the UTR (letters and digits).");
    const p = await ctx.db.get(paymentId);
    if (!p || p.paidAt === null) throw invalid("Only paid payments can be refunded.");
    const others = await ctx.db.query("refunds").withIndex("by_payment", (q) => q.eq("paymentId", paymentId)).take(50);
    const committed = others.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0);
    if (committed + amount > p.amount) {
      throw invalid(`Only ₹${((p.amount - committed) / 100).toLocaleString("en-IN")} of this payment is left to refund.`);
    }
    await rateLimiter.limit(ctx, "refund", { key: me.admin._id, throws: true });
    const now = Date.now();
    const days = p.days ?? 0;
    const daysRevoked = proAction === "revoke" ? Math.max(0, days - (p.daysRevoked ?? 0)) : 0;
    const refundId = await ctx.db.insert("refunds", {
      paymentId,
      accountId: p.accountId,
      razorpayRefundId: null,
      ...(ref ? { reference: ref } : {}),
      amount,
      status: "processed",
      reason: why,
      proAction,
      daysRevoked,
      adminId: me.admin._id,
      createdAt: now,
      processedAt: now,
      idempotencyKey,
      error: null,
    });
    const row = (await ctx.db.get(refundId))!;
    const { proAfter } = await applyRefundToPayment(ctx, row, 1);
    await recordRefund(ctx, row, now);
    await refundActivity(ctx, row);
    await ctx.db.insert("notifications", {
      accountId: p.accountId,
      kind: "admin_message",
      title: "Refund sent",
      body:
        `We've sent ₹${(amount / 100).toLocaleString("en-IN")} back to you over UPI for payment ${p.orderId}${ref ? ` (refund UTR ${ref})` : ""}.` +
        (proAction === "revoke" && proAfter !== undefined ? ` Pro now ends on ${formatDay(proAfter)}.` : ""),
      symbol: null,
      refId: refundId,
      read: false,
      route: "/pro",
    });
    await audit(ctx, me, {
      action: "payment.refund",
      targetType: "payment",
      targetId: paymentId,
      before: { status: p.status, amountRefunded: p.amountRefunded ?? 0 },
      after: { refund: refundId, amountPaise: amount, proAction, daysRevoked, reference: ref },
      reason: why,
    });
    return { refundId, status: "processed" as const, message: "Refund recorded." };
  },
});

/** Refunds list across all payments (Revenue & reports, exports). */
export const refunds = query({
  args: { paginationOpts: paginationOptsValidator, status: v.optional(refundStatus) },
  returns: pageV(
    v.object({
      id: v.id("refunds"),
      paymentId: v.id("payments"),
      accountId: v.id("accounts"),
      accountNumber: v.string(),
      amount: v.number(),
      status: refundStatus,
      reason: v.string(),
      proAction: v.union(v.literal("revoke"), v.literal("keep")),
      razorpayRefundId: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { paginationOpts, status }) => {
    await requireAdmin(ctx, "payments.view");
    const res = status
      ? await ctx.db.query("refunds").withIndex("by_status", (q) => q.eq("status", status)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("refunds").order("desc").paginate(paginationOpts);
    const page = [];
    for (const r of res.page) {
      const acc = await ctx.db.get(r.accountId);
      page.push({
        id: r._id,
        paymentId: r.paymentId,
        accountId: r.accountId,
        accountNumber: acc?.number ?? "—",
        amount: r.amount,
        status: r.status,
        reason: r.reason,
        proAction: r.proAction,
        razorpayRefundId: r.razorpayRefundId,
        createdAt: r.createdAt,
      });
    }
    return { ...res, page };
  },
});

// Direct UPI (no gateway). The user pays our merchant VPA and enters the UTR; an admin finds that UTR
// in the merchant app's statement, checks the amount, and approves or rejects here.

const upiReviewRowV = v.object({
  ...paymentRowV.fields,
  submittedAt: v.union(v.number(), v.null()),
  rejectReason: v.union(v.string(), v.null()),
  /** Signed URL of the payment screenshot the user uploaded. */
  proofUrl: v.union(v.string(), v.null()),
  /** Other payments of this person that already used this UTR (should always be 0). */
  utrClash: v.number(),
  /** Funds orders: the USD it credits (for a crypto deposit, the USDT sent). */
  credit: v.union(v.string(), v.null()),
});

export const upiQueue = query({
  args: { view: v.union(v.literal("review"), v.literal("recent")) },
  returns: v.array(upiReviewRowV),
  handler: async (ctx, { view }) => {
    await requireAdmin(ctx, "payments.view");
    const rows =
      view === "review"
        ? (await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "created")).order("asc").take(500)).filter(
            (p) => p.provider === "upi" && p.utr,
          )
        : (await ctx.db.query("payments").order("desc").take(1000)).filter((p) => p.provider === "upi" && p.utr).slice(0, 100);
    return await Promise.all(
      rows.map(async (p) => {
        const same = p.utr ? await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", p.utr)).take(5) : [];
        return {
          ...(await paymentRow(ctx, p)),
          submittedAt: p.submittedAt ?? null,
          rejectReason: p.rejectReason ?? null,
          proofUrl: p.proofId ? await ctx.storage.getUrl(p.proofId) : null,
          utrClash: same.filter((x) => x._id !== p._id).length,
          credit: p.credit ?? null,
        };
      }),
    );
  },
});

/** The UTR is in the merchant statement with the right amount: mark paid and activate Pro. */
export const upiApprove = mutation({
  args: { paymentId: v.id("payments"), note: v.optional(v.string()) },
  returns: v.object({ message: v.string() }),
  handler: async (ctx, { paymentId, note }): Promise<{ message: string }> => {
    const me = await requireAdmin(ctx, "payments.refund");
    const p = await ctx.db.get(paymentId);
    if (!p || p.provider !== "upi") throw invalid("Not a UPI payment.");
    if (!p.utr) throw invalid("The user hasn't submitted a UTR yet.");
    if (p.status !== "created") throw invalid(`Already ${p.status}.`);
    const clash = (await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", p.utr)).take(5)).filter((x) => x._id !== p._id);
    if (clash.length) throw invalid("This UTR is on another payment too. Check both before approving.");
    const res: { proUntil: number; fresh: boolean } | null = await ctx.runMutation(internal.billing.markPaid, {
      orderId: p.orderId,
      paymentId: p.utr,
      amount: p.amount,
      currency: p.currency,
      method: p.method === "crypto" ? "crypto" : "upi",
    });
    if (!res) throw invalid("Couldn't activate: the order or account is missing.");
    await audit(ctx, me, {
      action: "payment.upi_approve",
      targetType: "payment",
      targetId: p._id,
      before: { status: p.status },
      after: { status: "paid", utr: p.utr, proUntil: res.proUntil },
      ...(note?.trim() ? { reason: note.trim().slice(0, 500) } : {}),
    });
    const credited = `$${Number(p.credit ?? 0).toLocaleString("en-US")}`;
    return { message: p.plan === "funds" ? `Approved. ${credited} credited.` : `Approved. Pro is active until ${formatDay(res.proUntil)}.` };
  },
});

/** The UTR isn't in the statement, or the amount is wrong: reject with a reason the user sees. */
export const upiReject = mutation({
  args: { paymentId: v.id("payments"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { paymentId, reason }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const why = requireUserReason(reason);
    const p = await ctx.db.get(paymentId);
    if (!p || p.provider !== "upi") throw invalid("Not a UPI payment.");
    if (p.status !== "created") throw invalid(`Already ${p.status}.`);
    await ctx.db.patch(p._id, { status: "failed", rejectReason: why });
    await ctx.db.insert("notifications", {
      accountId: p.accountId,
      kind: "admin_message",
      title: p.method === "crypto" ? "Crypto deposit not confirmed" : "UPI payment not confirmed",
      body:
        p.method === "crypto"
          ? `We couldn't confirm your crypto deposit ${p.orderId}${p.utr ? ` (transaction ${p.utr.slice(0, 10)}…)` : ""}: ${why}. Contact support if you think that's wrong.`
          : `We couldn't confirm your UPI payment ${p.orderId}${p.utr ? ` (UTR ${p.utr})` : ""}: ${why}. You can correct the UTR on the Pro screen or contact support.`,
      symbol: null,
      refId: p.orderId,
      read: false,
      route: "/pro",
    });
    if (p.plan === "funds") {
      await emailUser(ctx, p.accountId, `deposit-rejected/${p._id}`, "Deposit not confirmed", [
        p.method === "crypto"
          ? `We couldn't confirm your crypto deposit ${p.orderId}${p.utr ? ` (transaction ${p.utr.slice(0, 10)}…)` : ""}.`
          : `We couldn't confirm your UPI payment ${p.orderId}${p.utr ? ` (UTR ${p.utr})` : ""}.`,
        `Reason: ${why}`,
        `Nothing was credited. Contact support from the app if you think this is wrong.`,
      ]);
    }
    await audit(ctx, me, { action: "payment.upi_reject", targetType: "payment", targetId: p._id, before: { status: p.status, utr: p.utr }, after: { status: "failed" }, reason: why });
    return null;
  },
});

/** Where UPI payments go now, and whether an admin set it. */
export const upiSettings = query({
  args: {},
  returns: v.object({
    vpa: v.union(v.string(), v.null()),
    payee: v.union(v.string(), v.null()),
    source: v.union(v.literal("admin"), v.literal("env"), v.literal("default")),
    qrUrl: v.union(v.string(), v.null()),
    /** Bank account shown to users under the UPI ID, or null if none is set. */
    bank: v.union(bankAccountV, v.null()),
    /** Deposit rate: rupees per $1 credited. */
    inrPerUsd: v.string(),
    /** Withdrawal rate: rupees paid out per $1 withdrawn. */
    withdrawInrPerUsd: v.string(),
    /** False while withdrawals still follow the deposit rate (no withdrawal rate saved). */
    withdrawRateSet: v.boolean(),
    /** USDT address shown for crypto deposits, or null if crypto deposits are off. */
    crypto: v.union(cryptoDepositV, v.null()),
    /** Uploaded crypto deposit QR image, or null (the app then builds a QR from the address). */
    cryptoQrUrl: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "payments.view");
    const app = await getAppConfig(ctx);
    const cfg = upiConfig(app);
    return { vpa: cfg?.vpa ?? null, payee: cfg?.payee ?? null, source: upiSource(app), qrUrl: app.upiQrId ? await ctx.storage.getUrl(app.upiQrId) : null, bank: app.bankAccount ?? null, inrPerUsd: depositRate(app), withdrawInrPerUsd: withdrawRate(app), withdrawRateSet: app.withdrawInrPerUsd !== undefined, crypto: app.cryptoDeposit ?? null, cryptoQrUrl: app.cryptoQrId ? await ctx.storage.getUrl(app.cryptoQrId) : null };
  },
});

/**
 * Changes the UPI ID (and payee name) every new payment goes to. Orders already waiting for a UTR
 * keep the link they were given; the app shows the new ID on the next "Pay with UPI".
 */
export const setUpi = mutation({
  args: { vpa: v.string(), payee: v.string(), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { vpa, payee, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const id = vpa.trim();
    const name = payee.trim().replace(/\s+/g, " ");
    if (!VPA_RE.test(id)) throw invalid("Enter a UPI ID like name@ybl or 9876543210@paytm.");
    if (name.length < 2 || name.length > 50) throw invalid("Payee name: 2–50 characters.");
    const doc = await ensureAppConfig(ctx);
    const before = upiConfig(doc);
    await ctx.db.patch(doc._id, { upiVpa: id, upiPayee: name });
    await audit(ctx, me, {
      action: "config.upi",
      targetType: "config",
      targetId: "upi",
      before: { vpa: before?.vpa ?? null, payee: before?.payee ?? null },
      after: { vpa: id, payee: name },
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});

/**
 * Sets (or, with null, removes) the bank account the app shows under the UPI ID, so users can pay
 * by NEFT / IMPS / RTGS and submit that transfer's reference like a UTR.
 */
export const setBankAccount = mutation({
  args: { bank: v.union(bankAccountV, v.null()), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { bank, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    let next: typeof bank = null;
    if (bank) {
      const r = cleanBankAccount(bank);
      if (!r.ok) throw invalid(r.message);
      next = r.bank;
    }
    const doc = await ensureAppConfig(ctx);
    const before = doc.bankAccount ?? null;
    await ctx.db.patch(doc._id, { bankAccount: next ?? undefined });
    await audit(ctx, me, {
      action: next ? "config.bank_account" : "config.bank_account_remove",
      targetType: "config",
      targetId: "bank_account",
      before: { bank: before },
      after: { bank: next },
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});

/** Sets (or, with null, removes) the USDT address users deposit crypto to. Null hides crypto deposits. */
export const setCryptoDeposit = mutation({
  args: { crypto: v.union(cryptoDepositV, v.null()), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { crypto, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    let next: typeof crypto = null;
    if (crypto) {
      const r = cleanCryptoDeposit(crypto);
      if (!r.ok) throw invalid(r.message);
      next = r.crypto;
    }
    const doc = await ensureAppConfig(ctx);
    const before = doc.cryptoDeposit ?? null;
    // Turning crypto deposits off drops the uploaded QR too, so a stale QR can't come back with a new address.
    const dropQr = !next && doc.cryptoQrId ? doc.cryptoQrId : null;
    await ctx.db.patch(doc._id, { cryptoDeposit: next ?? undefined, ...(dropQr ? { cryptoQrId: undefined } : {}) });
    if (dropQr) await ctx.storage.delete(dropQr);
    await audit(ctx, me, {
      action: next ? "config.crypto_deposit" : "config.crypto_deposit_remove",
      targetType: "config",
      targetId: "crypto_deposit",
      before: { crypto: before },
      after: { crypto: next },
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});

/** A one-time URL the admin site uploads the payment QR image to. */
export const generateQrUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireAdmin(ctx, "settings.manage");
    return await ctx.storage.generateUploadUrl();
  },
});

/** Checks an uploaded QR image: it exists, is a PNG / JPG / WebP, and is at most 5 MB. */
async function checkQrUpload(ctx: MutationCtx, storageId: Id<"_storage">) {
  const meta = await ctx.db.system.get("_storage", storageId);
  if (!meta) throw invalid("The upload didn't finish. Try again.");
  if (!meta.contentType || !["image/png", "image/jpeg", "image/webp"].includes(meta.contentType)) throw invalid("Upload the QR as a PNG or JPG image.");
  if (meta.size > 5 * 1024 * 1024) throw invalid("The QR image must be 5 MB or smaller.");
}

/** Sets (or, with null, removes) the payment QR image the app shows on the payment card. */
export const setUpiQr = mutation({
  args: { storageId: v.union(v.id("_storage"), v.null()) },
  returns: v.null(),
  handler: async (ctx, { storageId }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    if (storageId) await checkQrUpload(ctx, storageId);
    const doc = await ensureAppConfig(ctx);
    const old = doc.upiQrId;
    await ctx.db.patch(doc._id, { upiQrId: storageId ?? undefined });
    if (old && old !== storageId) await ctx.storage.delete(old);
    await audit(ctx, me, { action: storageId ? "config.upi_qr" : "config.upi_qr_remove", targetType: "config", targetId: "upi" });
    return null;
  },
});

/** Sets (or, with null, removes) the QR image the app shows for crypto deposits. Needs an address set first. */
export const setCryptoQr = mutation({
  args: { storageId: v.union(v.id("_storage"), v.null()) },
  returns: v.null(),
  handler: async (ctx, { storageId }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const doc = await ensureAppConfig(ctx);
    if (storageId) {
      if (!doc.cryptoDeposit) throw invalid("Add the USDT address first, then upload its QR.");
      await checkQrUpload(ctx, storageId);
    }
    const old = doc.cryptoQrId;
    await ctx.db.patch(doc._id, { cryptoQrId: storageId ?? undefined });
    if (old && old !== storageId) await ctx.storage.delete(old);
    await audit(ctx, me, { action: storageId ? "config.crypto_qr" : "config.crypto_qr_remove", targetType: "config", targetId: "crypto_deposit" });
    return null;
  },
});

/** Sets the deposit rate: how many rupees buy $1 of balance. Applies to deposits started from now on. */
export const setDepositRate = mutation({
  args: { inrPerUsd: v.string(), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { inrPerUsd, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const r = inrPerUsd.trim();
    if (!RATE_RE.test(r) || Number(r) < 1 || Number(r) > 1000) throw invalid("Enter the rupees per $1, like 85 or 84.50.");
    const doc = await ensureAppConfig(ctx);
    const before = depositRate(doc);
    await ctx.db.patch(doc._id, { inrPerUsd: r });
    await audit(ctx, me, {
      action: "config.deposit_rate",
      targetType: "config",
      targetId: "deposit_rate",
      before: { inrPerUsd: before },
      after: { inrPerUsd: r },
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});

/** Sets the withdrawal rate: how many rupees each $1 withdrawn is worth. Applies to withdrawals from now on. */
export const setWithdrawRate = mutation({
  args: { inrPerUsd: v.string(), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { inrPerUsd, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const r = inrPerUsd.trim();
    if (!RATE_RE.test(r) || Number(r) < 1 || Number(r) > 1000) throw invalid("Enter the rupees per $1, like 83 or 82.50.");
    const doc = await ensureAppConfig(ctx);
    const before = withdrawRate(doc);
    await ctx.db.patch(doc._id, { withdrawInrPerUsd: r });
    await audit(ctx, me, {
      action: "config.withdraw_rate",
      targetType: "config",
      targetId: "withdraw_rate",
      before: { withdrawInrPerUsd: before },
      after: { withdrawInrPerUsd: r },
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});
