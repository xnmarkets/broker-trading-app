import { v } from "convex/values";
import { SYMBOL_MAP, dec, money } from "@protrade/shared";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery } from "../_generated/server";
import { addAccount, recordPaidPayment, recordRefund, usersByCreated, usersByFirstPaid, usersByProUntil, usersByStatus } from "../lib/aggregates";
import { ensureAppConfig } from "../lib/appConfig";
import { DAY_MS, istDay, maskPhone, searchTextOf } from "../lib/ids";
import { DEFAULT_PLANS } from "../lib/plans";

// Demo data for the dev deployment (admin section 11): 200 users marked as seeded (no Clerk user
// behind them), 60 days of trades, ledger and activity, 40 Pro payments, 3 refunds, 5 tickets,
// 2 announcements and an audit history; then `dailyStats` is backfilled so every chart has data.
//   npx convex run admin/seed:demo
// Refuses to run on production.

const PROD_DEPLOYMENT = "rugged-canary-552";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIXES = ["98", "97", "96", "95", "93", "91", "90", "89", "88", "87", "86", "85", "84", "83", "82", "81", "80", "79", "78", "77", "76", "75", "74", "73", "70", "63", "62"];
const SYMBOL_WEIGHTS: Array<[string, number]> = [["XAUUSD", 0.4], ["BTCUSD", 0.3], ["USDJPY", 0.2], ["EURUSD", 0.05], ["GBPUSD", 0.05]];
const DEFAULT_PRICE: Record<string, number> = { XAUUSD: 2650, BTCUSD: 65000, USDJPY: 150, EURUSD: 1.08, GBPUSD: 1.27 };
const VOL_PER_HOUR: Record<string, number> = { XAUUSD: 0.0025, BTCUSD: 0.006, USDJPY: 0.0012, EURUSD: 0.001, GBPUSD: 0.0012 };
const METHODS = ["upi", "upi", "upi", "card", "card", "netbanking", "wallet"];
const TAGS = ["vip", "beta-tester", "influencer", "needs-follow-up", "student", "power-user"];

export const status = internalQuery({
  args: {},
  returns: v.object({ seeded: v.boolean(), prices: v.record(v.string(), v.number()), ownerId: v.union(v.id("admins"), v.null()), ownerEmail: v.union(v.string(), v.null()) }),
  handler: async (ctx) => {
    const seeded = (await ctx.db.query("accounts").withIndex("by_owner", (q) => q.eq("owner", "seed|user_seed_0")).first()) !== null;
    const board = await ctx.db.query("board").first();
    const prices: Record<string, number> = {};
    for (const [s, q] of Object.entries(board?.quotes ?? {})) prices[s] = (Number(q.bid) + Number(q.ask)) / 2;
    const owner = (await ctx.db.query("admins").withIndex("by_role", (q) => q.eq("role", "owner")).first()) ?? null;
    return { seeded, prices, ownerId: owner?._id ?? null, ownerEmail: owner?.email ?? null };
  },
});

export const insertAccounts = internalMutation({
  args: { docs: v.array(v.any()) },
  returns: v.array(v.id("accounts")),
  handler: async (ctx, { docs }) => {
    const ids: Id<"accounts">[] = [];
    for (const d of docs) {
      const id = await ctx.db.insert("accounts", d);
      await addAccount(ctx, id);
      ids.push(id);
    }
    return ids;
  },
});

const childTable = v.union(
  v.literal("trades"),
  v.literal("ledger"),
  v.literal("activeDays"),
  v.literal("riskEvents"),
  v.literal("positions"),
  v.literal("notifications"),
  v.literal("activity"),
  v.literal("adminAudit"),
  v.literal("announcements"),
  v.literal("webhookEvents"),
  v.literal("couponRedemptions"),
);

export const insertMany = internalMutation({
  args: { table: childTable, docs: v.array(v.any()) },
  returns: v.array(v.string()),
  handler: async (ctx, { table, docs }) => {
    const ids: string[] = [];
    for (const d of docs) ids.push(await ctx.db.insert(table, d));
    return ids;
  },
});

