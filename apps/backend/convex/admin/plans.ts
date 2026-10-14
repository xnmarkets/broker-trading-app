import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { mutation, query } from "../_generated/server";
import { maskPhone } from "../lib/ids";
import { DEFAULT_PLANS, allPlans } from "../lib/plans";
import { audit, diff, invalid, requireAdmin } from "./lib";

// Plans & coupons (admin section 6.6). Price changes apply to new orders only: every payment row
// stores its own amount and days.

const planV = v.object({
  code: v.string(),
  name: v.string(),
  durationDays: v.number(),
  priceInr: v.number(),
  active: v.boolean(),
  sortOrder: v.number(),
  badge: v.union(v.string(), v.null()),
  featureBullets: v.array(v.string()),
});

const couponRowV = v.object({
  id: v.id("coupons"),
  code: v.string(),
  percentOff: v.union(v.number(), v.null()),
  amountOff: v.union(v.number(), v.null()),
  validFrom: v.union(v.number(), v.null()),
  validTo: v.union(v.number(), v.null()),
  maxRedemptions: v.union(v.number(), v.null()),
  perUserLimit: v.union(v.number(), v.null()),
  planCodes: v.array(v.string()),
  active: v.boolean(),
  redemptions: v.number(),
  discountGiven: v.number(),
  revenue: v.number(),
  createdAt: v.number(),
});

export const list = query({
  args: {},
  returns: v.object({ plans: v.array(planV), saved: v.boolean(), coupons: v.array(couponRowV) }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "payments.view");
    const saved = (await ctx.db.query("plans").first()) !== null;
    const coupons = await ctx.db.query("coupons").order("desc").take(200);
    const out = [];
    for (const c of coupons) {
      const reds = await ctx.db.query("couponRedemptions").withIndex("by_coupon", (q) => q.eq("couponId", c._id)).take(2000);
      let revenue = 0;
      for (const r of reds) revenue += (await ctx.db.get(r.paymentId))?.amount ?? 0;
      const { _id, _creationTime, createdBy: _by, ...rest } = c;
      out.push({ id: _id, ...rest, discountGiven: reds.reduce((s, r) => s + r.discount, 0), revenue, createdAt: Math.floor(_creationTime) });
    }
    return { plans: await allPlans(ctx), saved, coupons: out };
  },
});

async function seedPlans(ctx: MutationCtx) {
  if (await ctx.db.query("plans").first()) return;
  for (const p of DEFAULT_PLANS) await ctx.db.insert("plans", p);
}

const CODE_RE = /^[a-z0-9_-]{2,24}$/;

export const savePlan = mutation({
  args: { plan: planV, reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { plan, reason }) => {
    const me = await requireAdmin(ctx, "plans.edit");
    if (!CODE_RE.test(plan.code)) throw invalid("Plan code: 2–24 lowercase letters, digits, - or _.");
    if (plan.name.trim().length < 2 || plan.name.length > 40) throw invalid("Name: 2–40 characters.");
    if (!Number.isInteger(plan.durationDays) || plan.durationDays < 1 || plan.durationDays > 3650) throw invalid("Duration: 1–3650 days.");
    if (!Number.isInteger(plan.priceInr) || plan.priceInr < 100 || plan.priceInr > 10_00_000_00) throw invalid("Price: ₹1 to ₹10,00,000.");
    if (plan.badge !== null && plan.badge.length > 24) throw invalid("Badge: up to 24 characters.");
    if (plan.featureBullets.length > 8 || plan.featureBullets.some((b) => b.length > 80)) throw invalid("Up to 8 feature bullets of 80 characters.");
    await seedPlans(ctx);
    const clean = {
      ...plan,
      name: plan.name.trim(),
      badge: plan.badge?.trim() || null,
      featureBullets: plan.featureBullets.map((b) => b.trim()).filter(Boolean),
    };
    const existing = await ctx.db.query("plans").withIndex("by_code", (q) => q.eq("code", plan.code)).unique();
    if (existing) {
      const { _id, _creationTime, ...before } = existing;
      await ctx.db.replace(existing._id, clean);
      const d = diff(before, clean);
      await audit(ctx, me, { action: "plan.update", targetType: "plan", targetId: plan.code, ...d, ...(reason ? { reason } : {}) });
    } else {
      await ctx.db.insert("plans", clean);
      await audit(ctx, me, { action: "plan.create", targetType: "plan", targetId: plan.code, after: clean, ...(reason ? { reason } : {}) });
    }
    const active = await ctx.db.query("plans").withIndex("by_sort").take(50);
    if (!active.some((p) => p.active)) throw invalid("Keep at least one plan active.");
    return null;
  },
});

