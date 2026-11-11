import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getAppConfig } from "./appConfig";

export type KycState = NonNullable<Doc<"accounts">["kycStatus"]>;

export const kycStateOf = (acc: Pick<Doc<"accounts">, "kycStatus">): KycState => acc.kycStatus ?? "none";

/**
 * Whether this account still has to pass KYC before it may open trades or deposit. Closing,
 * modifying and withdrawing are never blocked, so nobody is stuck in a position.
 */
export async function needsKyc(ctx: QueryCtx, acc: Pick<Doc<"accounts">, "kycStatus">): Promise<boolean> {
  if (acc.kycStatus === "approved") return false;
  return (await getAppConfig(ctx)).kycRequired;
}