export const insertPayments = internalMutation({
  args: { docs: v.array(v.any()) },
  returns: v.array(v.id("payments")),
  handler: async (ctx, { docs }) => {
    const ids: Id<"payments">[] = [];
    for (const d of docs) {
      const id = await ctx.db.insert("payments", d);
      if (d.paidAt !== null) await recordPaidPayment(ctx, (await ctx.db.get(id))!);
      ids.push(id);
    }
    return ids;
  },
});

export const insertRefunds = internalMutation({
  args: { docs: v.array(v.any()) },
  returns: v.null(),
  handler: async (ctx, { docs }) => {
    for (const d of docs) {
      const id = await ctx.db.insert("refunds", d);
      await recordRefund(ctx, (await ctx.db.get(id))!, d.processedAt ?? d.createdAt);
    }
    return null;
  },
});

export const patchAccounts = internalMutation({
  args: { patches: v.array(v.object({ id: v.id("accounts"), patch: v.any() })) },
  returns: v.null(),
  handler: async (ctx, { patches }) => {
    for (const { id, patch } of patches) {
      const before = (await ctx.db.get(id))!;
      await ctx.db.patch(id, patch);
      const after = (await ctx.db.get(id))!;
      for (const agg of [usersByCreated, usersByStatus, usersByProUntil, usersByFirstPaid]) await agg.replaceOrInsert(ctx, before, after);
    }
    return null;
  },
});

export const insertTickets = internalMutation({
  args: { tickets: v.array(v.object({ ticket: v.any(), messages: v.array(v.any()) })) },
  returns: v.null(),
  handler: async (ctx, { tickets }) => {
    for (const t of tickets) {
      const id = await ctx.db.insert("supportTickets", t.ticket);
      for (const m of t.messages) await ctx.db.insert("ticketMessages", { ...m, ticketId: id });
    }
    return null;
  },
});

export const prepare = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ensureAppConfig(ctx);
    if (!(await ctx.db.query("plans").first())) for (const p of DEFAULT_PLANS) await ctx.db.insert("plans", p);
    if (!(await ctx.db.query("coupons").withIndex("by_code", (q) => q.eq("code", "DIWALI25")).unique())) {
      const owner = await ctx.db.query("admins").withIndex("by_role", (q) => q.eq("role", "owner")).first();
      if (owner) {
        await ctx.db.insert("coupons", {
          code: "DIWALI25",
          percentOff: 25,
          amountOff: null,
          validFrom: null,
          validTo: Date.now() + 30 * DAY_MS,
          maxRedemptions: 500,
          perUserLimit: 1,
          planCodes: ["year"],
          active: true,
          redemptions: 0,
          createdBy: owner._id,
        });
      }
    }
    return null;
  },
});

export const couponId = internalQuery({
  args: {},
  returns: v.union(v.id("coupons"), v.null()),
  handler: async (ctx) => (await ctx.db.query("coupons").withIndex("by_code", (q) => q.eq("code", "DIWALI25")).unique())?._id ?? null,
});

export const bumpCoupon = internalMutation({
  args: { couponId: v.id("coupons"), n: v.number() },
  returns: v.null(),
  handler: async (ctx, { couponId, n }) => {
    const c = await ctx.db.get(couponId);
    if (c) await ctx.db.patch(couponId, { redemptions: c.redemptions + n });
    return null;
  },
});

type Doc = Record<string, unknown>;

