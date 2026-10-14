import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { query } from "../_generated/server";
import { requireAdmin } from "./lib";
import { can } from "./permissions";
import { pageV } from "./shape";

// The audit log (admin section 6.11). Rows are append-only. Owners and Admins see everyone's
// actions; Support and Finance see only their own.

export const auditRowV = v.object({
  id: v.id("adminAudit"),
  at: v.number(),
  adminId: v.union(v.id("admins"), v.null()),
  adminEmail: v.string(),
  adminRole: v.string(),
  action: v.string(),
  targetType: v.string(),
  targetId: v.string(),
  before: v.optional(v.any()),
  after: v.optional(v.any()),
  reason: v.union(v.string(), v.null()),
  sessionId: v.union(v.string(), v.null()),
});

export const auditRow = (r: Doc<"adminAudit">) => ({
  id: r._id,
  at: Math.floor(r._creationTime),
  adminId: r.adminId,
  adminEmail: r.adminEmail,
  adminRole: r.adminRole,
  action: r.action,
  targetType: r.targetType,
  targetId: r.targetId,
  ...(r.before !== undefined ? { before: r.before } : {}),
  ...(r.after !== undefined ? { after: r.after } : {}),
  reason: r.reason ?? null,
  sessionId: r.sessionId ?? null,
});

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    adminId: v.optional(v.id("admins")),
    action: v.optional(v.string()),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
  },
  returns: pageV(auditRowV),
  handler: async (ctx, args) => {
    const me = await requireAdmin(ctx, "audit.viewOwn");
    // Support and Finance only ever see their own rows, whatever the filter says.
    const adminId = can(me.role, "audit.view") ? args.adminId : me.admin._id;
    const lo = args.from ?? 0;
    const hi = args.to ?? Number.MAX_SAFE_INTEGER;
    const base = ctx.db.query("adminAudit");
    const q = adminId
      ? base.withIndex("by_admin", (x) => x.eq("adminId", adminId).gte("_creationTime", lo).lte("_creationTime", hi))
      : args.targetType && args.targetId
        ? base.withIndex("by_target", (x) => x.eq("targetType", args.targetType!).eq("targetId", args.targetId!).gte("_creationTime", lo).lte("_creationTime", hi))
        : args.action
          ? base.withIndex("by_action", (x) => x.eq("action", args.action!).gte("_creationTime", lo).lte("_creationTime", hi))
          : base.withIndex("by_creation_time", (x) => x.gte("_creationTime", lo).lte("_creationTime", hi));
    const res = await q.order("desc").paginate(args.paginationOpts);
    const page = res.page.filter(
      (r) =>
        (!args.action || r.action === args.action) &&
        (!args.targetType || r.targetType === args.targetType) &&
        (!args.targetId || r.targetId === args.targetId),
    );
    return { ...res, page: page.map(auditRow) };
  },
});

/** Audit rows about one user account (user detail → Audit tab). */
export const forAccount = query({
  args: { accountId: v.id("accounts"), paginationOpts: paginationOptsValidator },
  returns: pageV(auditRowV),
  handler: async (ctx, { accountId, paginationOpts }) => {
    const me = await requireAdmin(ctx, "audit.viewOwn");
    const all = can(me.role, "audit.view");
    const res = await ctx.db
      .query("adminAudit")
      .withIndex("by_target", (q) => q.eq("targetType", "account").eq("targetId", accountId))
      .order("desc")
      .paginate(paginationOpts);
    return { ...res, page: res.page.filter((r) => all || r.adminId === me.admin._id).map(auditRow) };
  },
});

/** Distinct action names seen recently, for the filter menu. */
export const actions = query({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    await requireAdmin(ctx, "audit.viewOwn");
    const rows = await ctx.db.query("adminAudit").order("desc").take(1000);
    return [...new Set(rows.map((r) => r.action))].sort();
  },
});
