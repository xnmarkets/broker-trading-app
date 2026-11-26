import { paginationOptsValidator, type PaginationResult } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type QueryCtx } from "../_generated/server";
import { recordRefund } from "../lib/aggregates";
import { billingConfig, formatDay, razorpay, scrub, type RzpPayment, type RzpRefund } from "../lib/billing";
import { DAY_MS, maskPhone } from "../lib/ids";
import { rateLimiter } from "../lib/limits";
import { paymentStatus, refundStatus } from "../schema";
import { applyRefundToPayment, processEvent, raiseAlert, refundActivity, type WebhookEvent } from "../webhooks";
import { audit, forbidden, invalid, requireAdmin, requireAdminAction, requireReason } from "./lib";
import { pageV } from "./shape";

// Payments, refunds, reconciliation and the webhook log (admin section 6.4). Real money here is
// only XN Markets Pro: Razorpay orders, payments and refunds. Card / UPI / bank details are never
// stored; links go to the Razorpay dashboard instead.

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
    if (p.status === "failed") timeline.push({ at: p.createdAt ?? Math.floor(p._creationTime), title: "Checkout failed", detail: p.paymentId, tone: "bad" });
    if (p.paidAt) {
      timeline.push({ at: p.paidAt, title: "Captured and Pro activated", detail: `${p.paymentId ?? ""} · +${p.days ?? "?"} days`, tone: "good" });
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

// ---------------- refunds ----------------

type RefundStart =
  | { kind: "new" | "retry"; refundId: Id<"refunds">; razorpayPaymentId: string; amount: number }
  | { kind: "existing"; refundId: Id<"refunds">; status: Doc<"refunds">["status"] };

/**
 * Refund a Pro payment, full or partial. Idempotent: the client sends one key per dialog, the
 * refund row is written (with its audit row) before Razorpay is called, Razorpay receives the
 * same key, and the amount can never exceed what's left to refund.
 */
export const refund = action({
  args: {
    paymentId: v.id("payments"),
    amount: v.number(),
    reason: v.string(),
    proAction: v.union(v.literal("revoke"), v.literal("keep")),
    idempotencyKey: v.string(),
  },
  returns: v.object({ refundId: v.id("refunds"), status: refundStatus, message: v.string() }),
  handler: async (ctx, args): Promise<{ refundId: Id<"refunds">; status: Doc<"refunds">["status"]; message: string }> => {
    await requireAdminAction(ctx, "payments.refund");
    const cfg = billingConfig();
    if (!cfg.enabled) throw invalid("Razorpay keys aren't set on this deployment.");
    const target: Doc<"payments"> | null = await ctx.runQuery(internal.admin.payments.paymentDoc, { paymentId: args.paymentId });
    if (target?.provider === "upi") throw invalid("Direct UPI payments are refunded by hand: send the money back from the merchant app.");
    const start: RefundStart = await ctx.runMutation(internal.admin.payments.beginRefund, args);
    if (start.kind === "existing") return { refundId: start.refundId, status: start.status, message: "This refund was already submitted." };
    try {
      const r = await razorpay<RzpRefund>(
        cfg,
        "POST",
        `/payments/${encodeURIComponent(start.razorpayPaymentId)}/refund`,
        { amount: start.amount, speed: "normal", receipt: start.refundId, notes: { reason: args.reason.slice(0, 250), refundId: start.refundId } },
        { "X-Refund-Idempotency": args.idempotencyKey },
      );
      await ctx.runMutation(internal.admin.payments.refundAccepted, { refundId: start.refundId, razorpayRefundId: r.id, status: r.status });
      return { refundId: start.refundId, status: r.status === "failed" ? "failed" : r.status, message: `Razorpay accepted refund ${r.id}.` };
    } catch (e) {
      const message = (e as Error).message.slice(0, 300);
      await ctx.runMutation(internal.admin.payments.refundFailed, { refundId: start.refundId, error: message });
      return { refundId: start.refundId, status: "failed", message };
    }
  },
});

export const beginRefund = internalMutation({
  args: {
    paymentId: v.id("payments"),
    amount: v.number(),
    reason: v.string(),
    proAction: v.union(v.literal("revoke"), v.literal("keep")),
    idempotencyKey: v.string(),
  },
  returns: v.union(
    v.object({ kind: v.union(v.literal("new"), v.literal("retry")), refundId: v.id("refunds"), razorpayPaymentId: v.string(), amount: v.number() }),
    v.object({ kind: v.literal("existing"), refundId: v.id("refunds"), status: refundStatus }),
  ),
  handler: async (ctx, { paymentId, amount, reason, proAction, idempotencyKey }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const why = requireReason(reason);
    if (idempotencyKey.length < 8 || idempotencyKey.length > 64) throw invalid("Missing idempotency key.");
    const prior = await ctx.db.query("refunds").withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey)).unique();
    if (prior) return { kind: "existing" as const, refundId: prior._id, status: prior.status };
    if (!Number.isInteger(amount) || amount < 100) throw invalid("Refund at least ₹1 (amounts are in paise).");
    const p = await ctx.db.get(paymentId);
    if (!p || !p.paymentId || p.paidAt === null) throw invalid("Only captured payments can be refunded.");
    const others = await ctx.db.query("refunds").withIndex("by_payment", (q) => q.eq("paymentId", paymentId)).take(50);
    const committed = others.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0);
    if (committed + amount > p.amount) {
      throw invalid(`Only ₹${((p.amount - committed) / 100).toLocaleString("en-IN")} of this payment is left to refund.`);
    }
    await rateLimiter.limit(ctx, "refund", { key: me.admin._id, throws: true });
    const days = p.days ?? 0;
    const daysRevoked = proAction === "revoke" ? Math.max(0, days - (p.daysRevoked ?? 0)) : 0;
    const refundId = await ctx.db.insert("refunds", {
      paymentId,
      accountId: p.accountId,
      razorpayRefundId: null,
      amount,
      status: "pending",
      reason: why,
      proAction,
      daysRevoked,
      adminId: me.admin._id,
      createdAt: Date.now(),
      processedAt: null,
      idempotencyKey,
      error: null,
    });
    await audit(ctx, me, {
      action: "payment.refund",
      targetType: "payment",
      targetId: paymentId,
      before: { status: p.status, amountRefunded: p.amountRefunded ?? 0 },
      after: { refund: refundId, amountPaise: amount, proAction, daysRevoked },
      reason: why,
    });
    return { kind: "new" as const, refundId, razorpayPaymentId: p.paymentId, amount };
  },
});