export const demo = internalAction({
  args: { users: v.optional(v.number()) },
  returns: v.string(),
  handler: async (ctx, { users }): Promise<string> => {
    if (env.APP_ENV?.trim() === "prod" || (env.CONVEX_CLOUD_URL ?? "").includes(PROD_DEPLOYMENT)) {
      throw new Error("admin.seed.demo refuses to run on production.");
    }
    const st: { seeded: boolean; prices: Record<string, number>; ownerId: Id<"admins"> | null; ownerEmail: string | null } = await ctx.runQuery(internal.admin.seed.status, {});
    if (st.seeded) return "Already seeded (seed|user_seed_0 exists). Nothing to do.";
    await ctx.runMutation(internal.admin.seed.prepare, {});
    const coupon: Id<"coupons"> | null = await ctx.runQuery(internal.admin.seed.couponId, {});
    const r = rng(20261014);
    const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const now = Date.now();
    const N = Math.max(10, Math.min(users ?? 200, 500));
    const price = (s: string) => st.prices[s] ?? DEFAULT_PRICE[s]!;
    const pickSymbol = () => {
      let x = r();
      for (const [s, w] of SYMBOL_WEIGHTS) if ((x -= w) <= 0) return s;
      return "XAUUSD";
    };
    const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

    // ---- accounts ----
    type Plan = { createdAt: number; lastSeenAt: number; phone: string; number: string; active: number };
    const plans: Plan[] = [];
    const numbers = new Set<string>();
    for (let i = 0; i < N; i++) {
      // More sign-ups recently (growth curve).
      const ageDays = 60 * Math.pow(r(), 1.6);
      const createdAt = Math.floor(now - ageDays * DAY_MS - r() * 3600_000);
      const activeDaysBack = Math.min(ageDays, r() < 0.3 ? r() * 2 : r() * ageDays);
      const lastSeenAt = Math.floor(now - activeDaysBack * DAY_MS - r() * 3600_000);
      let number = String(Math.floor(50_000_000 + r() * 10_000_000));
      while (numbers.has(number)) number = String(Math.floor(50_000_000 + r() * 10_000_000));
      numbers.add(number);
      const phone = `+91${pick(PREFIXES)}${String(Math.floor(r() * 1e8)).padStart(8, "0")}`;
      plans.push({ createdAt, lastSeenAt: Math.max(lastSeenAt, createdAt + 60_000), phone, number, active: 0.3 + r() * 0.6 });
    }
    plans.sort((a, b) => a.createdAt - b.createdAt);
    const accountDocs = plans.map((p, i) => ({
      number: p.number,
      leverage: pick([50, 100, 100, 100, 200, 500]),
      balance: "10000.00",
      status: "ACTIVE",
      marginCallLevel: "100",
      stopOutLevel: "50",
      marginCallActive: false,
      owner: `seed|user_seed_${i}`,
      phone: p.phone,
      createdAt: p.createdAt,
      lastSeenAt: p.lastSeenAt,
      appVersion: r() < 0.85 ? "1.0.0" : "0.9.4",
      tags: r() < 0.15 ? [pick(TAGS)] : [],
      tradeCount: 0,
      realizedPnl: "0.00",
      seeded: true,
      search: searchTextOf({ number: p.number, phone: p.phone, owner: `seed|user_seed_${i}` }),
    }));
    const ids: Id<"accounts">[] = [];
    for (let i = 0; i < accountDocs.length; i += 50) {
      ids.push(...(await ctx.runMutation(internal.admin.seed.insertAccounts, { docs: accountDocs.slice(i, i + 50) })));
    }

    // ---- trading history ----
    const trades: Doc[] = [];
    const ledger: Doc[] = [];
    const active: Doc[] = [];
    const risk: Doc[] = [];
    const positions: Doc[] = [];
    const notes: Doc[] = [];
    const activity: Doc[] = [];
    const patches: Array<{ id: Id<"accounts">; patch: Doc }> = [];
    let ticket = 300_000_000;
    for (let i = 0; i < N; i++) {
      const p = plans[i]!;
      const id = ids[i]!;
      activity.push({ kind: "signup", accountId: id, text: `${maskPhone(p.phone)} signed up · #${p.number}`, refId: null, at: p.createdAt });
      let balance = dec(10000);
      const entries: Doc[] = [{ accountId: id, type: "DEPOSIT", amount: "10000.00", balanceAfter: "10000.00", refId: null, note: "Demo starting balance", at: p.createdAt }];
      // Days the user opened the app.
      for (let t = p.createdAt; t <= p.lastSeenAt; t += DAY_MS) {
        if (r() < p.active || t + DAY_MS > p.lastSeenAt) active.push({ accountId: id, day: istDay(t) });
      }
      active.push({ accountId: id, day: istDay(p.lastSeenAt) });
      const lifeHours = Math.max(1, (p.lastSeenAt - p.createdAt) / 3600_000);
      const count = Math.floor(Math.min(80, lifeHours / 24 * (0.5 + r() * 2.5)));
      const opens = Array.from({ length: count }, () => p.createdAt + r() * (p.lastSeenAt - p.createdAt)).sort((a, b) => a - b);
      let tradeCount = 0;
      let realized = dec(0);
      for (const openedAt of opens) {
        const symbol = pickSymbol();
        const spec = SYMBOL_MAP[symbol]!;
        const lots = pick(["0.01", "0.02", "0.05", "0.05", "0.1", "0.1", "0.2", "0.5", "1.00"]);
        const hours = Math.min(72, 0.1 + Math.abs(gauss()) * 8);
        const closedAt = Math.min(Math.floor(openedAt + hours * 3600_000), now - 60_000);
        const base = price(symbol) * (1 + gauss() * 0.02);
        const open = base;
        const close = base * (1 + gauss() * VOL_PER_HOUR[symbol]! * Math.sqrt(hours));
        const side = r() < 0.55 ? "buy" : "sell";
        const dir = side === "buy" ? 1 : -1;
        const contract = Number(spec.contractSize);
        let profit = (close - open) * Number(lots) * contract * dir;
        if (spec.quote !== "USD") profit /= close;
        const commission = Number(spec.pricing.standard.commissionPerSide) * Number(lots) * 2;
        const reasonRoll = r();
        const reason = reasonRoll < 0.72 ? "manual" : reasonRoll < 0.85 ? "tp" : reasonRoll < 0.97 ? "sl" : "stop_out";
        const fmt = (x: number) => x.toFixed(spec.digits);
        const t = String(ticket++);
        if (commission > 0) {
          balance = balance.minus(commission.toFixed(2));
          entries.push({ accountId: id, type: "COMMISSION", amount: money(-commission), balanceAfter: money(balance), refId: t, note: `Commission ${lots} ${symbol}`, at: Math.floor(openedAt) });
        }
        balance = balance.plus(profit.toFixed(2));
        entries.push({ accountId: id, type: "TRADE_PNL", amount: money(profit), balanceAfter: money(balance), refId: t, note: `${side === "buy" ? "Buy" : "Sell"} ${lots} ${symbol}`, at: closedAt });
        trades.push({
          accountId: id,
          positionTicket: t,
          symbol,
          side,
          lots,
          openPrice: fmt(open),
          closePrice: fmt(close),
          sl: reason === "sl" ? fmt(close) : null,
          tp: reason === "tp" ? fmt(close) : null,
          commission: commission.toFixed(2),
          swap: "0.00",
          profit: money(profit),
          openedAt: Math.floor(openedAt),
          closedAt,
          reason,
        });
        tradeCount++;
        realized = realized.plus(profit.toFixed(2));
        if (reason === "stop_out") {
          risk.push({ accountId: id, kind: "margin_call", marginLevel: (80 + r() * 15).toFixed(2), symbol: null, at: closedAt - 600_000 });
          risk.push({ accountId: id, kind: "stop_out", marginLevel: (35 + r() * 14).toFixed(2), symbol: null, at: closedAt });
        } else if (r() < 0.03) {
          risk.push({ accountId: id, kind: "margin_call", marginLevel: (70 + r() * 29).toFixed(2), symbol: null, at: closedAt });
        }
        if (balance.lt(1000)) {
          const top = dec(10000).minus(balance);
          balance = dec(10000);
          entries.push({ accountId: id, type: "RESET", amount: money(top), balanceAfter: money(balance), refId: null, note: "Demo account reset", at: closedAt + 60_000 });
        }
      }
      // A few users hold open positions right now (for exposure and global positions).
      if (r() < 0.25) {
        for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
          const symbol = pickSymbol();
          const spec = SYMBOL_MAP[symbol]!;
          const lots = pick(["0.01", "0.05", "0.1", "0.2"]);
          const open = price(symbol) * (1 + gauss() * 0.003);
          const marginUsd = (spec.quote === "USD" ? Number(lots) * Number(spec.contractSize) * open : Number(lots) * Number(spec.contractSize)) / Math.min(100, spec.maxLeverage);
          positions.push({
            accountId: id,
            ticket: String(ticket++),
            symbol,
            side: r() < 0.55 ? "buy" : "sell",
            lots,
            openPrice: open.toFixed(spec.digits),
            sl: null,
            tp: null,
            margin: marginUsd.toFixed(2),
            commission: (Number(spec.pricing.standard.commissionPerSide) * Number(lots)).toFixed(2),
            swap: "0.00",
            openedAt: Math.floor(now - r() * 6 * 3600_000),
          });
        }
      }
      ledger.push(...entries);
      patches.push({ id, patch: { balance: money(balance), tradeCount, realizedPnl: money(realized) } });
      if (tradeCount > 0) notes.push({ accountId: id, kind: "position_closed", title: "Position closed", body: `Your last trade closed.`, symbol: null, refId: null, read: r() < 0.7 });
    }

    // ---- Pro payments, refunds ----
    const payDocs: Doc[] = [];
    const payMeta: Array<{ i: number; paidAt: number | null; days: number; coupon: boolean }> = [];
    const buyers = new Set<number>();
    for (let k = 0; k < 40; k++) {
      let i = Math.floor(Math.pow(r(), 0.7) * N);
      if (buyers.has(i) && r() < 0.7) i = Math.floor(r() * N);
      buyers.add(i);
      const p = plans[i]!;
      const plan = r() < 0.7 ? DEFAULT_PLANS[0]! : DEFAULT_PLANS[1]!;
      const createdAt = Math.floor(p.createdAt + r() * (p.lastSeenAt - p.createdAt));
      const useCoupon = coupon !== null && plan.code === "year" && r() < 0.35;
      const amount = useCoupon ? plan.priceInr - Math.floor(plan.priceInr * 0.25) : plan.priceInr;
      const paidAt = createdAt + Math.floor(30_000 + r() * 120_000);
      const suffix = `${k.toString(36)}${Math.floor(r() * 1e9).toString(36)}`.toUpperCase();
      payDocs.push({
        accountId: ids[i]!,
        plan: plan.code,
        amount,
        currency: "INR",
        orderId: `order_SEED${suffix}`,
        status: "paid",
        paymentId: `pay_SEED${suffix}`,
        method: pick(METHODS),
        paidAt,
        createdAt,
        days: plan.durationDays,
        listAmount: plan.priceInr,
        fee: Math.round(amount * 0.02),
        tax: Math.round(amount * 0.02 * 0.18),
        ...(useCoupon ? { couponId: coupon } : {}),
      });
      payMeta.push({ i, paidAt, days: plan.durationDays, coupon: useCoupon });
    }
    // A few abandoned and failed checkouts.
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(r() * N);
      const p = plans[i]!;
      const createdAt = Math.floor(p.createdAt + r() * (p.lastSeenAt - p.createdAt));
      const failed = k % 2 === 0;
      const suffix = `X${k}${Math.floor(r() * 1e9).toString(36)}`.toUpperCase();
      payDocs.push({
        accountId: ids[i]!,
        plan: "month",
        amount: 19_900,
        currency: "INR",
        orderId: `order_SEED${suffix}`,
        status: failed ? "failed" : "created",
        paymentId: failed ? `pay_SEED${suffix}` : null,
        method: failed ? "card" : null,
        paidAt: null,
        createdAt,
        days: 30,
        listAmount: 19_900,
      });
      payMeta.push({ i, paidAt: null, days: 30, coupon: false });
    }
    const order = payDocs.map((d, k) => ({ d, m: payMeta[k]! })).sort((a, b) => (a.d.createdAt as number) - (b.d.createdAt as number));
    const payIds: Id<"payments">[] = await ctx.runMutation(internal.admin.seed.insertPayments, { docs: order.map((o) => o.d) });
    // Pro expiry and first payment per buyer, in time order.
    const proUntil = new Map<number, number>();
    const firstPaid = new Map<number, number>();
    const redemptions: Doc[] = [];
    order.forEach(({ d, m }, k) => {
      if (m.paidAt === null) return;
      proUntil.set(m.i, Math.max(proUntil.get(m.i) ?? 0, m.paidAt) + m.days * DAY_MS);
      if (!firstPaid.has(m.i)) firstPaid.set(m.i, m.paidAt);
      activity.push({ kind: "pro_purchase", accountId: ids[m.i]!, text: `${maskPhone(plans[m.i]!.phone)} bought Pro · ${m.days >= 360 ? "12 months" : "30 days"} · ₹${((d.amount as number) / 100).toLocaleString("en-IN")}`, refId: payIds[k]!, at: m.paidAt });
      notes.push({ accountId: ids[m.i]!, kind: "pro_activated", title: "XN Markets Pro is active", body: "Payment received.", symbol: null, refId: d.paymentId, read: true, route: "/pro" });
      if (m.coupon && coupon) redemptions.push({ couponId: coupon, accountId: ids[m.i]!, paymentId: payIds[k]!, discount: (d.listAmount as number) - (d.amount as number) });
    });
    // Refunds: one full with revoke, one partial keeping Pro, one full keeping Pro.
    const paidIdx = order.map((o, k) => ({ o, k })).filter(({ o }) => o.m.paidAt !== null);
    const refundDocs: Doc[] = [];
    const refundPlan: Array<{ pick: number; full: boolean; revoke: boolean }> = [
      { pick: 3, full: true, revoke: true },
      { pick: 11, full: false, revoke: false },
      { pick: 23, full: true, revoke: false },
    ];
    const payPatches: Array<{ id: Id<"payments">; patch: Doc }> = [];
    for (const rp of refundPlan) {
      const { o, k } = paidIdx[rp.pick % paidIdx.length]!;
      const amt = rp.full ? (o.d.amount as number) : Math.round((o.d.amount as number) / 2);
      const at = (o.m.paidAt as number) + 2 * DAY_MS;
      refundDocs.push({
        paymentId: payIds[k]!,
        accountId: ids[o.m.i]!,
        razorpayRefundId: `rfnd_SEED${k}${Math.floor(r() * 1e6).toString(36).toUpperCase()}`,
        amount: amt,
        status: "processed",
        reason: rp.revoke ? "Bought by mistake; Pro revoked" : rp.full ? "Duplicate purchase" : "Goodwill partial refund after app outage",
        proAction: rp.revoke ? "revoke" : "keep",
        daysRevoked: rp.revoke ? o.m.days : 0,
        adminId: st.ownerId,
        createdAt: at,
        processedAt: at + 3600_000,
        idempotencyKey: `seed-refund-${k}`,
        error: null,
      });
      payPatches.push({ id: payIds[k]!, patch: { amountRefunded: amt, status: rp.full ? "refunded" : "partially_refunded", daysRevoked: rp.revoke ? o.m.days : 0 } });
      if (rp.revoke) proUntil.set(o.m.i, Math.max(at, (proUntil.get(o.m.i) ?? at) - o.m.days * DAY_MS));
      activity.push({ kind: "refund", accountId: ids[o.m.i]!, text: `${maskPhone(plans[o.m.i]!.phone)} refunded · ₹${(amt / 100).toLocaleString("en-IN")}`, refId: payIds[k]!, at });
    }
    await ctx.runMutation(internal.admin.seed.insertRefunds, { docs: refundDocs });
    for (const pp of payPatches) await ctx.runMutation(internal.admin.seed.patchPayment, pp);
    if (coupon && redemptions.length) {
      await ctx.runMutation(internal.admin.seed.insertMany, { table: "couponRedemptions", docs: redemptions });
      await ctx.runMutation(internal.admin.seed.bumpCoupon, { couponId: coupon, n: redemptions.length });
    }
    for (const [i, until] of proUntil) {
      const pt = patches[i]!;
      pt.patch.proUntil = until;
      pt.patch.firstPaidAt = firstPaid.get(i);
    }

    // ---- admin history: blocks, courtesy Pro, virtual adjustments ----
    const audits: Doc[] = [];
    const who = { adminId: st.ownerId, adminEmail: st.ownerEmail ?? "seed@protrade.dev", adminRole: st.ownerId ? "owner" : "system" };
    for (const i of [7, 41, 88].map((x) => x % N)) {
      patches[i]!.patch.status = "BLOCKED";
      audits.push({ ...who, action: "account.block", targetType: "account", targetId: ids[i]!, before: { status: "ACTIVE" }, after: { status: "BLOCKED" }, reason: "Abusive messages to support (seed)" });
      activity.push({ kind: "block", accountId: ids[i]!, text: `${maskPhone(plans[i]!.phone)} was blocked · #${plans[i]!.number}`, refId: null, at: now - Math.floor(r() * 5 * DAY_MS) });
    }
    for (const i of [12, 64].map((x) => x % N)) {
      const until = Math.max(now, proUntil.get(i) ?? 0) + 14 * DAY_MS;
      patches[i]!.patch.proUntil = until;
      audits.push({ ...who, action: "pro.grant", targetType: "account", targetId: ids[i]!, before: { proUntil: proUntil.get(i) ?? null }, after: { proUntil: until, days: 14 }, reason: "Compensation for delayed prices (seed)" });
      activity.push({ kind: "pro_grant", accountId: ids[i]!, text: `${maskPhone(plans[i]!.phone)} got 14 days of Pro from support`, refId: null, at: now - Math.floor(r() * 3 * DAY_MS) });
    }
    for (const i of [5, 19, 150].map((x) => x % N)) {
      const pt = patches[i]!;
      const before = String(pt.patch.balance);
      const after = money(dec(before).plus(2500));
      pt.patch.balance = after;
      ledger.push({ accountId: ids[i]!, type: "ADMIN_ADJUSTMENT", amount: "2500.00", balanceAfter: after, refId: null, note: "Virtual adjustment by support: restore after mistaken reset (seed)", at: now - 3600_000 });
      audits.push({ ...who, action: "account.adjust_balance", targetType: "account", targetId: ids[i]!, before: { balanceVirtualUsd: before }, after: { balanceVirtualUsd: after, adjustmentVirtualUsd: "2500.00" }, reason: "Restore after mistaken reset (seed)" });
    }
    audits.push({ ...who, action: "plan.update", targetType: "plan", targetId: "year", before: { badge: null }, after: { badge: "Save 37%" }, reason: "Launch pricing (seed)" });
    audits.push({ ...who, action: "symbol.update", targetType: "symbol", targetId: "XAUUSD", before: { spreadMarkupPoints: null }, after: { spreadMarkupPoints: 12 }, reason: "Wider gold spread during news (seed)" });
    audits.push({ ...who, action: "legal.publish", targetType: "legal", targetId: "privacy", before: { version: 0 }, after: { version: 1 }, reason: "Initial publish (seed)" });

    for (let k = 0; k < patches.length; k += 50) await ctx.runMutation(internal.admin.seed.patchAccounts, { patches: patches.slice(k, k + 50) });

    // ---- support tickets ----
    const subjects: Array<[string, string, string]> = [
      ["pro", "Paid for Pro but it still shows locked", "I paid ₹199 by UPI 10 minutes ago and Performance is still locked."],
      ["trading", "Gold order rejected: prices delayed", "My XAUUSD buy keeps saying prices delayed. Is the market closed?"],
      ["account", "Can I change my phone number?", "I'm switching SIMs next month. How do I keep my account?"],
      ["bug", "Chart goes blank on 4H", "When I switch to 4H on BTCUSD the chart is empty for a few seconds."],
      ["feedback", "Please add silver", "Would love XAGUSD to practise on."],
    ];
    const tickets = subjects.map(([category, subject, body], k) => {
      const i = (k * 37 + 3) % N;
      const createdAt = now - Math.floor((k === 0 ? 30 : k * 26 + 2) * 3600_000);
      const status = k < 2 ? "open" : k < 4 ? "pending" : "resolved";
      activity.push({ kind: "ticket", accountId: ids[i]!, text: `${maskPhone(plans[i]!.phone)} opened a ticket · ${subject}`, refId: null, at: createdAt });
      const messages: Doc[] = [{ from: "user", adminId: null, body, createdAt }];
      if (status !== "open") messages.push({ from: "admin", adminId: st.ownerId, body: "Thanks for writing in. We've looked into this and replied with the details.", createdAt: createdAt + 3 * 3600_000 });
      return {
        ticket: {
          accountId: ids[i]!,
          category,
          subject,
          status,
          assigneeId: status === "open" ? null : st.ownerId,
          priority: category === "pro" ? "high" : k === 3 ? "low" : "normal",
          createdAt,
          updatedAt: messages.at(-1)!.createdAt as number,
          firstResponseAt: status === "open" ? null : createdAt + 3 * 3600_000,
          awaitingAdmin: status === "open",
        },
        messages,
      };
    });
    await ctx.runMutation(internal.admin.seed.insertTickets, { tickets });

    // ---- announcements, webhooks ----
    await ctx.runMutation(internal.admin.seed.insertMany, {
      table: "announcements",
      docs: [
        { title: "Diwali offer on Pro", body: "25% off the 12-month pass with code DIWALI25.", ctaLabel: "See Pro", ctaRoute: "/pro", audience: "non_pro", startsAt: now - DAY_MS, endsAt: now + 20 * DAY_MS, active: true, createdBy: st.ownerId },
        { title: "Scheduled maintenance", body: "Prices pause for 10 minutes on Sunday 02:00 IST while we upgrade servers.", ctaLabel: null, ctaRoute: null, audience: "all", startsAt: now - 2 * DAY_MS, endsAt: now + 5 * DAY_MS, active: false, createdBy: st.ownerId },
      ],
    });
    const hooks: Doc[] = order
      .filter((o) => o.m.paidAt !== null)
      .slice(-12)
      .map((o) => ({
        event: "payment.captured",
        signatureValid: true,
        orderId: o.d.orderId,
        paymentId: o.d.paymentId,
        refundId: null,
        result: "already active",
        payload: JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: o.d.paymentId, order_id: o.d.orderId, amount: o.d.amount, currency: "INR", status: "captured", method: o.d.method, card: "[removed]" } } } }),
      }));
    hooks.push({ event: "payment.captured", signatureValid: false, orderId: null, paymentId: null, refundId: null, result: "rejected: invalid signature", payload: "{}" });
    await ctx.runMutation(internal.admin.seed.insertMany, { table: "webhookEvents", docs: hooks });

    // ---- bulk inserts, in time order ----
    const byAt = (key: string) => (a: Doc, b: Doc) => (a[key] as number) - (b[key] as number);
    trades.sort(byAt("closedAt"));
    ledger.sort(byAt("at"));
    risk.sort(byAt("at"));
    activity.sort(byAt("at"));
    const chunks: Array<[BulkTable, Doc[]]> = [
      ["trades", trades],
      ["ledger", ledger],
      ["activeDays", active],
      ["riskEvents", risk],
      ["positions", positions],
      ["notifications", notes],
      ["activity", activity],
      ["adminAudit", audits],
    ];
    for (const [table, docs] of chunks) {
      for (let k = 0; k < docs.length; k += 400) await ctx.runMutation(internal.admin.seed.insertMany, { table, docs: docs.slice(k, k + 400) });
    }
    const days: number = await ctx.runAction(internal.admin.stats.backfill, { days: 61 });
    return `Seeded ${N} users, ${trades.length} trades, ${ledger.length} ledger rows, ${positions.length} open positions, ${payDocs.length} payments, ${refundDocs.length} refunds, ${tickets.length} tickets; backfilled ${days} days of stats.`;
  },
});

type BulkTable = "trades" | "ledger" | "activeDays" | "riskEvents" | "positions" | "notifications" | "activity" | "adminAudit";

export const patchPayment = internalMutation({
  args: { id: v.id("payments"), patch: v.any() },
  returns: v.null(),
  handler: async (ctx, { id, patch }) => {
    await ctx.db.patch(id, patch);
    return null;
  },
});
