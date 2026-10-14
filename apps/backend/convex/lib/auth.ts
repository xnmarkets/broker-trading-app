import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { accountById } from "./engine";

// Users sign in with Clerk (phone number + SMS code). Each trading account belongs to one user,
// identified by the token's `tokenIdentifier` (Clerk issuer + user id). Every account-scoped
// function checks ownership here; a mismatch looks exactly like a missing account.

/** The signed-in user's stable id, or null when the request isn't authenticated. */
export async function viewerId(ctx: Pick<QueryCtx, "auth">): Promise<string | null> {
  return (await ctx.auth.getUserIdentity())?.tokenIdentifier ?? null;
}

/** The account if it belongs to the signed-in user, otherwise null. */
export async function ownedAccount(ctx: QueryCtx, accountId: string): Promise<Doc<"accounts"> | null> {
  const me = await viewerId(ctx);
  if (!me) return null;
  const acc = await accountById(ctx, accountId);
  return acc?.owner === me ? acc : null;
}
