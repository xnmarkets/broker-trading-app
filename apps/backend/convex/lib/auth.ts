import type { UserIdentity } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import { env, type QueryCtx } from "../_generated/server";
import { accountById } from "./engine";

// Users sign in with Clerk (phone number + SMS code). Each trading account belongs to one user,
// identified by the token's `tokenIdentifier` (Clerk issuer + user id). Every account-scoped
// function checks ownership here; a mismatch looks exactly like a missing account.
//
// Admins sign in to a separate Clerk app ("XN Markets Admin"). Their tokens are never app users: an
// admin token can't own or open a trading account, and a user token can never act as an admin.

export const normIssuer = (url: string | undefined) => url?.trim().replace(/\/+$/, "") ?? "";

/** The XN Markets Admin Clerk issuer, or "" when admin sign-in isn't configured. */
export const adminIssuer = () => normIssuer(env.CLERK_ADMIN_JWT_ISSUER_DOMAIN);

export const isAdminToken = (identity: Pick<UserIdentity, "issuer">) => {
  const admin = adminIssuer();
  return admin !== "" && normIssuer(identity.issuer) === admin;
};

/** The signed-in app user's stable id, or null when the request isn't an authenticated app user. */
export async function viewerId(ctx: Pick<QueryCtx, "auth">): Promise<string | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || isAdminToken(identity)) return null;
  return identity.tokenIdentifier;
}

/** The account if it belongs to the signed-in user, otherwise null. */
export async function ownedAccount(ctx: QueryCtx, accountId: string): Promise<Doc<"accounts"> | null> {
  const me = await viewerId(ctx);
  if (!me) return null;
  const acc = await accountById(ctx, accountId);
  return acc?.owner === me ? acc : null;
}

/** How recently (minutes) the user must have entered a sign-in code to withdraw. */
export const REVERIFY_WINDOW_MIN = 10;

/**
 * True when the signed-in app user entered an emailed sign-in code (Clerk reverification) within
 * the last `windowMin` minutes. Clerk records this in the session token's `fva` claim, but Convex
 * doesn't pass that (array) claim on to ctx.auth, so the app hands the token to stepUp.confirm,
 * which checks Clerk's signature and stores the time in `stepUps`. An `fva` claim on the identity
 * is honoured too (it comes from a verified token), should Convex ever pass it through.
 */
export async function recentlyVerified(ctx: Pick<QueryCtx, "auth" | "db">, windowMin = REVERIFY_WINDOW_MIN): Promise<boolean> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || isAdminToken(identity)) return false;
  const fva = identity.fva;
  if (Array.isArray(fva) && typeof fva[0] === "number" && fva[0] >= 0 && fva[0] <= windowMin) return true;
  const row = await ctx.db
    .query("stepUps")
    .withIndex("by_owner", (q) => q.eq("owner", identity.tokenIdentifier))
    .unique();
  return !!row && Date.now() - row.verifiedAt <= windowMin * 60_000;
}
