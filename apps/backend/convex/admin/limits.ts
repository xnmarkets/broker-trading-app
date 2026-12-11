import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { ensureAppConfig, getAppConfig } from "../lib/appConfig";
import { clientRecord, DEFAULT_LIMITS, LIMIT_KEYS, minInrFor, platformLimits, resolveLimits, type ClientLimits, type DepositLimitOverrides, type LimitKey } from "../lib/clientLimits";
import { depositRate } from "../lib/upi";
import { depositLimitsV } from "../schema";
import { accountOr404, audit, invalid, requireAdmin, requireReason } from "./lib";

// Deposit and withdrawal limits, on two levels:
// - app-wide, for all users (App settings), over the built-in defaults;
// - a client's own, stored on their fiat wallet, over the app-wide ones.
// Each field left unset falls through to the level below (lib/clientLimits.ts).

const limitValueV = v.union(v.number(), v.null());
const limitsRecordV = v.object({
  upiMinUsd: limitValueV,
  upiMaxInr: limitValueV,
  cryptoMinUsd: limitValueV,
  cryptoMaxUsd: limitValueV,
  withdrawMinUsd: limitValueV,
  withdrawMaxUsd: limitValueV,
  standardMinUsd: limitValueV,
  zeroMinUsd: limitValueV,
  rawMinUsd: limitValueV,
});

const LIMIT_LABEL: Record<LimitKey, string> = {
  upiMinUsd: "UPI minimum",
  upiMaxInr: "UPI maximum",
  cryptoMinUsd: "Crypto minimum",
  cryptoMaxUsd: "Crypto maximum",
  withdrawMinUsd: "Withdrawal minimum",
  withdrawMaxUsd: "Withdrawal maximum",
  standardMinUsd: "Standard account minimum",
  zeroMinUsd: "Zero Spread account minimum",
  rawMinUsd: "Raw Spread account minimum",
};

const isMax = (k: LimitKey) => k === "upiMaxInr" || k === "cryptoMaxUsd" || k === "withdrawMaxUsd";

/** Checks each value, and that every minimum sits under its maximum once laid over `base`. */
async function validate(ctx: MutationCtx, limits: DepositLimitOverrides, base: ClientLimits): Promise<DepositLimitOverrides> {
  const clean: DepositLimitOverrides = {};
  for (const k of LIMIT_KEYS) {
    const val = limits[k];
    if (val === undefined) continue;
    const label = LIMIT_LABEL[k];
    if (!Number.isFinite(val) || val < 0) throw invalid(`${label} must be 0 or more.`);
    if (isMax(k) && val <= 0) throw invalid(`${label} must be more than 0.`);
    if (val > 100_000_000) throw invalid(`${label} is too large.`);
    if (k === "upiMaxInr" && !Number.isInteger(val)) throw invalid("UPI maximum is in whole rupees.");
    if (Math.abs(Math.round(val * 100) - val * 100) > 1e-6) throw invalid(`${label} can have at most 2 decimals.`);
    clean[k] = val;
  }
  const eff = resolveLimits(clean, base);
  const rate = depositRate(await getAppConfig(ctx));
  if (eff.upiMinUsd !== null && eff.upiMaxInr !== null && minInrFor(eff.upiMinUsd, rate) > eff.upiMaxInr) {
    throw invalid(`UPI minimum ($${eff.upiMinUsd} = ₹${minInrFor(eff.upiMinUsd, rate)}) is above the UPI maximum (₹${eff.upiMaxInr}).`);
  }
  if (eff.cryptoMinUsd !== null && eff.cryptoMaxUsd !== null && eff.cryptoMinUsd > eff.cryptoMaxUsd) {
    throw invalid("Crypto minimum is above the crypto maximum.");
  }
  if (eff.withdrawMinUsd !== null && eff.withdrawMaxUsd !== null && eff.withdrawMinUsd > eff.withdrawMaxUsd) {
    throw invalid("Withdrawal minimum is above the withdrawal maximum.");
  }
  return clean;
}

/** The app-wide limits for all users: the built-in defaults, what an admin set, and what applies. */
export const platform = query({
  args: {},
  returns: v.object({
    defaults: limitsRecordV,
    overrides: depositLimitsV,
    effective: limitsRecordV,
    /** Rupees per $1 on deposits, to show the UPI minimum in rupees. */
    inrPerUsd: v.string(),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const app = await getAppConfig(ctx);
    const overrides = app.depositLimits ?? {};
    return { defaults: { ...DEFAULT_LIMITS }, overrides, effective: resolveLimits(overrides), inrPerUsd: depositRate(app) };
  },
});

/**
 * Sets the app-wide limits for all users. `limits` replaces what was set before: a field left out
 * goes back to the built-in default. Clients with their own limits keep those.
 */
export const setPlatform = mutation({
  args: { limits: depositLimitsV, reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { limits, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const why = requireReason(reason);
    const clean = await validate(ctx, limits, DEFAULT_LIMITS);
    const doc = await ensureAppConfig(ctx);
    const empty = Object.keys(clean).length === 0;
    await ctx.db.patch(doc._id, { depositLimits: empty ? undefined : clean });
    await audit(ctx, me, {
      action: "config.set_deposit_limits",
      targetType: "config",
      targetId: "app",
      before: { ...(doc.depositLimits ?? {}) },
      after: empty ? { limits: "built-in defaults" } : { ...clean },
      reason: why,
    });
    return null;
  },
});

/** A client's limits: the app-wide ones, what an admin set for this client, and what applies. */
export const get = query({
  args: { accountId: v.id("accounts") },
  returns: v.union(
    v.null(),
    v.object({
      /** The client's fiat wallet, where the limits are stored. */
      clientAccountId: v.id("accounts"),
      clientNumber: v.string(),
      /** The app-wide limits: what applies to this client where they have none of their own. */
      defaults: limitsRecordV,
      overrides: depositLimitsV,
      effective: limitsRecordV,
      inrPerUsd: v.string(),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "dashboard.view");
    const acc = await ctx.db.get(accountId);
    if (!acc) return null;
    const client = await clientRecord(ctx, acc);
    const overrides = client.depositLimits ?? {};
    const base = await platformLimits(ctx);
    return {
      clientAccountId: client._id,
      clientNumber: client.number,
      defaults: base,
      overrides,
      effective: resolveLimits(overrides, base),
      inrPerUsd: depositRate(await getAppConfig(ctx)),
    };
  },
});

/**
 * Sets a client's own limits, for all their wallets. `limits` replaces what was set before: a field
 * left out goes back to the app-wide limit.
 */
export const set = mutation({
  args: { accountId: v.id("accounts"), limits: depositLimitsV, reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, limits, reason }) => {
    const me = await requireAdmin(ctx, "users.limits");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    const client = await clientRecord(ctx, acc);
    const clean = await validate(ctx, limits, await platformLimits(ctx));
    const empty = Object.keys(clean).length === 0;
    await ctx.db.patch(client._id, { depositLimits: empty ? undefined : clean });
    await audit(ctx, me, {
      action: "account.set_deposit_limits",
      targetType: "account",
      targetId: client._id,
      before: { ...(client.depositLimits ?? {}) },
      after: empty ? { limits: "app-wide" } : { ...clean },
      reason: why,
    });
    return null;
  },
});
