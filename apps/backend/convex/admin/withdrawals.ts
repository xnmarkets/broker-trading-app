import { dec, money } from "@protrade/shared";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { ensureAppConfig, getAppConfig, withdrawalAlertEmail } from "../lib/appConfig";
import { ledger } from "../lib/engine";
import { maskPhone } from "../lib/ids";
import { emailUser } from "../lib/email";
import { cryptoPayoutLabel, payoutLabel } from "../lib/upi";
import { cryptoPayoutV, payoutAccountV, withdrawalStatus } from "../schema";
import { audit, invalid, requireAdmin, requireUserReason } from "./lib";

// Withdrawals. The user's request takes the money out of their wallet straight away (so it can't be
// traded or withdrawn twice) and waits here as pending. An admin sends the rupees to the bank account
// on the request by hand, then approves it; or rejects it, and the amount goes back to the wallet.

const rowV = v.object({
  id: v.id("ledger"),
  createdAt: v.number(),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
  /** Positive USD taken from the wallet. */
  amount: v.string(),
  /** Rupees owed at the withdrawal rate when it was requested. */
  inr: v.union(v.string(), v.null()),
  payout: v.union(payoutAccountV, v.null()),
  /** Set instead of payout for a crypto withdrawal: send `amount` USDT (1 USDT per $1) to this address. */
  cryptoPayout: v.union(cryptoPayoutV, v.null()),
  status: withdrawalStatus,
  rejectReason: v.union(v.string(), v.null()),
  reviewedAt: v.union(v.number(), v.null()),
});

async function toRow(ctx: QueryCtx, r: Doc<"ledger">) {
  const acc = await ctx.db.get(r.accountId);
  return {
    id: r._id,
    createdAt: r.at ?? Math.floor(r._creationTime),
    accountId: r.accountId,
    accountNumber: acc?.number ?? "—",
    phone: maskPhone(acc?.phone),
    amount: money(dec(r.amount).abs()),
    inr: r.inr ?? null,
    payout: r.payout ?? null,
    cryptoPayout: r.cryptoPayout ?? null,
    status: r.withdrawal ?? ("paid" as const),
    rejectReason: r.rejectReason ?? null,
    reviewedAt: r.reviewedAt ?? null,
  };
}

export const queue = query({
  args: { view: v.union(v.literal("review"), v.literal("recent")) },
  returns: v.array(rowV),
  handler: async (ctx, { view }) => {
    await requireAdmin(ctx, "payments.view");
    if (view === "review") {
      const rows = await ctx.db.query("ledger").withIndex("by_withdrawal", (q) => q.eq("withdrawal", "pending")).order("asc").take(500);
      return await Promise.all(rows.map((r) => toRow(ctx, r)));
    }
    const [paid, rejected] = await Promise.all([
      ctx.db.query("ledger").withIndex("by_withdrawal", (q) => q.eq("withdrawal", "paid")).order("desc").take(100),
      ctx.db.query("ledger").withIndex("by_withdrawal", (q) => q.eq("withdrawal", "rejected")).order("desc").take(100),
    ]);
    const rows = [...paid, ...rejected].sort((a, b) => (b.reviewedAt ?? b._creationTime) - (a.reviewedAt ?? a._creationTime)).slice(0, 100);
    return await Promise.all(rows.map((r) => toRow(ctx, r)));
  },
});

async function pendingWithdrawal(ctx: QueryCtx, id: Doc<"ledger">["_id"]) {
  const r = await ctx.db.get(id);
  if (!r || r.type !== "WITHDRAWAL") throw invalid("Not a withdrawal.");
  if (r.withdrawal !== "pending") throw invalid(`Already ${r.withdrawal ?? "paid"}.`);
  return r;
}

