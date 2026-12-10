import { v } from "convex/values";
import { dec, money } from "@protrade/shared";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { addAccount, DEPOSIT_PLAN, paidPayments, recordPaidPayment, recordRefund } from "../lib/aggregates";
import { ownedSiblings, patchOwned } from "../lib/owner";
import { ensureAppConfig } from "../lib/appConfig";
import { searchTextOf } from "../lib/ids";
import { DEFAULT_PLANS } from "../lib/plans";

// One-time backfill for data created before the admin existed. Safe to run again: every step is
// idempotent. Run once per deployment after the first push:
//   npx convex run admin/migrations:run

export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ensureAppConfig(ctx);
    if (!(await ctx.db.query("plans").first())) for (const p of DEFAULT_PLANS) await ctx.db.insert("plans", p);
    await ctx.scheduler.runAfter(0, internal.admin.migrations.accounts, { cursor: null });
    await ctx.scheduler.runAfter(0, internal.admin.migrations.payments, { cursor: null });
    return null;
  },
});

export const accounts = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("accounts").paginate({ numItems: 50, cursor });
    for (const acc of page.page) {
      const patch: Record<string, unknown> = {};
      if (acc.createdAt === undefined) patch.createdAt = Math.floor(acc._creationTime);
      if (acc.search === undefined) patch.search = searchTextOf(acc);
      if (acc.tradeCount === undefined || acc.realizedPnl === undefined) {
        const trades = await ctx.db.query("trades").withIndex("by_account_closedAt", (q) => q.eq("accountId", acc._id)).take(4000);
        patch.tradeCount = trades.length;
        patch.realizedPnl = money(trades.reduce((s, t) => s.plus(t.profit), dec(0)));
      }
      if (acc.firstPaidAt === undefined) {
        const paid = (await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", acc._id)).take(200))
          .filter((p) => p.paidAt !== null)
          .sort((a, b) => a.paidAt! - b.paidAt!)[0];
        if (paid) patch.firstPaidAt = paid.paidAt!;
      }
      if (Object.keys(patch).length) await ctx.db.patch(acc._id, patch);
      await addAccount(ctx, acc._id);
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.admin.migrations.accounts, { cursor: page.continueCursor });
    return null;
  },
});

export const payments = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("payments").paginate({ numItems: 100, cursor });
    for (const p of page.page) {
      if (p.days === undefined) {
        const plan = DEFAULT_PLANS.find((x) => x.code === p.plan);
        if (plan) await ctx.db.patch(p._id, { days: plan.durationDays });
      }
      if (p.paidAt !== null) await recordPaidPayment(ctx, (await ctx.db.get(p._id))!);
      for (const r of await ctx.db.query("refunds").withIndex("by_payment", (q) => q.eq("paymentId", p._id)).take(20)) {
        if (r.status !== "failed" && r.razorpayRefundId) await recordRefund(ctx, r, r.processedAt ?? r.createdAt);
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.admin.migrations.payments, { cursor: page.continueCursor });
    return null;
  },
});

/**
 * Repair for deposits counted as Pro revenue before recordPaidPayment skipped them: takes each paid
 * deposit out of the revenue aggregate, and clears firstPaidAt ("paying user") from owners whose only
 * payments were deposits. Idempotent. Run once per deployment:
 *   npx convex run admin/migrations:excludeDeposits '{"cursor":null}'
 * then re-run the stats roll-up for the affected days (admin/stats:rollupDay).
 */
export const excludeDeposits = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("payments").paginate({ numItems: 100, cursor });
    for (const p of page.page) {
      if (p.plan !== DEPOSIT_PLAN || p.paidAt === null) continue;
      await paidPayments.deleteIfExists(ctx, { key: p.paidAt ?? p._creationTime, id: p._id });
      const acc = await ctx.db.get(p.accountId);
      if (!acc || acc.firstPaidAt === undefined) continue;
      let paidPro = false;
      for (const w of await ownedSiblings(ctx, acc)) {
        const rows = await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", w._id)).take(200);
        if (rows.some((r) => r.plan !== DEPOSIT_PLAN && r.paidAt !== null)) paidPro = true;
      }
      if (!paidPro) await patchOwned(ctx, acc, { firstPaidAt: undefined });
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.admin.migrations.excludeDeposits, { cursor: page.continueCursor });
    return null;
  },
});

const REMOVED_NOTE = "Demo starting balance removed from live wallet";

/**
 * Live trading wallets opened before the fix got the demo "Starting balance" ($10,000 practice
 * money) on sign-up. This takes it back with an ADMIN_ADJUSTMENT, never below $0 (money already
 * spent or withdrawn stays as it is). Dry run by default: lists what it would do and changes nothing.
 * Idempotent: a wallet already corrected is skipped. One page per call; pass `cursor` to continue.
 *   npx convex run admin/migrations:removeLiveStartingBalance '{}'                (report)
 *   npx convex run admin/migrations:removeLiveStartingBalance '{"dryRun":false}'  (apply)
 */
export const removeLiveStartingBalance = internalMutation({
  args: { dryRun: v.optional(v.boolean()), cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({
    rows: v.array(v.object({ number: v.string(), balance: v.string(), startingBalance: v.string(), remove: v.string() })),
    isDone: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, { dryRun = true, cursor = null }) => {
    const page = await ctx.db.query("accounts").paginate({ numItems: 100, cursor });
    const rows = [];
    for (const acc of page.page) {
      if (acc.kind !== "trading" || acc.demo) continue;
      const entries = await ctx.db.query("ledger").withIndex("by_account", (q) => q.eq("accountId", acc._id)).take(1000);
      const start = entries.find((e) => e.type === "DEPOSIT" && e.refId === null && e.note === "Starting balance");
      if (!start || entries.some((e) => e.note === REMOVED_NOTE)) continue;
      const balance = dec(acc.balance);
      const avail = balance.gt(0) ? balance : dec(0);
      const take = dec(start.amount).lt(avail) ? dec(start.amount) : avail;
      rows.push({ number: acc.number, balance: money(balance), startingBalance: money(start.amount), remove: money(take) });
      if (!dryRun && take.gt(0)) {
        const after = money(balance.minus(take));
        await ctx.db.patch(acc._id, { balance: after });
        await ctx.db.insert("ledger", { accountId: acc._id, type: "ADMIN_ADJUSTMENT", amount: money(take.neg()), balanceAfter: after, refId: null, note: REMOVED_NOTE });
      }
    }
    return { rows, isDone: page.isDone, cursor: page.continueCursor };
  },
});
