import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { maskPhone } from "./ids";
import { patchOwned } from "./owner";

// Refunds are manual (money goes back over UPI from the merchant app); these apply one to its
// payment, and raise alerts for things that need a person.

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


export async function refundActivity(ctx: MutationCtx, r: Doc<"refunds">) {
  const acc = await ctx.db.get(r.accountId);
  await ctx.db.insert("activity", {
    kind: "refund",
    accountId: r.accountId,
    text: `${maskPhone(acc?.phone)} refunded · ₹${(r.amount / 100).toLocaleString("en-IN")}`,
    refId: r.paymentId as Id<"payments">,
  });
}
