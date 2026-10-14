import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, env, internalMutation, mutation, query, type MutationCtx } from "../_generated/server";
import { rateLimiter } from "../lib/limits";
import { role } from "../schema";
import { clerk, clerkConfigured } from "./clerk";
import { audit, forbidden, invalid, requireAdmin, requireAdminAction } from "./lib";

// Admins & roles (admin section 6.11). Owner only. Admins join by Clerk invitation; the row is
// linked to their Clerk user on first sign-in (admin/me.ts → touch).

export const list = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("admins"),
      email: v.string(),
      name: v.string(),
      role,
      active: v.boolean(),
      joined: v.boolean(),
      twoFactor: v.union(v.boolean(), v.null()),
      lastSeenAt: v.union(v.number(), v.null()),
      createdAt: v.number(),
      invitedBy: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "admins.manage");
    const rows = await ctx.db.query("admins").take(500);
    const byId = new Map(rows.map((a) => [a._id, a]));
    return rows
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((a) => ({
        id: a._id,
        email: a.email,
        name: a.name,
        role: a.role,
        active: a.active,
        joined: a.tokenIdentifier !== undefined,
        twoFactor: a.twoFactor ?? null,
        lastSeenAt: a.lastSeenAt,
        createdAt: a.createdAt,
        invitedBy: a.invitedBy ? byId.get(a.invitedBy)?.email ?? null : null,
      }));
  },
});

/** Everyone who can be shown as an actor (audit filters). */
export const directory = query({
  args: {},
  returns: v.array(v.object({ id: v.id("admins"), email: v.string(), name: v.string() })),
  handler: async (ctx) => {
    await requireAdmin(ctx, "audit.viewOwn");
    return (await ctx.db.query("admins").take(500)).map((a) => ({ id: a._id, email: a.email, name: a.name }));
  },
});

/** Creates the admin row and sends a Clerk invitation from the XN Markets Admin app. */
export const invite = action({
  args: { email: v.string(), name: v.string(), role },
  returns: v.object({ id: v.id("admins"), invitationSent: v.boolean(), message: v.string() }),
  handler: async (ctx, args): Promise<{ id: Id<"admins">; invitationSent: boolean; message: string }> => {
    await requireAdminAction(ctx, "admins.manage");
    const id: Id<"admins"> = await ctx.runMutation(internal.admin.admins.createInvite, args);
    if (!clerkConfigured("admin")) {
      return { id, invitationSent: false, message: "Admin added. CLERK_ADMIN_SECRET_KEY isn't set, so invite them from the Clerk dashboard." };
    }
    const site = env.ADMIN_SITE_URL?.trim().replace(/\/+$/, "");
    try {
      await clerk("admin", "POST", "/invitations", {
        email_address: args.email.trim().toLowerCase(),
        notify: true,
        ignore_existing: true,
        ...(site ? { redirect_url: `${site}/sign-up` } : {}),
        public_metadata: { role: args.role },
      });
      return { id, invitationSent: true, message: "Invitation sent." };
    } catch (e) {
      return { id, invitationSent: false, message: `Admin added, but the Clerk invitation failed: ${(e as Error).message}` };
    }
  },
});

export const createInvite = internalMutation({
  args: { email: v.string(), name: v.string(), role },
  returns: v.id("admins"),
  handler: async (ctx, { email, name, role: r }) => {
    const me = await requireAdmin(ctx, "admins.manage");
    await rateLimiter.limit(ctx, "invite", { key: me.admin._id, throws: true });
    const clean = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw invalid("That doesn't look like an email address.");
    if (name.trim().length < 2 || name.length > 60) throw invalid("Name: 2–60 characters.");
    if (await ctx.db.query("admins").withIndex("by_email", (q) => q.eq("email", clean)).unique()) throw invalid("That email is already an admin.");
    const id = await ctx.db.insert("admins", {
      email: clean,
      name: name.trim(),
      role: r,
      active: true,
      invitedBy: me.admin._id,
      createdAt: Date.now(),
      lastSeenAt: null,
    });
    await audit(ctx, me, { action: "admin.invite", targetType: "admin", targetId: id, after: { email: clean, role: r } });
    return id;
  },
});

async function activeOwners(ctx: MutationCtx) {
  return (await ctx.db.query("admins").withIndex("by_role", (q) => q.eq("role", "owner")).take(100)).filter((a) => a.active);
}

export const changeRole = mutation({
  args: { adminId: v.id("admins"), role, reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { adminId, role: next, reason }) => {
    const me = await requireAdmin(ctx, "admins.manage");
    const a = await ctx.db.get(adminId);
    if (!a) throw invalid("Admin not found.");
    if (a.role === next) return null;
    if (a.role === "owner" && a.active && (await activeOwners(ctx)).length <= 1) throw forbidden("There must always be at least one active Owner.");
    await ctx.db.patch(adminId, { role: next });
    await audit(ctx, me, { action: "admin.change_role", targetType: "admin", targetId: adminId, before: { role: a.role }, after: { role: next }, ...(reason ? { reason } : {}) });
    return null;
  },
});

export const setActive = mutation({
  args: { adminId: v.id("admins"), active: v.boolean(), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { adminId, active, reason }) => {
    const me = await requireAdmin(ctx, "admins.manage");
    const a = await ctx.db.get(adminId);
    if (!a) throw invalid("Admin not found.");
    if (a.active === active) return null;
    if (!active && a._id === me.admin._id) throw forbidden("You can't deactivate yourself.");
    if (!active && a.role === "owner" && (await activeOwners(ctx)).length <= 1) throw forbidden("There must always be at least one active Owner.");
    await ctx.db.patch(adminId, { active });
    await audit(ctx, me, { action: active ? "admin.reactivate" : "admin.deactivate", targetType: "admin", targetId: adminId, before: { active: a.active }, after: { active }, ...(reason ? { reason } : {}) });
    return null;
  },
});

export const refreshTwoFactor = mutation({
  args: { adminId: v.id("admins") },
  returns: v.null(),
  handler: async (ctx, { adminId }) => {
    await requireAdmin(ctx, "admins.manage");
    await ctx.scheduler.runAfter(0, internal.admin.clerk.refreshTwoFactor, { adminId });
    return null;
  },
});
