import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query } from "../_generated/server";
import { maskPhone } from "../lib/ids";
import { rateLimiter } from "../lib/limits";
import { exportKind } from "../schema";
import { audit, forbidden, invalid, requireAdmin } from "./lib";
import { can } from "./permissions";

// CSV exports (admin section 6.5). Exports run as an action that pages through the source,
// writes a CSV file to Convex storage, and returns a download link. Starting one is audited.
// Phone numbers are masked in every export.

type Kind = Doc<"exports">["kind"];
const MAX_ROWS = 100_000;
const PAGE = 1000;

export const start = mutation({
  args: { kind: exportKind, from: v.optional(v.number()), to: v.optional(v.number()) },
  returns: v.id("exports"),
  handler: async (ctx, { kind, from, to }) => {
    const me = await requireAdmin(ctx, "exports");
    if (kind === "audit" && !can(me.role, "audit.view")) throw forbidden("Only Owners and Admins can export the audit log.");
    if (["payments", "refunds", "revenue_daily", "revenue_monthly"].includes(kind) && !can(me.role, "payments.view")) throw forbidden();
    if (from !== undefined && to !== undefined && to <= from) throw invalid("Pick a valid date range.");
    await rateLimiter.limit(ctx, "export", { key: me.admin._id, throws: true });
    const params = { from: from ?? null, to: to ?? null };
    const id = await ctx.db.insert("exports", { kind, params, status: "running", rows: 0, fileId: null, error: null, adminId: me.admin._id });
    await audit(ctx, me, { action: "export.start", targetType: "export", targetId: id, after: { kind, ...params } });
    await ctx.scheduler.runAfter(0, internal.admin.exports.run, { exportId: id });
    return id;
  },
});

export const mine = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("exports"),
      kind: exportKind,
      status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
      rows: v.number(),
      url: v.union(v.string(), v.null()),
      error: v.union(v.string(), v.null()),
      createdAt: v.number(),
      from: v.union(v.number(), v.null()),
      to: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const me = await requireAdmin(ctx, "exports");
    const rows = await ctx.db.query("exports").withIndex("by_admin", (q) => q.eq("adminId", me.admin._id)).order("desc").take(30);
    return await Promise.all(
      rows.map(async (r) => ({
        id: r._id,
        kind: r.kind,
        status: r.status,
        rows: r.rows,
        url: r.fileId ? await ctx.storage.getUrl(r.fileId) : null,
        error: r.error,
        createdAt: Math.floor(r._creationTime),
        from: (r.params as { from: number | null }).from ?? null,
        to: (r.params as { to: number | null }).to ?? null,
      })),
    );
  },
});