export const refundAccepted = internalMutation({
  args: { refundId: v.id("refunds"), razorpayRefundId: v.string(), status: refundStatus },
  returns: v.null(),
  handler: async (ctx, { refundId, razorpayRefundId, status }) => {
    const r = await ctx.db.get(refundId);
    if (!r || r.razorpayRefundId !== null) return null;
    const now = Date.now();
    await ctx.db.patch(refundId, { razorpayRefundId, status, ...(status === "processed" ? { processedAt: now } : {}) });
    const row = (await ctx.db.get(refundId))!;
    if (status === "failed") return null;
    const { proAfter } = await applyRefundToPayment(ctx, row, 1);
    await recordRefund(ctx, row, now);
    await refundActivity(ctx, row);
    const payment = (await ctx.db.get(r.paymentId))!;
    await ctx.db.insert("notifications", {
      accountId: r.accountId,
      kind: "admin_message",
      title: "Refund on its way",
      body:
        `We've refunded ₹${(r.amount / 100).toLocaleString("en-IN")} for your Pro payment ${payment.paymentId ?? ""}. Banks usually take 5–7 working days.` +
        (r.proAction === "revoke" && proAfter !== undefined ? ` Pro now ends on ${formatDay(proAfter)}.` : ""),
      symbol: null,
      refId: razorpayRefundId,
      read: false,
      route: "/pro",
    });
    return null;
  },
});

