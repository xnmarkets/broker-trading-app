import { DirectAggregate, TableAggregate } from "@convex-dev/aggregate";
import { components } from "../_generated/api";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// Live totals for the admin dashboard, kept in the same transaction as each change so the dashboard
// never scans a table. The account aggregates key only on fields that rarely change (status, Pro
// expiry, first payment), so the engine's balance updates never touch them: call `patchAccount`
// wherever one of those fields changes, and `addAccount` when an account is created.

export const usersByCreated = new TableAggregate<{ Key: number; DataModel: DataModel; TableName: "accounts" }>(
  components.usersByCreated,
  { sortKey: (doc) => doc.createdAt ?? doc._creationTime },
);

export const usersByStatus = new TableAggregate<{ Key: string; DataModel: DataModel; TableName: "accounts" }>(
  components.usersByStatus,
  { sortKey: (doc) => doc.status },
);

/** Key 0 = never had Pro. */
export const usersByProUntil = new TableAggregate<{ Key: number; DataModel: DataModel; TableName: "accounts" }>(
  components.usersByProUntil,
  { sortKey: (doc) => doc.proUntil ?? 0 },
);

/** Key 0 = never paid. */
export const usersByFirstPaid = new TableAggregate<{ Key: number; DataModel: DataModel; TableName: "accounts" }>(
  components.usersByFirstPaid,
  { sortKey: (doc) => doc.firstPaidAt ?? 0 },
);

/** Paid Pro payments keyed by paid time; sum = gross amount in paise. */
export const paidPayments = new DirectAggregate<{ Key: number; Id: string }>(components.paidPayments);

/** Refunds Razorpay accepted, keyed by time; sum = amount in paise. */
export const processedRefunds = new DirectAggregate<{ Key: number; Id: string }>(components.processedRefunds);

const ACCOUNT_AGGS = [usersByCreated, usersByStatus, usersByProUntil, usersByFirstPaid];

export async function addAccount(ctx: MutationCtx, id: Id<"accounts">) {
  const doc = (await ctx.db.get(id))!;
  for (const agg of ACCOUNT_AGGS) await agg.insertIfDoesNotExist(ctx, doc);
}

/** Patches an account and keeps the aggregates in step. Use for status, proUntil and firstPaidAt. */
export async function patchAccount(
  ctx: MutationCtx,
  id: Id<"accounts">,
  patch: Partial<Omit<Doc<"accounts">, "_id" | "_creationTime">>,
): Promise<{ before: Doc<"accounts">; after: Doc<"accounts"> }> {
  const before = (await ctx.db.get(id))!;
  await ctx.db.patch(id, patch);
  const after = (await ctx.db.get(id))!;
  for (const agg of ACCOUNT_AGGS) await agg.replaceOrInsert(ctx, before, after);
  return { before, after };
}

export async function recordPaidPayment(ctx: MutationCtx, p: Doc<"payments">) {
  await paidPayments.insertIfDoesNotExist(ctx, { key: p.paidAt ?? p._creationTime, id: p._id, sumValue: p.amount });
}

export async function recordRefund(ctx: MutationCtx, r: Doc<"refunds">, at: number) {
  await processedRefunds.insertIfDoesNotExist(ctx, { key: at, id: r._id, sumValue: r.amount });
}
