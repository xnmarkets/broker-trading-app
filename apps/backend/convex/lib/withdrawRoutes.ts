import { dec, money } from "@protrade/shared";
import type { QueryCtx } from "../_generated/server";

// Where a user may withdraw to depends on how they paid in:
//  - only crypto deposits    → USDT only, any amount (profits included);
//  - only UPI / bank deposits → bank only (as before crypto existed);
//  - both                     → USDT up to what they deposited in USDT, less what they've already
//                               withdrawn (or asked to withdraw) in USDT; bank for any amount;
//  - no deposits yet          → bank only.
// The cap stops someone turning a UPI deposit into crypto with one small USDT deposit.

/** Most wallets one user can hold (fiat + trading + demo); kept loose, it only bounds the reads. */
const MAX_WALLETS = 20;
/** Payments and withdrawals read per wallet when adding them up. */
const MAX_ROWS = 2000;

export type WithdrawRoutes = {
  /** Can withdraw to a bank account. */
  bank: boolean;
  /** Can withdraw to a USDT address. */
  crypto: boolean;
  /** Most that can go to USDT now, in dollars; null = no cap beyond the balance. */
  cryptoMax: string | null;
};

/** Where the user `owner` may withdraw to right now. */
export async function withdrawRoutes(ctx: QueryCtx, owner: string): Promise<WithdrawRoutes> {
  const wallets = await ctx.db
    .query("accounts")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .take(MAX_WALLETS);
  let cryptoIn = dec(0);
  let fiatIn = false;
  let cryptoOut = dec(0);
  for (const w of wallets) {
    if (w.demo) continue;
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", w._id))
      .take(MAX_ROWS);
    for (const p of payments) {
      // Deposits only (plan "funds", see billing.FUNDS_PLAN), and only ones that were credited.
      if (p.plan !== "funds" || (p.status !== "paid" && p.status !== "partially_refunded")) continue;
      if (p.method === "crypto") cryptoIn = cryptoIn.plus(p.credit ?? "0");
      else fiatIn = true;
    }
    const withdrawals = await ctx.db
      .query("ledger")
      .withIndex("by_account_and_type", (q) => q.eq("accountId", w._id).eq("type", "WITHDRAWAL"))
      .take(MAX_ROWS);
    for (const r of withdrawals) {
      if (r.cryptoPayout && r.withdrawal !== "rejected") cryptoOut = cryptoOut.plus(dec(r.amount).abs());
    }
  }
  if (cryptoIn.lte(0)) return { bank: true, crypto: false, cryptoMax: null };
  if (!fiatIn) return { bank: false, crypto: true, cryptoMax: null };
  const left = cryptoIn.minus(cryptoOut);
  return { bank: true, crypto: true, cryptoMax: money(left.gt(0) ? left : dec(0)) };
}
