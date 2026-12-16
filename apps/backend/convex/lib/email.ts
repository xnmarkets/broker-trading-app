import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { env, type MutationCtx } from "../_generated/server";

/**
 * Emails the owner of a wallet about a deposit or withdrawal (emails.ts). It is scheduled, so it only
 * goes out if the calling mutation commits, and a Resend failure never undoes the money change.
 * Does nothing while RESEND_API_KEY is unset.
 */
export async function emailUser(
  ctx: MutationCtx,
  accountId: Id<"accounts">,
  key: string,
  subject: string,
  lines: string[],
): Promise<void> {
  if (!env.RESEND_API_KEY?.trim()) return;
  await ctx.scheduler.runAfter(0, internal.emails.send, { accountId, key, subject, lines });
}
