import { ConvexError, v } from "convex/values";
import type { UserIdentity } from "convex/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { isAdminToken } from "../lib/auth";
import { can, LIMITS, type Permission, type Role } from "./permissions";

// Every admin function starts with `requireAdmin(ctx, permission)`. It checks, in order: there is
// an identity; it was issued by the XN Markets Admin Clerk app (never a mobile user's token); the
// admin row is active; the role grants the permission. Anything else is FORBIDDEN.

export type Me = {
  admin: Doc<"admins">;
  role: Role;
  /** Clerk session id when the token carries one (`sid`). */
  sessionId: string | undefined;
};

export const forbidden = (message = "You don't have permission to do that.") =>
  new ConvexError({ code: "FORBIDDEN", message });

export const invalid = (message: string) => new ConvexError({ code: "INVALID", message });

export async function adminFromIdentity(ctx: QueryCtx, identity: UserIdentity | null): Promise<Doc<"admins"> | null> {
  if (!identity || !isAdminToken(identity)) return null;
  return await ctx.db
    .query("admins")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export async function requireAdmin(ctx: QueryCtx, permission: Permission): Promise<Me> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw forbidden("Sign in to continue.");
  if (!isAdminToken(identity)) throw forbidden("This account isn't an admin account.");
  const admin = await adminFromIdentity(ctx, identity);
  if (!admin || !admin.active) throw forbidden("Your admin access is inactive.");
  if (!can(admin.role, permission)) throw forbidden();
  const sid = (identity as Record<string, unknown>).sid;
  return { admin, role: admin.role, sessionId: typeof sid === "string" ? sid : undefined };
}

/** For actions: the same checks, run through a query. */
export async function requireAdminAction(ctx: ActionCtx, permission: Permission): Promise<Me> {
  const res = await ctx.runQuery(internal.admin.lib.check, { permission });
  if (!res.ok) throw forbidden(res.message);
  return { admin: res.admin, role: res.admin.role, sessionId: res.sessionId ?? undefined };
}

const adminDocV = v.object({
  _id: v.id("admins"),
  _creationTime: v.number(),
  tokenIdentifier: v.optional(v.string()),
  email: v.string(),
  name: v.string(),
  role: v.union(v.literal("owner"), v.literal("admin"), v.literal("support"), v.literal("finance"), v.literal("viewer")),
  active: v.boolean(),
  invitedBy: v.union(v.id("admins"), v.null()),
  createdAt: v.number(),
  lastSeenAt: v.union(v.number(), v.null()),
  twoFactor: v.optional(v.boolean()),
  clerkUserId: v.optional(v.string()),
});

export const check = internalQuery({
  args: { permission: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), admin: adminDocV, sessionId: v.union(v.string(), v.null()) }),
    v.object({ ok: v.literal(false), message: v.string() }),
  ),
  handler: async (ctx, { permission }) => {
    try {
      const me = await requireAdmin(ctx, permission as Permission);
      return { ok: true as const, admin: me.admin, sessionId: me.sessionId ?? null };
    } catch (e) {
      const data = e instanceof ConvexError ? (e.data as { message?: string }) : null;
      return { ok: false as const, message: data?.message ?? "Forbidden" };
    }
  },
});

/** An optional note for the audit log: admin actions run in one click, so it may be empty. */
export function requireReason(reason: string | undefined): string {
  const r = reason?.trim() ?? "";
  if (r.length > 500) throw invalid("Keep the reason under 500 characters.");
  return r;
}

/** A reason the user is shown (KYC, withdrawal or payment rejection), so it can't be empty. */
export function requireUserReason(reason: string | undefined): string {
  const r = requireReason(reason);
  if (r.length < 3) throw invalid("Give a reason (at least 3 characters).");
  return r;
}

export function checkAdjustLimit(me: Me, amountUsd: number) {
  const cap = LIMITS[me.role].maxAdjustUsd;
  if (cap !== null && Math.abs(amountUsd) > cap) {
    throw forbidden(`Your role can adjust at most $${cap.toLocaleString("en-US")} (virtual) per action.`);
  }
}

export function checkProDaysLimit(me: Me, days: number) {
  const cap = LIMITS[me.role].maxProGrantDays;
  if (cap !== null && days > cap) throw forbidden(`Your role can grant at most ${cap} days of Pro per action.`);
}

/** Only the fields that differ between two snapshots. */
export function diff<T extends Record<string, unknown>>(before: T, after: T): { before: Partial<T>; after: Partial<T> } {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>) {
    if (k === "_id" || k === "_creationTime") continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a };
}

/** Strips undefined values so audit snapshots are valid Convex objects. */
function clean(x: unknown): unknown {
  if (x === undefined) return undefined;
  return JSON.parse(JSON.stringify(x));
}

/** Writes the audit row. Call it in the same mutation as the change it records. */
export async function audit(
  ctx: MutationCtx,
  me: Me | { system: string },
  entry: {
    action: string;
    targetType: string;
    targetId: string;
    before?: unknown;
    after?: unknown;
    reason?: string;
  },
): Promise<Id<"adminAudit">> {
  const who =
    "system" in me
      ? { adminId: null, adminEmail: me.system, adminRole: "system" }
      : { adminId: me.admin._id, adminEmail: me.admin.email, adminRole: me.role };
  return await ctx.db.insert("adminAudit", {
    ...who,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    ...(entry.before !== undefined ? { before: clean(entry.before) } : {}),
    ...(entry.after !== undefined ? { after: clean(entry.after) } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...("system" in me || !me.sessionId ? {} : { sessionId: me.sessionId }),
  });
}

export async function accountOr404(ctx: QueryCtx, accountId: Id<"accounts">): Promise<Doc<"accounts">> {
  const acc = await ctx.db.get(accountId);
  if (!acc) throw new ConvexError({ code: "NOT_FOUND", message: "Account not found." });
  return acc;
}

export type Client = { name: string | null; id: string };

/**
 * The person behind an account: their KYC name (newest submission on any of their wallets) and a
 * client ID, which is the number of their fiat wallet (stable however many trading wallets they open).
 */
export function clientLookup(ctx: QueryCtx) {
  const cache = new Map<string, Client>();
  return async (acc: Doc<"accounts"> | null): Promise<Client> => {
    if (!acc) return { name: null, id: "—" };
    const key = acc.owner ?? acc._id;
    const hit = cache.get(key);
    if (hit) return hit;
    const wallets = acc.owner ? await ctx.db.query("accounts").withIndex("by_owner", (q) => q.eq("owner", acc.owner)).take(20) : [acc];
    let name: string | null = null;
    let newest = 0;
    for (const w of wallets) {
      const k = await ctx.db.query("kycSubmissions").withIndex("by_account", (q) => q.eq("accountId", w._id)).order("desc").first();
      if (k && k.submittedAt > newest) {
        newest = k.submittedAt;
        name = k.fullName;
      }
    }
    const fiat = wallets.find((w) => w.kind === "fiat");
    const out = { name, id: fiat?.number ?? acc.number };
    cache.set(key, out);
    return out;
  };
}