const csvCell = (x: unknown): string => {
  if (x === null || x === undefined) return "";
  const s = typeof x === "object" ? JSON.stringify(x) : String(x);
  // Neutralise spreadsheet formulas and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : "");

export const page = internalQuery({
  args: { kind: exportKind, cursor: v.union(v.string(), v.null()), from: v.number(), to: v.number() },
  returns: v.object({ header: v.array(v.string()), rows: v.array(v.array(v.string())), isDone: v.boolean(), cursor: v.string() }),
  handler: async (ctx, { kind, cursor, from, to }) => {
    const opts = { numItems: PAGE, cursor };
    const acct = new Map<string, Doc<"accounts"> | null>();
    const account = async (id: Id<"accounts">) => {
      if (!acct.has(id)) acct.set(id, await ctx.db.get(id));
      return acct.get(id) ?? null;
    };
    const out = (header: string[], rows: unknown[][], r: { isDone: boolean; continueCursor: string }) => ({
      header,
      rows: rows.map((row) => row.map(csvCell)),
      isDone: r.isDone,
      cursor: r.continueCursor,
    });
    switch (kind as Kind) {
      case "users": {
        const r = await ctx.db.query("accounts").withIndex("by_createdAt", (q) => q.gte("createdAt", from).lte("createdAt", to)).paginate(opts);
        return out(
          // One row per wallet: a user has a fiat wallet plus the trading wallets they opened, so
          // "wallet" says which is which and rows for the same person share a phone number.
          ["account", "wallet", "phone", "signed_up", "last_seen", "status", "pro_until", "virtual_balance_usd", "trades", "virtual_pnl_usd", "tags", "app_version"],
          r.page.map((a) => [a.number, a.kind ?? "trading", maskPhone(a.phone), iso(a.createdAt ?? a._creationTime), iso(a.lastSeenAt), a.status, iso(a.proUntil), a.balance, a.tradeCount ?? 0, a.realizedPnl ?? "0.00", (a.tags ?? []).join(" "), a.appVersion ?? ""]),
          r,
        );
      }
      case "trades": {
        const r = await ctx.db.query("trades").withIndex("by_closedAt", (q) => q.gte("closedAt", from).lte("closedAt", to)).paginate(opts);
        const rows = [];
        for (const t of r.page) {
          rows.push([(await account(t.accountId))?.number ?? "", t.positionTicket, t.symbol, t.side, t.lots, t.openPrice, t.closePrice, t.sl ?? "", t.tp ?? "", t.commission, t.swap, t.profit, iso(t.openedAt), iso(t.closedAt), t.reason]);
        }
        return out(["account", "ticket", "symbol", "side", "lots", "open_price", "close_price", "sl", "tp", "commission_usd_virtual", "swap", "profit_usd_virtual", "opened_at", "closed_at", "reason"], rows, r);
      }
      case "ledger": {
        const r = await ctx.db.query("ledger").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to)).paginate(opts);
        const rows = [];
        for (const l of r.page) rows.push([(await account(l.accountId))?.number ?? "", iso(l.at ?? l._creationTime), l.type, l.amount, l.balanceAfter, l.refId ?? "", l.note ?? ""]);
        return out(["account", "at", "type", "amount_usd_virtual", "balance_after_usd_virtual", "ref", "note"], rows, r);
      }
      case "payments": {
        const r = await ctx.db.query("payments").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to)).paginate(opts);
        const rows = [];
        for (const p of r.page) {
          const coupon = p.couponId ? (await ctx.db.get(p.couponId))?.code ?? "" : "";
          rows.push([iso(p.createdAt ?? p._creationTime), (await account(p.accountId))?.number ?? "", p.plan, (p.amount / 100).toFixed(2), coupon, p.method ?? "", p.status, p.orderId, p.paymentId ?? "", iso(p.paidAt), ((p.amountRefunded ?? 0) / 100).toFixed(2), ((p.fee ?? 0) / 100).toFixed(2), ((p.tax ?? 0) / 100).toFixed(2)]);
        }
        return out(["created_at", "account", "plan", "amount_inr", "coupon", "method", "status", "order_id", "payment_id", "paid_at", "refunded_inr", "gateway_fee_inr", "gst_on_fee_inr"], rows, r);
      }
      case "refunds": {
        const r = await ctx.db.query("refunds").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to)).paginate(opts);
        const rows = [];
        for (const f of r.page) {
          const p = await ctx.db.get(f.paymentId);
          rows.push([iso(f.createdAt), (await account(f.accountId))?.number ?? "", p?.paymentId ?? "", f.razorpayRefundId ?? f.reference ?? "", (f.amount / 100).toFixed(2), f.status, f.proAction, f.daysRevoked, f.reason]);
        }
        return out(["created_at", "account", "payment_id", "refund_id", "amount_inr", "status", "pro_action", "days_revoked", "reason"], rows, r);
      }
      case "revenue_daily":
      case "revenue_monthly": {
        const d = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
        const r = await ctx.db.query("dailyStats").withIndex("by_day", (q) => q.gte("day", d(from)).lte("day", d(to))).paginate(opts);
        const rows = r.page.map((s) => [s.day, s.proPurchases, (s.revenue / 100).toFixed(2), (s.refunds / 100).toFixed(2), ((s.revenue - s.refunds) / 100).toFixed(2), (s.fees / 100).toFixed(2), (s.tax / 100).toFixed(2), JSON.stringify(s.revenueByPlan), JSON.stringify(s.revenueByMethod), JSON.stringify(s.revenueByCoupon)]);
        return out(["day", "purchases", "gross_inr", "refunds_inr", "net_inr", "gateway_fees_inr", "gst_on_fees_inr", "by_plan_paise", "by_method_paise", "by_coupon_paise"], rows, r);
      }
      case "audit": {
        const r = await ctx.db.query("adminAudit").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to)).paginate(opts);
        return out(
          ["at", "admin", "role", "action", "target_type", "target_id", "reason", "before", "after", "session"],
          r.page.map((a) => [iso(a._creationTime), a.adminEmail, a.adminRole, a.action, a.targetType, a.targetId, a.reason ?? "", a.before ?? "", a.after ?? "", a.sessionId ?? ""]),
          r,
        );
      }
    }
    throw invalid("Unknown export.");
  },
});

