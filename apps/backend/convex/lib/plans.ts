import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { PRO_PLANS } from "./billing";

// Pro plans and coupons live in tables the admin edits. Until an admin saves a plan, the two
// original plans apply. A price change affects new orders only: each payment stores its own amount
// and days.

export type Plan = Omit<Doc<"plans">, "_id" | "_creationTime">;

export const DEFAULT_PLANS: Plan[] = [
  {
    code: "month",
    name: PRO_PLANS.month.label,
    durationDays: PRO_PLANS.month.days,
    priceInr: PRO_PLANS.month.amount,
    active: true,
    sortOrder: 1,
    badge: null,
    featureBullets: ["Win rate and profit factor", "Equity curve", "Results by market"],
  },
  {
    code: "year",
    name: PRO_PLANS.year.label,
    durationDays: PRO_PLANS.year.days,
    priceInr: PRO_PLANS.year.amount,
    active: true,
    sortOrder: 2,
    badge: "Save 37%",
    featureBullets: ["Everything in monthly", "Best value: 12 months for the price of 7.5"],
  },
];

/** Every plan, sorted (falls back to the defaults while the table is empty). */
export async function allPlans(ctx: QueryCtx): Promise<Plan[]> {
  const rows = await ctx.db.query("plans").withIndex("by_sort").take(50);
  if (rows.length === 0) return DEFAULT_PLANS;
  return rows.map(({ _id, _creationTime, ...p }) => p);
}

export async function planByCode(ctx: QueryCtx, code: string): Promise<Plan | null> {
  return (await allPlans(ctx)).find((p) => p.code === code) ?? null;
}

export type CouponCheck =
  | { ok: true; coupon: Doc<"coupons">; discount: number; amount: number }
  | { ok: false; message: string };

/** Razorpay's minimum charge is ₹1. */
const MIN_AMOUNT = 100;

export function discountFor(coupon: Pick<Doc<"coupons">, "percentOff" | "amountOff">, price: number): number {
  const raw = coupon.percentOff !== null ? Math.floor((price * coupon.percentOff) / 100) : (coupon.amountOff ?? 0);
  return Math.max(0, Math.min(raw, price - MIN_AMOUNT));
}

export async function checkCoupon(
  ctx: QueryCtx,
  code: string,
  plan: Plan,
  accountId: Id<"accounts"> | null,
  now: number,
): Promise<CouponCheck> {
  const coupon = await ctx.db
    .query("coupons")
    .withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase()))
    .unique();
  const no = (message: string) => ({ ok: false as const, message });
  if (!coupon || !coupon.active) return no("That coupon code isn't valid.");
  if (coupon.validFrom !== null && now < coupon.validFrom) return no("That coupon isn't active yet.");
  if (coupon.validTo !== null && now > coupon.validTo) return no("That coupon has expired.");
  if (coupon.maxRedemptions !== null && coupon.redemptions >= coupon.maxRedemptions) return no("That coupon has been fully used.");
  if (coupon.planCodes.length > 0 && !coupon.planCodes.includes(plan.code)) return no("That coupon doesn't apply to this plan.");
  if (accountId && coupon.perUserLimit !== null) {
    const used = await ctx.db
      .query("couponRedemptions")
      .withIndex("by_coupon_account", (q) => q.eq("couponId", coupon._id).eq("accountId", accountId))
      .take(coupon.perUserLimit);
    if (used.length >= coupon.perUserLimit) return no("You've already used this coupon.");
  }
  const discount = discountFor(coupon, plan.priceInr);
  return { ok: true, coupon, discount, amount: plan.priceInr - discount };
}
