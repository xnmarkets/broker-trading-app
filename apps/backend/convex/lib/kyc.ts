import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getAppConfig } from "./appConfig";
import { ownedSiblings } from "./owner";

export type KycState = NonNullable<Doc<"accounts">["kycStatus"]>;

export const kycStateOf = (acc: Pick<Doc<"accounts">, "kycStatus">): KycState => acc.kycStatus ?? "none";

/**
 * Identity verification belongs to the person, not the wallet, so it is read across every wallet
 * they own: approved beats a review in progress, which beats never submitted. Reading one row isn't
 * enough — a wallet opened after the review (the fiat cash hub, for users who predate wallets) has
 * no status of its own, and gating on that row alone locks deposits for a verified user.
 */
export async function ownerKycState(ctx: QueryCtx, acc: Doc<"accounts">): Promise<KycState> {
  const mine = await ownedSiblings(ctx, acc);
  if (mine.some((a) => a.kycStatus === "approved")) return "approved";
  return mine.find((a) => a.kycStatus !== undefined && a.kycStatus !== "none")?.kycStatus ?? kycStateOf(acc);
}

/**
 * Whether this account still has to pass KYC before it may open trades or deposit. Closing,
 * modifying and withdrawing are never blocked, so nobody is stuck in a position.
 */
export async function needsKyc(ctx: QueryCtx, acc: Doc<"accounts">): Promise<boolean> {
  if (acc.demo) return false;
  if ((await ownerKycState(ctx, acc)) === "approved") return false;
  return (await getAppConfig(ctx)).kycRequired;
}