/** The rupees have been sent to the bank account on the request: mark it paid. */
export const approve = mutation({
  args: { id: v.id("ledger"), note: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, note }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const r = await pendingWithdrawal(ctx, id);
    await ctx.db.patch(r._id, { withdrawal: "paid", reviewedAt: Date.now() });
    const amount = money(dec(r.amount).abs());
    const to = r.cryptoPayout ? ` to ${cryptoPayoutLabel(r.cryptoPayout)}` : r.payout ? ` to ${payoutLabel(r.payout)}` : "";
    await ctx.db.insert("notifications", {
      accountId: r.accountId,
      kind: "funds_withdrawn",
      title: "Withdrawal sent",
      body: `$${amount}${r.cryptoPayout ? ` (${amount} USDT)` : r.inr ? ` (₹${r.inr})` : ""} has been sent${to}.`,
      symbol: null,
      refId: r._id,
      read: false,
      route: "/history",
    });
    await emailUser(ctx, r.accountId, `withdrawal-paid/${r._id}`, `Withdrawal sent: $${amount}`, [
      `Your withdrawal of $${amount}${r.cryptoPayout ? ` (${amount} USDT)` : r.inr ? ` (₹${r.inr})` : ""} has been sent${to}.`,
      r.cryptoPayout ? `It should show up in your wallet shortly.` : `Bank transfers usually arrive within a few hours, depending on your bank.`,
    ]);
    await audit(ctx, me, {
      action: "withdrawal.approve",
      targetType: "ledger",
      targetId: r._id,
      before: { status: "pending" },
      after: { status: "paid", amount, inr: r.inr ?? null },
      ...(note?.trim() ? { reason: note.trim().slice(0, 500) } : {}),
    });
    return null;
  },
});

/** Not paying it out: the amount goes back to the wallet it came from, and the user sees why. */
export const reject = mutation({
  args: { id: v.id("ledger"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, reason }) => {
    const me = await requireAdmin(ctx, "payments.refund");
    const why = requireUserReason(reason);
    const r = await pendingWithdrawal(ctx, id);
    const acc = await ctx.db.get(r.accountId);
    if (!acc) throw invalid("The wallet no longer exists.");
    const amount = money(dec(r.amount).abs());
    await ctx.db.patch(r._id, { withdrawal: "rejected", rejectReason: why, reviewedAt: Date.now() });
    await ledger(ctx, acc._id, "ADMIN_ADJUSTMENT", amount, r._id, `Withdrawal rejected, amount returned: ${why}`);
    await ctx.db.insert("notifications", {
      accountId: r.accountId,
      kind: "admin_message",
      title: "Withdrawal rejected",
      body: `Your withdrawal of $${amount} was rejected: ${why}. The amount is back in wallet #${acc.number}.`,
      symbol: null,
      refId: r._id,
      read: false,
      route: "/history",
    });
    await emailUser(ctx, r.accountId, `withdrawal-rejected/${r._id}`, "Withdrawal rejected", [
      `Your withdrawal of $${amount} was rejected.`,
      `Reason: ${why}`,
      `The full amount is back in wallet #${acc.number}. Contact support from the app if you have questions.`,
    ]);
    await audit(ctx, me, {
      action: "withdrawal.reject",
      targetType: "ledger",
      targetId: r._id,
      before: { status: "pending" },
      after: { status: "rejected", amount },
      reason: why,
    });
    return null;
  },
});

/** The address emailed about each new withdrawal request. null = off. */
export const alertEmail = query({
  args: {},
  returns: v.object({ email: v.union(v.string(), v.null()) }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "payments.view");
    return { email: withdrawalAlertEmail(await getAppConfig(ctx)) };
  },
});

/** Changes who is emailed about new withdrawal requests. null turns the email off. */
export const setAlertEmail = mutation({
  args: { email: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { email }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const next = email === null ? null : email.trim();
    if (next !== null && (next.length > 254 || !/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(next))) throw invalid("Enter one email address, like name@example.com.");
    const doc = await ensureAppConfig(ctx);
    const before = withdrawalAlertEmail(doc);
    if (before === next) return null;
    await ctx.db.patch(doc._id, { withdrawalAlertEmail: next ?? "" });
    await audit(ctx, me, {
      action: "config.withdrawal_alert_email",
      targetType: "config",
      targetId: "withdrawal_alert_email",
      before: { withdrawalAlertEmail: before },
      after: { withdrawalAlertEmail: next },
    });
    return null;
  },
});