export const refundFailed = internalMutation({
  args: { refundId: v.id("refunds"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { refundId, error }) => {
    const r = await ctx.db.get(refundId);
    if (!r || r.status !== "pending" || r.razorpayRefundId !== null) return null;
    await ctx.db.patch(refundId, { status: "failed", error });
    await raiseAlert(ctx, "refund_failed", `Refund of ₹${(r.amount / 100).toLocaleString("en-IN")} failed: ${error}`, "refund", refundId);
    return null;
  },
});

// ---------------- Razorpay record, re-sync ----------------

type RecordView = { ok: boolean; message: string | null; fields: Array<{ label: string; value: string }>; raw: string | null };

/** The live Razorpay record for a payment (card details are masked by Razorpay and stripped here). */
export const razorpayRecord = action({
  args: { paymentId: v.id("payments") },
  returns: v.object({
    ok: v.boolean(),
    message: v.union(v.string(), v.null()),
    fields: v.array(v.object({ label: v.string(), value: v.string() })),
    raw: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, { paymentId }): Promise<RecordView> => {
    await requireAdminAction(ctx, "payments.view");
    const cfg = billingConfig();
    if (!cfg.enabled) return { ok: false, message: "Razorpay keys aren't set on this deployment.", fields: [], raw: null };
    const row: Doc<"payments"> | null = await ctx.runQuery(internal.admin.payments.paymentDoc, { paymentId });
    if (!row) return { ok: false, message: "Payment not found.", fields: [], raw: null };
    try {
      if (!row.paymentId) {
        const order: Record<string, unknown> = await razorpay<Record<string, unknown>>(cfg, "GET", `/orders/${encodeURIComponent(row.orderId)}`);
        return {
          ok: true,
          message: "No payment yet; showing the order.",
          fields: [
            { label: "Order", value: String(order.id) },
            { label: "Status", value: String(order.status) },
            { label: "Amount", value: `₹${(Number(order.amount) / 100).toLocaleString("en-IN")}` },
            { label: "Attempts", value: String(order.attempts ?? "—") },
          ],
          raw: JSON.stringify(scrub(order), null, 2),
        };
      }
      const pay = await razorpay<RzpPayment & Record<string, unknown>>(cfg, "GET", `/payments/${encodeURIComponent(row.paymentId)}`);
      const inr = (n: unknown) => (typeof n === "number" ? `₹${(n / 100).toLocaleString("en-IN")}` : "—");
      return {
        ok: true,
        message: null,
        fields: [
          { label: "Payment", value: pay.id },
          { label: "Status", value: pay.status },
          { label: "Method", value: pay.method ?? "—" },
          { label: "Amount", value: inr(pay.amount) },
          { label: "Refunded", value: inr(pay.amount_refunded ?? 0) },
          { label: "Refund status", value: String(pay.refund_status ?? "—") },
          { label: "Fee", value: inr(pay.fee) },
          { label: "GST on fee", value: inr(pay.tax) },
          { label: "Captured", value: pay.captured ? "yes" : "no" },
          { label: "Created", value: pay.created_at ? new Date(pay.created_at * 1000).toISOString() : "—" },
          { label: "Error", value: pay.error_description ?? "—" },
        ],
        raw: JSON.stringify(scrub(pay), null, 2),
      };
    } catch (e) {
      return { ok: false, message: (e as Error).message, fields: [], raw: null };
    }
  },
});

export const paymentDoc = internalQuery({
  args: { paymentId: v.id("payments") },
  returns: v.any(),
  handler: async (ctx, { paymentId }) => await ctx.db.get(paymentId),
});

/** Asks Razorpay for the order's payments and applies what it says (activation, failure, fees). */
export const resync = action({
  args: { paymentId: v.id("payments") },
  returns: v.object({ message: v.string() }),
  handler: async (ctx, { paymentId }): Promise<{ message: string }> => {
    await requireAdminAction(ctx, "payments.refund");
    const cfg = billingConfig();
    if (!cfg.enabled) throw invalid("Razorpay keys aren't set on this deployment.");
    const row: Doc<"payments"> | null = await ctx.runQuery(internal.admin.payments.paymentDoc, { paymentId });
    if (!row) throw invalid("Payment not found.");
    if (row.provider === "upi") throw invalid("Direct UPI payments aren't at Razorpay. Review them under Payments → UPI review.");
    const list = await razorpay<{ items: RzpPayment[] }>(cfg, "GET", `/orders/${encodeURIComponent(row.orderId)}/payments`);
    const captured = list.items.find((p) => p.status === "captured" || p.status === "refunded");
    let message: string;
    if (captured) {
      const res = await ctx.runMutation(internal.billing.markPaid, {
        orderId: row.orderId,
        paymentId: captured.id,
        amount: captured.amount,
        currency: captured.currency,
        method: captured.method ?? null,
        ...(typeof captured.fee === "number" ? { fee: captured.fee } : {}),
        ...(typeof captured.tax === "number" ? { tax: captured.tax } : {}),
      });
      message = !res ? "Razorpay shows a capture that doesn't match this order (amount or currency)." : res.fresh ? "Captured at Razorpay: Pro activated now." : "In sync: captured and active.";
    } else if (list.items.some((p) => p.status === "failed") && row.status === "created") {
      const failed = list.items.find((p) => p.status === "failed")!;
      await ctx.runMutation(internal.billing.markFailed, { orderId: row.orderId, paymentId: failed.id, method: failed.method ?? null });
      message = "Razorpay shows the attempt failed; marked failed.";
    } else {
      message = list.items.length ? `No captured payment yet (${list.items.map((p) => p.status).join(", ")}).` : "No payment attempts at Razorpay yet.";
    }
    await ctx.runMutation(internal.admin.payments.logAction, { action: "payment.resync", paymentId, note: message });
    return { message };
  },
});

export const logAction = internalMutation({
  args: { action: v.string(), paymentId: v.id("payments"), note: v.string() },
  returns: v.null(),
  handler: async (ctx, { action, paymentId, note }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    await audit(ctx, me, { action, targetType: "payment", targetId: paymentId, after: { result: note } });
    return null;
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

// ---------------- webhook log ----------------

const webhookRowV = v.object({
  id: v.id("webhookEvents"),
  at: v.number(),
  event: v.string(),
  signatureValid: v.boolean(),
  orderId: v.union(v.string(), v.null()),
  paymentId: v.union(v.string(), v.null()),
  refundId: v.union(v.string(), v.null()),
  result: v.string(),
  replays: v.number(),
});

export const webhooks = query({
  args: { paginationOpts: paginationOptsValidator, invalidOnly: v.optional(v.boolean()) },
  returns: pageV(webhookRowV),
  handler: async (ctx, { paginationOpts, invalidOnly }) => {
    await requireAdmin(ctx, "payments.view");
    const res = invalidOnly
      ? await ctx.db.query("webhookEvents").withIndex("by_signature", (q) => q.eq("signatureValid", false)).order("desc").paginate(paginationOpts)
      : await ctx.db.query("webhookEvents").order("desc").paginate(paginationOpts);
    return {
      ...res,
      page: res.page.map((h) => ({
        id: h._id,
        at: Math.floor(h._creationTime),
        event: h.event,
        signatureValid: h.signatureValid,
        orderId: h.orderId,
        paymentId: h.paymentId,
        refundId: h.refundId,
        result: h.result,
        replays: h.replays ?? 0,
      })),
    };
  },
});

export const webhook = query({
  args: { id: v.id("webhookEvents") },
  returns: v.union(v.null(), v.object({ payload: v.string() })),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx, "payments.view");
    const h = await ctx.db.get(id);
    return h ? { payload: h.payload } : null;
  },
});

export const webhookDoc = internalQuery({
  args: { id: v.id("webhookEvents") },
  returns: v.any(),
  handler: async (ctx, { id }) => await ctx.db.get(id),
});

/** Processes a stored, signature-valid event again (processing is idempotent). */
export const replayWebhook = action({
  args: { id: v.id("webhookEvents") },
  returns: v.object({ result: v.string() }),
  handler: async (ctx, { id }): Promise<{ result: string }> => {
    await requireAdminAction(ctx, "payments.refund");
    const h: Doc<"webhookEvents"> | null = await ctx.runQuery(internal.admin.payments.webhookDoc, { id });
    if (!h) throw invalid("Event not found.");
    if (!h.signatureValid) throw forbidden("Only events with a valid signature can be replayed.");
    let result: string;
    try {
      result = await processEvent(ctx, JSON.parse(h.payload) as WebhookEvent);
    } catch (e) {
      result = `error: ${(e as Error).message}`.slice(0, 300);
    }
    await ctx.runMutation(internal.webhooks.setResult, { id, result: `replayed: ${result}`, replay: true });
    await ctx.runMutation(internal.admin.payments.logReplay, { id, result });
    return { result };
  },
});

export const logReplay = internalMutation({
  args: { id: v.id("webhookEvents"), result: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, result }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    await audit(ctx, me, { action: "webhook.replay", targetType: "webhook", targetId: id, after: { result } });
    return null;
  },
});

// ---------------- reconciliation ----------------

const mismatchV = v.object({
  kind: v.union(
    v.literal("paid_not_activated"),
    v.literal("activated_not_captured"),
    v.literal("amount_mismatch"),
    v.literal("refund_missing_here"),
    v.literal("refund_missing_razorpay"),
    v.literal("unknown_order"),
  ),
  message: v.string(),
  paymentId: v.union(v.id("payments"), v.null()),
  razorpayPaymentId: v.union(v.string(), v.null()),
  razorpayRefundId: v.union(v.string(), v.null()),
  orderId: v.union(v.string(), v.null()),
  fixable: v.boolean(),
});

export const ourRange = internalQuery({
  args: { from: v.number(), to: v.number() },
  returns: v.object({ payments: v.array(v.any()), refunds: v.array(v.any()) }),
  handler: async (ctx, { from, to }) => {
    // Payments are created before they're paid: look a day earlier for orders paid inside the range.
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from - DAY_MS).lte("_creationTime", to))
      .take(3000);
    const refunds = await ctx.db
      .query("refunds")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to + DAY_MS))
      .take(1000);
    return { payments, refunds };
  },
});

