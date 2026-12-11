import { MIN_DEPOSIT, type AccountType } from "@protrade/shared";
import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getAppConfig } from "./appConfig";
import type { depositLimitsV } from "../schema";
import { DEPOSIT_MIN_USD, WITHDRAW_MIN_USD } from "./upi";

export type DepositLimitOverrides = Infer<typeof depositLimitsV>;
export type LimitKey = keyof Required<DepositLimitOverrides>;

/** Largest single UPI / bank deposit, in whole rupees, unless an admin set one for the client. */
export const DEPOSIT_MAX_INR = 100_000;
/** Largest single crypto deposit, in USDT, unless an admin set one for the client. */
export const CRYPTO_MAX_USD = 100_000;

/** Built-in defaults, used until an admin sets app-wide limits. `null` = no limit. */
export const DEFAULT_LIMITS: Record<LimitKey, number | null> = {
  upiMinUsd: DEPOSIT_MIN_USD,
  upiMaxInr: DEPOSIT_MAX_INR,
  cryptoMinUsd: DEPOSIT_MIN_USD,
  cryptoMaxUsd: CRYPTO_MAX_USD,
  withdrawMinUsd: WITHDRAW_MIN_USD,
  withdrawMaxUsd: null,
  standardMinUsd: Number(MIN_DEPOSIT.standard),
  zeroMinUsd: Number(MIN_DEPOSIT.zero),
  rawMinUsd: Number(MIN_DEPOSIT.raw),
};

export const LIMIT_KEYS = Object.keys(DEFAULT_LIMITS) as LimitKey[];

export type ClientLimits = Record<LimitKey, number | null>;

/** The client's fiat wallet (where their limits are stored): the wallet itself when it's the fiat one. */
export async function clientRecord(ctx: QueryCtx, acc: Doc<"accounts">): Promise<Doc<"accounts">> {
  if (acc.kind === "fiat" || !acc.owner) return acc;
  const owner = acc.owner;
  const wallets = await ctx.db
    .query("accounts")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .take(50);
  return wallets.find((w) => w.kind === "fiat") ?? acc;
}

/** Lays `overrides` over `base` (the built-in defaults unless given). */
export function resolveLimits(overrides: DepositLimitOverrides | undefined, base: ClientLimits = DEFAULT_LIMITS): ClientLimits {
  const out = { ...base };
  for (const k of LIMIT_KEYS) {
    const v = overrides?.[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** The app-wide limits for all users: what an admin set in App settings over the built-in defaults. */
export async function platformLimits(ctx: QueryCtx): Promise<ClientLimits> {
  return resolveLimits((await getAppConfig(ctx)).depositLimits);
}

/** The limits that apply to this wallet's owner: their own, then the app-wide ones, then the built-in defaults. */
export async function limitsFor(ctx: QueryCtx, acc: Doc<"accounts">): Promise<ClientLimits> {
  return resolveLimits((await clientRecord(ctx, acc)).depositLimits, await platformLimits(ctx));
}

/** Smallest deposit / transfer into a trading wallet of this type for this client, in dollars. */
export function tradingMinFor(limits: ClientLimits, type: AccountType | null | undefined): number {
  const t = type ?? "standard";
  return (t === "zero" ? limits.zeroMinUsd : t === "raw" ? limits.rawMinUsd : limits.standardMinUsd) ?? 0;
}

/** Fewest whole rupees that credit at least `minUsd` at this rate. */
export function minInrFor(minUsd: number, rate: string): number {
  return Math.ceil(minUsd * Number(rate) - 1e-9);
}
