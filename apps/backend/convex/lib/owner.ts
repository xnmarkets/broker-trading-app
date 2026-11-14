import { MAX_TRADING_WALLETS } from "@protrade/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { patchAccount } from "./aggregates";

// A user owns several wallets: one fiat cash hub plus the trading wallets they open. A few flags
// live on the account row but really belong to the person behind it — identity verification and
// their Pro subscription. Those are written through here so every wallet of theirs agrees, instead
// of a user having to verify once per wallet or buying Pro five times over.

/** Every account the same user owns, including the one passed in. */
export async function ownedSiblings(ctx: QueryCtx, acc: Doc<"accounts">): Promise<Doc<"accounts">[]> {
  if (acc.owner === undefined) return [acc];
  return await ctx.db
    .query("accounts")
    .withIndex("by_owner", (q) => q.eq("owner", acc.owner))
    .take(MAX_TRADING_WALLETS + 2);
}

/**
 * Applies a patch to every wallet the owner has, so per-person flags stay in step. Falls back to
 * patching the single account when it has no owner (a device account from before sign-in existed).
 */
export async function patchOwned(
  ctx: MutationCtx,
  acc: Doc<"accounts">,
  patch: Partial<Omit<Doc<"accounts">, "_id" | "_creationTime">>,
): Promise<void> {
  for (const sibling of await ownedSiblings(ctx, acc)) await patchAccount(ctx, sibling._id, patch);
}
