import { v } from "convex/values";
import { dec, money } from "@protrade/shared";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { addAccount, recordPaidPayment, recordRefund } from "../lib/aggregates";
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