/** Compares Convex with Razorpay for a date range and lists every mismatch. */
export const reconcile = action({
  args: { from: v.number(), to: v.number() },
  returns: v.object({
    ok: v.boolean(),
    message: v.union(v.string(), v.null()),
    summary: v.object({
      ourPaid: v.number(),
      ourGross: v.number(),
      razorpayCaptured: v.number(),
      razorpayGross: v.number(),
      razorpayRefunds: v.number(),
      razorpayFees: v.number(),
      razorpayTax: v.number(),
    }),
    settlements: v.array(v.object({ id: v.string(), amount: v.number(), fees: v.number(), tax: v.number(), status: v.string(), utr: v.union(v.string(), v.null()), at: v.number() })),
    mismatches: v.array(mismatchV),
  }),
  handler: async (ctx, { from, to }) => {
    await requireAdminAction(ctx, "payments.view");
    const empty = { ourPaid: 0, ourGross: 0, razorpayCaptured: 0, razorpayGross: 0, razorpayRefunds: 0, razorpayFees: 0, razorpayTax: 0 };
    const cfg = billingConfig();
    if (!cfg.enabled) return { ok: false, message: "Razorpay keys aren't set on this deployment.", summary: empty, settlements: [], mismatches: [] };
    if (to <= from || to - from > 92 * DAY_MS) throw invalid("Pick a range of up to 92 days.");
    const ours: { payments: Doc<"payments">[]; refunds: Doc<"refunds">[] } = await ctx.runQuery(internal.admin.payments.ourRange, { from, to });
    const fromS = Math.floor(from / 1000);
    const toS = Math.floor(to / 1000);
    const list = async <T>(path: string): Promise<T[]> => {
      const out: T[] = [];
      for (let skip = 0; skip < 2000; skip += 100) {
        const page = await razorpay<{ items: T[] }>(cfg, "GET", `${path}?from=${fromS}&to=${toS}&count=100&skip=${skip}`);
        out.push(...page.items);
        if (page.items.length < 100) break;
      }
      return out;
    };
    let rzPayments: RzpPayment[];
    let rzRefunds: RzpRefund[];
    let rzSettlements: Array<{ id: string; amount: number; fees: number; tax: number; status: string; utr: string | null; created_at: number }>;
    try {
      [rzPayments, rzRefunds, rzSettlements] = await Promise.all([list<RzpPayment>("/payments"), list<RzpRefund>("/refunds"), list<never>("/settlements")]);
    } catch (e) {
      return { ok: false, message: (e as Error).message, summary: empty, settlements: [], mismatches: [] };
    }
    const byOrder = new Map(ours.payments.map((p) => [p.orderId, p]));
    const byPaymentId = new Map(ours.payments.filter((p) => p.paymentId).map((p) => [p.paymentId!, p]));
    const rzById = new Map(rzPayments.map((p) => [p.id, p]));
    const mismatches: Array<typeof mismatchV.type> = [];
    for (const rp of rzPayments) {
      if (rp.status !== "captured" && rp.status !== "refunded") continue;
      const mine = rp.order_id ? byOrder.get(rp.order_id) : undefined;
      if (!mine) {
        mismatches.push({ kind: "unknown_order", message: `Captured ${rp.id} (₹${rp.amount / 100}) belongs to an order Convex doesn't know.`, paymentId: null, razorpayPaymentId: rp.id, razorpayRefundId: null, orderId: rp.order_id, fixable: false });
        continue;
      }
      if (mine.amount !== rp.amount) {
        mismatches.push({ kind: "amount_mismatch", message: `Order ${mine.orderId}: Convex ₹${mine.amount / 100}, Razorpay ₹${rp.amount / 100}.`, paymentId: mine._id, razorpayPaymentId: rp.id, razorpayRefundId: null, orderId: mine.orderId, fixable: false });
      } else if (mine.status === "created" || mine.status === "failed") {
        mismatches.push({ kind: "paid_not_activated", message: `Captured at Razorpay but Pro was never activated (order ${mine.orderId}).`, paymentId: mine._id, razorpayPaymentId: rp.id, razorpayRefundId: null, orderId: mine.orderId, fixable: true });
      }
    }
    for (const mine of ours.payments) {
      if (!mine.paidAt || mine.paidAt < from || mine.paidAt > to || !mine.paymentId) continue;
      const rp = rzById.get(mine.paymentId);
      if (!rp || (rp.status !== "captured" && rp.status !== "refunded")) {
        mismatches.push({
          kind: "activated_not_captured",
          message: `Pro activated for ${mine.paymentId}, but Razorpay ${rp ? `says ${rp.status}` : "has no capture in this range"}.`,
          paymentId: mine._id,
          razorpayPaymentId: mine.paymentId,
          razorpayRefundId: null,
          orderId: mine.orderId,
          fixable: false,
        });
      }
    }
    const ourRefundIds = new Set(ours.refunds.map((r) => r.razorpayRefundId).filter(Boolean));
    for (const rr of rzRefunds) {
      if (ourRefundIds.has(rr.id)) continue;
      const mine = byPaymentId.get(rr.payment_id);
      mismatches.push({
        kind: "refund_missing_here",
        message: `Refund ${rr.id} (₹${rr.amount / 100}, ${rr.status}) isn't recorded in Convex.`,
        paymentId: mine?._id ?? null,
        razorpayPaymentId: rr.payment_id,
        razorpayRefundId: rr.id,
        orderId: mine?.orderId ?? null,
        fixable: !!mine && rr.status !== "failed",
      });
    }
    const rzRefundIds = new Set(rzRefunds.map((r) => r.id));
    for (const r of ours.refunds) {
      if (r.status === "failed") continue;
      if (r.razorpayRefundId === null || !rzRefundIds.has(r.razorpayRefundId)) {
        mismatches.push({
          kind: "refund_missing_razorpay",
          message: r.razorpayRefundId ? `Refund ${r.razorpayRefundId} isn't in Razorpay's list for this range.` : `Refund of ₹${r.amount / 100} never reached Razorpay (no refund id).`,
          paymentId: r.paymentId,
          razorpayPaymentId: null,
          razorpayRefundId: r.razorpayRefundId,
          orderId: null,
          fixable: false,
        });
      }
    }
    const paidHere = ours.payments.filter((p) => p.paidAt !== null && p.paidAt >= from && p.paidAt <= to);
    const captured = rzPayments.filter((p) => p.status === "captured" || p.status === "refunded");
    return {
      ok: true,
      message: null,
      summary: {
        ourPaid: paidHere.length,
        ourGross: paidHere.reduce((s, p) => s + p.amount, 0),
        razorpayCaptured: captured.length,
        razorpayGross: captured.reduce((s, p) => s + p.amount, 0),
        razorpayRefunds: rzRefunds.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0),
        razorpayFees: captured.reduce((s, p) => s + (p.fee ?? 0), 0),
        razorpayTax: captured.reduce((s, p) => s + (p.tax ?? 0), 0),
      },
      settlements: rzSettlements.map((s) => ({ id: s.id, amount: s.amount, fees: s.fees, tax: s.tax, status: s.status, utr: s.utr ?? null, at: s.created_at * 1000 })),
      mismatches,
    };
  },
});

