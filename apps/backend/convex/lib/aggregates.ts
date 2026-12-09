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

/** Processed refunds, keyed by time; sum = amount in paise. */
export const processedRefunds = new DirectAggregate<{ Key: number; Id: string }>(components.processedRefunds);

const ACCOUNT_AGGS = [usersByCreated, usersByStatus, usersByProUntil, usersByFirstPaid];

/**
 * True for the one account row that stands for a person.
 *
 * A user owns several wallets: the trading wallet opened at sign-up, a fiat cash hub, and any
 * trading wallet they open later. Only the sign-up wallet represents the person, so the user
 * aggregates count it alone — otherwise "total users" counts wallets and a single sign-up shows
 * up as two or more people. Per-person flags (status, Pro, first payment) are mirrored onto every
 * wallet by `patchOwned`, so reading them off this row is correct.
 *
 * `admin/stats.signupsPage` applies the same rule to the daily roll-up; keep the two in step.
 */
export const isPersonAccount = (doc: Pick<Doc<"accounts">, "kind" | "opened">) =>
  doc.kind !== "fiat" && doc.opened !== true;

/**
 * Registers a newly created account with the user aggregates, and removes a row that no longer
 * counts as a person. Safe to re-run, so the backfill in `admin/migrations` doubles as the repair
 * pass that evicts wallet rows indexed before this rule existed.
 */
export async function addAccount(ctx: MutationCtx, id: Id<"accounts">) {
  const doc = (await ctx.db.get(id))!;
  for (const agg of ACCOUNT_AGGS) {
    if (isPersonAccount(doc)) await agg.insertIfDoesNotExist(ctx, doc);
    else await agg.deleteIfExists(ctx, doc);
  }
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
  const was = isPersonAccount(before);
  const is = isPersonAccount(after);
  for (const agg of ACCOUNT_AGGS) {
    if (was && is) await agg.replaceOrInsert(ctx, before, after);
    else if (is) await agg.insertIfDoesNotExist(ctx, after);
    else if (was) await agg.deleteIfExists(ctx, before);
  }
  return { before, after };
}

/** Plan code of wallet deposits (billing.FUNDS_PLAN). Deposits are the user's own money, not revenue. */
export const DEPOSIT_PLAN = "funds";

/** Counts a paid Pro payment towards revenue. Deposits are skipped: they are funds held, not sales. */
export async function recordPaidPayment(ctx: MutationCtx, p: Doc<"payments">) {
  if (p.plan === DEPOSIT_PLAN) return;
  await paidPayments.insertIfDoesNotExist(ctx, { key: p.paidAt ?? p._creationTime, id: p._id, sumValue: p.amount });
}

export async function recordRefund(ctx: MutationCtx, r: Doc<"refunds">, at: number) {
  await processedRefunds.insertIfDoesNotExist(ctx, { key: at, id: r._id, sumValue: r.amount });
}