export const createCoupon = mutation({
  args: {
    code: v.string(),
    percentOff: v.union(v.number(), v.null()),
    amountOff: v.union(v.number(), v.null()),
    validFrom: v.union(v.number(), v.null()),
    validTo: v.union(v.number(), v.null()),
    maxRedemptions: v.union(v.number(), v.null()),
    perUserLimit: v.union(v.number(), v.null()),
    planCodes: v.array(v.string()),
  },
  returns: v.id("coupons"),
  handler: async (ctx, args) => {
    const me = await requireAdmin(ctx, "plans.edit");
    const code = args.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw invalid("Code: 3–20 letters, digits, - or _.");
    if ((args.percentOff === null) === (args.amountOff === null)) throw invalid("Set either a percentage or a fixed amount off.");
    if (args.percentOff !== null && (!Number.isInteger(args.percentOff) || args.percentOff < 1 || args.percentOff > 90)) throw invalid("Percent off: 1–90.");
    if (args.amountOff !== null && (!Number.isInteger(args.amountOff) || args.amountOff < 100)) throw invalid("Amount off: at least ₹1 (in paise).");
    if (args.validFrom !== null && args.validTo !== null && args.validTo <= args.validFrom) throw invalid("The end date must be after the start date.");
    for (const n of [args.maxRedemptions, args.perUserLimit]) if (n !== null && (!Number.isInteger(n) || n < 1)) throw invalid("Limits must be whole numbers of 1 or more.");
    if (await ctx.db.query("coupons").withIndex("by_code", (q) => q.eq("code", code)).unique()) throw invalid("That code already exists.");
    const id = await ctx.db.insert("coupons", { ...args, code, active: true, redemptions: 0, createdBy: me.admin._id });
    await audit(ctx, me, { action: "coupon.create", targetType: "coupon", targetId: id, after: { ...args, code } });
    return id;
  },
});

export const setCouponActive = mutation({
  args: { couponId: v.id("coupons"), active: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { couponId, active }) => {
    const me = await requireAdmin(ctx, "plans.edit");
    const c = await ctx.db.get(couponId);
    if (!c) throw invalid("Coupon not found.");
    await ctx.db.patch(couponId, { active });
    await audit(ctx, me, { action: active ? "coupon.activate" : "coupon.deactivate", targetType: "coupon", targetId: couponId, before: { active: c.active }, after: { active } });
    return null;
  },
});

export const redemptions = query({
  args: { couponId: v.id("coupons") },
  returns: v.array(
    v.object({ accountId: v.id("accounts"), accountNumber: v.string(), phone: v.string(), discount: v.number(), amount: v.number(), at: v.number(), paymentId: v.id("payments") }),
  ),
  handler: async (ctx, { couponId }) => {
    await requireAdmin(ctx, "payments.view");
    const rows = await ctx.db.query("couponRedemptions").withIndex("by_coupon", (q) => q.eq("couponId", couponId)).order("desc").take(500);
    const out = [];
    for (const r of rows) {
      const acc = await ctx.db.get(r.accountId);
      const p = await ctx.db.get(r.paymentId);
      out.push({
        accountId: r.accountId,
        accountNumber: acc?.number ?? "—",
        phone: maskPhone(acc?.phone),
        discount: r.discount,
        amount: p?.amount ?? 0,
        at: Math.floor(r._creationTime),
        paymentId: r.paymentId,
      });
    }
    return out;
  },
});