/** The safe fixes: activate a captured payment, or record a refund made at Razorpay. */
export const reconcileFix = action({
  args: {
    kind: v.union(v.literal("paid_not_activated"), v.literal("refund_missing_here")),
    razorpayPaymentId: v.string(),
    razorpayRefundId: v.optional(v.string()),
  },
  returns: v.object({ message: v.string() }),
  handler: async (ctx, args): Promise<{ message: string }> => {
    await requireAdminAction(ctx, "payments.refund");
    const cfg = billingConfig();
    if (!cfg.enabled) throw invalid("Razorpay keys aren't set on this deployment.");
    let message: string;
    if (args.kind === "paid_not_activated") {
      const pay = await razorpay<RzpPayment>(cfg, "GET", `/payments/${encodeURIComponent(args.razorpayPaymentId)}`);
      if (!pay.order_id || (pay.status !== "captured" && pay.status !== "refunded")) throw invalid("Razorpay doesn't show this payment as captured.");
      const res = await ctx.runMutation(internal.billing.markPaid, {
        orderId: pay.order_id,
        paymentId: pay.id,
        amount: pay.amount,
        currency: pay.currency,
        method: pay.method ?? null,
        ...(typeof pay.fee === "number" ? { fee: pay.fee } : {}),
        ...(typeof pay.tax === "number" ? { tax: pay.tax } : {}),
      });
      message = res ? (res.fresh ? "Pro activated." : "Already active.") : "The amount doesn't match the order; not activated.";
    } else {
      if (!args.razorpayRefundId) throw invalid("Missing refund id.");
      const r = await razorpay<RzpRefund>(cfg, "GET", `/refunds/${encodeURIComponent(args.razorpayRefundId)}`);
      message = await ctx.runMutation(internal.webhooks.refundEvent, {
        refundId: r.id,
        paymentId: r.payment_id,
        amount: r.amount,
        status: r.status === "failed" ? "failed" : r.status === "processed" ? "processed" : "pending",
      });
    }
    await ctx.runMutation(internal.admin.payments.logReconcile, { kind: args.kind, ref: args.razorpayRefundId ?? args.razorpayPaymentId, result: message });
    return { message };
  },
});

