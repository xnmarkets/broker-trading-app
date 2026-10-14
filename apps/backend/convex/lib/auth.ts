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

const normIssuer = (url: string | undefined) => url?.trim().replace(/\/+$/, "") ?? "";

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
