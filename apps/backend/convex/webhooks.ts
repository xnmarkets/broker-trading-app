import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type ActionCtx, type MutationCtx } from "./_generated/server";
import { patchAccount, recordRefund } from "./lib/aggregates";
import { patchOwned } from "./lib/owner";
import { scrub, type RzpPayment, type RzpRefund } from "./lib/billing";
import { maskPhone } from "./lib/ids";

// Razorpay webhooks. Every event, valid or not, is written to `webhookEvents` before anything
// else happens; then valid events are processed and the row records the outcome. Admins can
// replay a stored (valid) event from the webhook log.

export type WebhookEvent = {
  event?: string;
  payload?: {
    payment?: { entity?: RzpPayment };
    refund?: { entity?: RzpRefund };
  };
};

export function eventIds(event: WebhookEvent) {
  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  return {
    orderId: payment?.order_id ?? null,
    paymentId: payment?.id ?? refund?.payment_id ?? null,
    refundId: refund?.id ?? null,
  };
}

export const log = internalMutation({
  args: { event: v.string(), signatureValid: v.boolean(), payload: v.string(), result: v.string() },
  returns: v.id("webhookEvents"),
  handler: async (ctx, { event, signatureValid, payload, result }) => {
    let parsed: WebhookEvent = {};
    try {
      parsed = JSON.parse(payload) as WebhookEvent;
    } catch {
      // Stored as received; nothing to extract.
    }
    const stored = (() => {
      try {
        return JSON.stringify(scrub(JSON.parse(payload)));
      } catch {
        return payload.slice(0, 2000);
      }
    })();
    const id = await ctx.db.insert("webhookEvents", {
      event,
      signatureValid,
      ...eventIds(parsed),
      result,
      payload: stored.slice(0, 60_000),
    });
    if (!signatureValid) {
      await raiseAlert(ctx, "webhook_invalid_signature", `Webhook "${event}" arrived with an invalid signature.`, "webhook", id);
    }
    return id;
  },
});

export const setResult = internalMutation({
  args: { id: v.id("webhookEvents"), result: v.string(), replay: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { id, result, replay }) => {
    const row = await ctx.db.get(id);
    if (!row) return null;
    await ctx.db.patch(id, { result, ...(replay ? { replays: (row.replays ?? 0) + 1 } : {}) });
    return null;
  },
});

export async function raiseAlert(
  ctx: MutationCtx,
  kind: Doc<"alerts">["kind"],
  message: string,
  refType: string,
  refId: string,
) {
  const open = await ctx.db
    .query("alerts")
    .withIndex("by_ref", (q) => q.eq("refType", refType).eq("refId", refId))
    .take(20);
  if (open.some((a) => a.kind === kind && a.resolvedAt === null)) return;
  await ctx.db.insert("alerts", { kind, message, refType, refId, resolvedAt: null, resolvedBy: null });
}

/** Processes one verified event. Returns a short description of what happened. */
export async function processEvent(ctx: ActionCtx, event: WebhookEvent): Promise<string> {
  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  switch (event.event) {
    case "payment.captured":
    case "order.paid": {
      if (!payment?.order_id || payment.status !== "captured") return "ignored: payment not captured";
      const res = await ctx.runMutation(internal.billing.markPaid, {
        orderId: payment.order_id,
        paymentId: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        method: payment.method ?? null,
        ...(typeof payment.fee === "number" ? { fee: payment.fee } : {}),
        ...(typeof payment.tax === "number" ? { tax: payment.tax } : {}),
      });
      if (res) return res.fresh ? "activated Pro" : "already active";
      await ctx.runMutation(internal.webhooks.notActivated, { orderId: payment.order_id, paymentId: payment.id });
      return "not activated: order unknown or amount mismatch";
    }
    case "payment.failed": {
      if (!payment?.order_id) return "ignored: no order";
      const changed = await ctx.runMutation(internal.billing.markFailed, {
        orderId: payment.order_id,
        paymentId: payment.id,
        method: payment.method ?? null,
      });
      return changed ? "marked failed" : "ignored: order not pending";
    }
    case "refund.created":
    case "refund.processed":
    case "refund.failed": {
      if (!refund) return "ignored: no refund entity";
      return await ctx.runMutation(internal.webhooks.refundEvent, {
        refundId: refund.id,
        paymentId: refund.payment_id,
        amount: refund.amount,
        status: event.event === "refund.failed" ? "failed" : event.event === "refund.processed" ? "processed" : "pending",
      });
    }
    default:
      return "ignored";
  }
}

