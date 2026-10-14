import { v } from "convex/values";
import { internal } from "../_generated/api";
import { action, env, internalAction, internalMutation, internalQuery } from "../_generated/server";
import { clerkIdOf } from "../lib/ids";
import { requireAdminAction } from "./lib";

// Clerk Backend API calls. Two Clerk apps, two secrets, both only in Convex env:
//   CLERK_APP_SECRET_KEY   - the mobile app (ban, sign out everywhere, delete, last sign-in)
//   CLERK_ADMIN_SECRET_KEY - XN Markets Admin (invitations, 2FA status)
// The database change (block, erase, ...) is the source of truth and is audited in its own
// mutation; these calls follow it from the scheduler, so a Clerk outage never loses an action.

type Which = "app" | "admin";

function secret(which: Which): string | null {
  const s = (which === "app" ? env.CLERK_APP_SECRET_KEY : env.CLERK_ADMIN_SECRET_KEY)?.trim();
  return s ? s : null;
}

export async function clerk<T>(which: Which, method: "GET" | "POST" | "DELETE" | "PATCH", path: string, body?: object): Promise<T> {
  const key = secret(which);
  if (!key) throw new Error(`Clerk ${which === "app" ? "CLERK_APP_SECRET_KEY" : "CLERK_ADMIN_SECRET_KEY"} isn't set.`);
  const res = await fetch(`https://api.clerk.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { errors?: Array<{ message?: string; long_message?: string }> };
  if (!res.ok) throw new Error(`Clerk ${method} ${path}: ${res.status} ${json.errors?.[0]?.long_message ?? json.errors?.[0]?.message ?? ""}`.trim());
  return json as T;
}

export const clerkConfigured = (which: Which) => secret(which) !== null;

/** The Clerk user behind an account, or null for seeded / erased / pre-login accounts. */
export const accountClerkUser = internalQuery({
  args: { accountId: v.id("accounts") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { accountId }) => {
    const acc = await ctx.db.get(accountId);
    if (!acc || acc.seeded || !acc.owner) return null;
    return clerkIdOf(acc.owner);
  },
});

/** Ban or unban in Clerk to follow a block / unblock. Banning also ends every session. */
export const setBanned = internalAction({
  args: { accountId: v.id("accounts"), banned: v.boolean() },
  returns: v.string(),
  handler: async (ctx, { accountId, banned }): Promise<string> => {
    const userId: string | null = await ctx.runQuery(internal.admin.clerk.accountClerkUser, { accountId });
    if (!userId) return "skipped: no Clerk user";
    if (!clerkConfigured("app")) return "skipped: CLERK_APP_SECRET_KEY not set";
    try {
      await clerk("app", "POST", `/users/${userId}/${banned ? "ban" : "unban"}`);
      return banned ? "banned" : "unbanned";
    } catch (e) {
      console.warn(`clerk setBanned ${accountId}: ${(e as Error).message}`);
      return `failed: ${(e as Error).message}`;
    }
  },
});

/** Revokes every active session of the account's Clerk user. */
export const revokeSessions = internalAction({
  args: { accountId: v.id("accounts") },
  returns: v.string(),
  handler: async (ctx, { accountId }): Promise<string> => {
    const userId: string | null = await ctx.runQuery(internal.admin.clerk.accountClerkUser, { accountId });
    if (!userId) return "skipped: no Clerk user";
    if (!clerkConfigured("app")) return "skipped: CLERK_APP_SECRET_KEY not set";
    const sessions: Array<{ id: string }> = await clerk<Array<{ id: string }>>("app", "GET", `/sessions?user_id=${userId}&status=active&limit=100`);
    for (const s of sessions) await clerk("app", "POST", `/sessions/${s.id}/revoke`);
    return `revoked ${sessions.length}`;
  },
});

/** Deletes the Clerk user (erasure). The account keeps its financial records under its number. */
export const deleteUser = internalAction({
  args: { clerkUserId: v.string() },
  returns: v.string(),
  handler: async (_ctx, { clerkUserId }) => {
    if (!clerkConfigured("app")) return "skipped: CLERK_APP_SECRET_KEY not set";
    try {
      await clerk("app", "DELETE", `/users/${clerkUserId}`);
      return "deleted";
    } catch (e) {
      console.warn(`clerk deleteUser: ${(e as Error).message}`);
      return `failed: ${(e as Error).message}`;
    }
  },
});

type ClerkUserInfo = { clerkUserId: string; lastSignInAt: number | null; lastActiveAt: number | null; banned: boolean; createdAt: number | null };

/** Last sign-in and Clerk status for the user detail header. */
export const userInfo = action({
  args: { accountId: v.id("accounts") },
  returns: v.union(
    v.null(),
    v.object({
      clerkUserId: v.string(),
      lastSignInAt: v.union(v.number(), v.null()),
      lastActiveAt: v.union(v.number(), v.null()),
      banned: v.boolean(),
      createdAt: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx, { accountId }): Promise<ClerkUserInfo | null> => {
    await requireAdminAction(ctx, "dashboard.view");
    const userId: string | null = await ctx.runQuery(internal.admin.clerk.accountClerkUser, { accountId });
    if (!userId || !clerkConfigured("app")) return null;
    try {
      const u = await clerk<{ last_sign_in_at: number | null; last_active_at: number | null; banned: boolean; created_at: number | null }>(
        "app",
        "GET",
        `/users/${userId}`,
      );
      return {
        clerkUserId: userId,
        lastSignInAt: u.last_sign_in_at ?? null,
        lastActiveAt: u.last_active_at ?? null,
        banned: !!u.banned,
        createdAt: u.created_at ?? null,
      };
    } catch {
      return null;
    }
  },
});

/** Reads whether an admin has 2FA on (TOTP is required by the Clerk app; this shows it per admin). */
export const refreshTwoFactor = internalAction({
  args: { adminId: v.id("admins") },
  returns: v.null(),
  handler: async (ctx, { adminId }): Promise<null> => {
    const admin: { clerkUserId: string | null; email: string } | null = await ctx.runQuery(internal.admin.clerk.adminRow, { adminId });
    if (!admin?.clerkUserId || !clerkConfigured("admin")) return null;
    try {
      const u = await clerk<{ two_factor_enabled: boolean }>("admin", "GET", `/users/${admin.clerkUserId}`);
      await ctx.runMutation(internal.admin.clerk.setTwoFactor, { adminId, on: !!u.two_factor_enabled });
    } catch (e) {
      console.warn(`refreshTwoFactor: ${(e as Error).message}`);
    }
    return null;
  },
});

export const adminRow = internalQuery({
  args: { adminId: v.id("admins") },
  returns: v.union(v.null(), v.object({ clerkUserId: v.union(v.string(), v.null()), email: v.string() })),
  handler: async (ctx, { adminId }) => {
    const a = await ctx.db.get(adminId);
    return a ? { clerkUserId: a.clerkUserId ?? null, email: a.email } : null;
  },
});

export const setTwoFactor = internalMutation({
  args: { adminId: v.id("admins"), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { adminId, on }) => {
    await ctx.db.patch(adminId, { twoFactor: on });
    return null;
  },
});