export const run = internalAction({
  args: { exportId: v.id("exports") },
  returns: v.null(),
  handler: async (ctx, { exportId }) => {
    const job: Doc<"exports"> | null = await ctx.runQuery(internal.admin.exports.job, { exportId });
    if (!job) return null;
    const { from, to } = job.params as { from: number | null; to: number | null };
    try {
      const lines: string[] = [];
      let cursor: string | null = null;
      let rows = 0;
      let header: string[] = [];
      do {
        const p: { header: string[]; rows: string[][]; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.exports.page, {
          kind: job.kind,
          cursor,
          from: from ?? 0,
          to: to ?? Number.MAX_SAFE_INTEGER,
        });
        header = p.header;
        for (const r of p.rows) lines.push(r.join(","));
        rows += p.rows.length;
        cursor = p.isDone || rows >= MAX_ROWS ? null : p.cursor;
      } while (cursor);
      if (job.kind === "revenue_monthly") {
        // Fold the daily rows into months.
        const months = new Map<string, number[]>();
        for (const l of lines) {
          const cells = l.split(",");
          const m = cells[0]!.slice(0, 7);
          const acc = months.get(m) ?? [0, 0, 0, 0, 0, 0];
          for (let i = 0; i < 6; i++) acc[i]! += Number(cells[i + 1]) || 0;
          months.set(m, acc);
        }
        header = ["month", "purchases", "gross_inr", "refunds_inr", "net_inr", "gateway_fees_inr", "gst_on_fees_inr"];
        lines.length = 0;
        for (const [m, a] of [...months.entries()].sort()) lines.push([m, a[0], ...a.slice(1).map((x) => x.toFixed(2))].join(","));
        rows = lines.length;
      }
      const csv = `﻿${header.join(",")}\n${lines.join("\n")}\n`;
      const fileId = await ctx.storage.store(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      await ctx.runMutation(internal.admin.exports.finish, { exportId, fileId, rows, error: null });
    } catch (e) {
      await ctx.runMutation(internal.admin.exports.finish, { exportId, fileId: null, rows: 0, error: (e as Error).message.slice(0, 300) });
    }
    return null;
  },
});

export const job = internalQuery({
  args: { exportId: v.id("exports") },
  returns: v.any(),
  handler: async (ctx, { exportId }) => await ctx.db.get(exportId),
});

export const finish = internalMutation({
  args: { exportId: v.id("exports"), fileId: v.union(v.id("_storage"), v.null()), rows: v.number(), error: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { exportId, fileId, rows, error }) => {
    await ctx.db.patch(exportId, { status: error ? "failed" : "done", fileId, rows, error });
    return null;
  },
});

/** Records a CSV the admin site built from rows already on screen (exports are always audited). */
export const logClientExport = mutation({
  args: { table: v.string(), rows: v.number(), filters: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { table, rows, filters }) => {
    const me = await requireAdmin(ctx, "exports");
    if (table === "audit" && !can(me.role, "audit.view")) throw forbidden("Only Owners and Admins can export the audit log.");
    await rateLimiter.limit(ctx, "export", { key: me.admin._id, throws: true });
    await audit(ctx, me, { action: "export.table", targetType: "export", targetId: table, after: { rows, ...(filters ? { filters: filters.slice(0, 500) } : {}) } });
    return null;
  },
});