export const notActivated = internalMutation({
  args: { orderId: v.string(), paymentId: v.string() },
  returns: v.null(),
  handler: async (ctx, { orderId, paymentId }) => {
    const row = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique();
    await raiseAlert(
      ctx,
      "payment_not_activated",
      `Razorpay captured ${paymentId} for order ${orderId}, but Pro wasn't activated${row ? " (amount mismatch)" : " (unknown order)"}.`,
      "payment",
      row?._id ?? orderId,
    );
    return null;
  },
});

/** Applies a refund to its payment: amount refunded, status, optional Pro revoke. */
export async function applyRefundToPayment(
  ctx: MutationCtx,
  refund: Doc<"refunds">,
  sign: 1 | -1,
): Promise<{ proBefore: number | undefined; proAfter: number | undefined }> {
  const p = (await ctx.db.get(refund.paymentId))!;
  const refunded = Math.max(0, Math.min(p.amount, (p.amountRefunded ?? 0) + sign * refund.amount));
  const status = refunded === 0 ? "paid" : refunded >= p.amount ? "refunded" : "partially_refunded";
  const acc = (await ctx.db.get(p.accountId))!;
  let proAfter = acc.proUntil;
  let daysRevoked = p.daysRevoked ?? 0;
  if (sign === 1 && refund.proAction === "revoke" && refund.daysRevoked > 0 && acc.proUntil !== undefined) {
    const now = Date.now();
    proAfter = Math.max(now, acc.proUntil - refund.daysRevoked * 86_400_000);
    daysRevoked += refund.daysRevoked;
    // Pro is bought by the person, so it applies across every wallet they own.
    await patchOwned(ctx, acc, { proUntil: proAfter });
  }
  await ctx.db.patch(p._id, { amountRefunded: refunded, status, daysRevoked });
  return { proBefore: acc.proUntil, proAfter };
}

export const refundEvent = internalMutation({
  args: {
    refundId: v.string(),
    paymentId: v.string(),
    amount: v.number(),
    status: v.union(v.literal("pending"), v.literal("processed"), v.literal("failed")),
  },
  returns: v.string(),
  handler: async (ctx, { refundId, paymentId, amount, status }) => {
    const now = Date.now();
    let row = await ctx.db
      .query("refunds")
      .withIndex("by_rzp", (q) => q.eq("razorpayRefundId", refundId))
      .unique();
    if (!row) {
      // Refunded outside the admin site (e.g. the Razorpay dashboard): record it, keep Pro as is.
      const payment = await ctx.db
        .query("payments")
        .withIndex("by_payment", (q) => q.eq("paymentId", paymentId))
        .unique();
      if (!payment) return "ignored: unknown payment";
      if (status === "failed") return "ignored: failed refund we never recorded";
      const id = await ctx.db.insert("refunds", {
        paymentId: payment._id,
        accountId: payment.accountId,
        razorpayRefundId: refundId,
        amount,
        status,
        reason: "Refunded in the Razorpay dashboard",
        proAction: "keep",
        daysRevoked: 0,
        adminId: null,
        createdAt: now,
        processedAt: status === "processed" ? now : null,
        idempotencyKey: `rzp:${refundId}`,
        error: null,
      });
      row = (await ctx.db.get(id))!;
      await applyRefundToPayment(ctx, row, 1);
      await recordRefund(ctx, row, now);
      await refundActivity(ctx, row);
      return "recorded refund made outside the admin";
    }
    if (row.status === status) return `already ${status}`;
    if (status === "failed") {
      await ctx.db.patch(row._id, { status: "failed", error: "Razorpay reported the refund failed." });
      if (row.status !== "failed") await applyRefundToPayment(ctx, row, -1);
      await raiseAlert(ctx, "refund_failed", `Refund ${refundId} failed at Razorpay. Any Pro revoke still stands.`, "refund", row._id);
      return "refund failed";
    }
    await ctx.db.patch(row._id, { status, ...(status === "processed" ? { processedAt: now } : {}) });
    return `refund ${status}`;
  },
});

export async function refundActivity(ctx: MutationCtx, r: Doc<"refunds">) {
  const acc = await ctx.db.get(r.accountId);
  await ctx.db.insert("activity", {
    kind: "refund",
    accountId: r.accountId,
    text: `${maskPhone(acc?.phone)} refunded · ₹${(r.amount / 100).toLocaleString("en-IN")}`,
    refId: r.paymentId as Id<"payments">,
  });
}