export const logReconcile = internalMutation({
  args: { kind: v.string(), ref: v.string(), result: v.string() },
  returns: v.null(),
  handler: async (ctx, { kind, ref, result }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    await audit(ctx, me, { action: `reconcile.${kind}`, targetType: "razorpay", targetId: ref, after: { result } });
    return null;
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
  /** Other payments of this person that already used this UTR (should always be 0). */
  utrClash: v.number(),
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
          utrClash: same.filter((x) => x._id !== p._id).length,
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
      method: "upi",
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
    return { message: `Approved. Pro is active until ${formatDay(res.proUntil)}.` };
  },
});

/** The UTR isn't in the statement, or the amount is wrong: reject with a reason the user sees. */
export const upiReject = mutation({
  args: { paymentId: v.id("payments"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { paymentId, reason }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const why = requireReason(reason);
    const p = await ctx.db.get(paymentId);
    if (!p || p.provider !== "upi") throw invalid("Not a UPI payment.");
    if (p.status !== "created") throw invalid(`Already ${p.status}.`);
    await ctx.db.patch(p._id, { status: "failed", rejectReason: why });
    await ctx.db.insert("notifications", {
      accountId: p.accountId,
      kind: "admin_message",
      title: "UPI payment not confirmed",
      body: `We couldn't confirm your UPI payment ${p.orderId}${p.utr ? ` (UTR ${p.utr})` : ""}: ${why}. You can correct the UTR on the Pro screen or contact support.`,
      symbol: null,
      refId: p.orderId,
      read: false,
      route: "/pro",
    });
    await audit(ctx, me, { action: "payment.upi_reject", targetType: "payment", targetId: p._id, before: { status: p.status, utr: p.utr }, after: { status: "failed" }, reason: why });
    return null;
  },
});
