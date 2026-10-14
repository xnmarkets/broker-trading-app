import { v } from "convex/values";
import { internal } from "../_generated/api";
import { env, mutation, query } from "../_generated/server";
import { isAdminToken } from "../lib/auth";
import { billingConfig } from "../lib/billing";
import { deploymentName, marketConfig } from "../lib/config";
import { adminFromIdentity, audit } from "./lib";
import { ROLE_PERMISSIONS } from "./permissions";

// What the admin site needs before it renders anything: who is signed in, their role and
// permissions, and a few deployment facts for the top bar.

const roleV = v.union(v.literal("owner"), v.literal("admin"), v.literal("support"), v.literal("finance"), v.literal("viewer"));

export const me = query({
  args: {},
  returns: v.union(
    v.object({ status: v.literal("signed_out") }),
    v.object({ status: v.literal("not_admin"), email: v.union(v.string(), v.null()) }),
    v.object({ status: v.literal("inactive"), email: v.string() }),
    v.object({
      status: v.literal("ok"),
      id: v.id("admins"),
      email: v.string(),
      name: v.string(),
      role: roleV,
      permissions: v.array(v.string()),
      deployment: v.string(),
      clerkUsersUrl: v.union(v.string(), v.null()),
      razorpayMode: v.union(v.literal("test"), v.literal("live"), v.literal("off")),
      feedProvider: v.string(),
    }),
  ),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { status: "signed_out" as const };
    if (!isAdminToken(identity)) return { status: "not_admin" as const, email: identity.email ?? null };
    let admin = await adminFromIdentity(ctx, identity);
    if (!admin && identity.email) {
      // Not linked yet: `touch` links the invite on first sign-in. Until then, show by email.
      const byEmail = await ctx.db
        .query("admins")
        .withIndex("by_email", (q) => q.eq("email", identity.email!.toLowerCase()))
        .unique();
      if (byEmail && byEmail.tokenIdentifier === undefined) admin = byEmail;
    }
    if (!admin) return { status: "not_admin" as const, email: identity.email ?? null };
    if (!admin.active) return { status: "inactive" as const, email: admin.email };
    const rzp = billingConfig();
    return {
      status: "ok" as const,
      id: admin._id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      permissions: [...ROLE_PERMISSIONS[admin.role]],
      deployment: deploymentName(),
      clerkUsersUrl: env.CLERK_APP_DASHBOARD_URL?.trim().replace(/\/+$/, "") || null,
      razorpayMode: !rzp.enabled ? ("off" as const) : rzp.testMode ? ("test" as const) : ("live" as const),
      feedProvider: marketConfig().provider,
    };
  },
});

/**
 * Called by the admin site on load and every few minutes: links an invited email to the signed-in
 * Clerk user on first sign-in (verified email only) and records last activity.
 */
export const touch = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isAdminToken(identity)) return null;
    const now = Date.now();
    let admin = await adminFromIdentity(ctx, identity);
    if (!admin && identity.email && identity.emailVerified !== false) {
      const invited = await ctx.db
        .query("admins")
        .withIndex("by_email", (q) => q.eq("email", identity.email!.toLowerCase()))
        .unique();
      if (invited && invited.tokenIdentifier === undefined) {
        await ctx.db.patch(invited._id, { tokenIdentifier: identity.tokenIdentifier, clerkUserId: identity.subject });
        await audit(
          ctx,
          { admin: invited, role: invited.role, sessionId: undefined },
          { action: "admin.first_sign_in", targetType: "admin", targetId: invited._id, after: { linked: true } },
        );
        admin = (await ctx.db.get(invited._id))!;
        await ctx.scheduler.runAfter(0, internal.admin.clerk.refreshTwoFactor, { adminId: admin._id });
      }
    }
    if (!admin || !admin.active) return null;
    if (admin.lastSeenAt === null || now - admin.lastSeenAt > 60_000) await ctx.db.patch(admin._id, { lastSeenAt: now });
    return null;
  },
});
