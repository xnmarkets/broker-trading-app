import { v } from "convex/values";
import { dec, getSpec, toUsd } from "@protrade/shared";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { DEPOSIT_PLAN, isPersonAccount, usersByProUntil } from "../lib/aggregates";
import { DAY_MS, istDay, istDayStart } from "../lib/ids";
import { readBoard } from "../lib/market";

// The `dailyStats` roll-up: one row per IST day, so dashboard charts never scan raw tables. A
// cron recomputes today every 15 minutes and finalises yesterday at 00:05 IST; `backfill` fills
// history once. Each source is read page by page from an action, so a busy day can't hit a
// transaction limit.

const PAGE = 1000;
const cursorV = v.union(v.string(), v.null());
const pageOut = <T extends Record<string, ReturnType<typeof v.number>>>(fields: T) =>
  v.object({ ...fields, isDone: v.boolean(), cursor: v.string() });

export const signupsPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV },
  returns: pageOut({ count: v.number() }),
  handler: async (ctx, { from, to, cursor }) => {
    const r = await ctx.db.query("accounts").withIndex("by_createdAt", (q) => q.gte("createdAt", from).lt("createdAt", to)).paginate({ numItems: PAGE, cursor });
    // A sign-up is a person, not a wallet: one row stands for each person. `isPersonAccount` is
    // the same rule the user aggregates index on, so the roll-up and the live totals agree.
    const people = r.page.filter(isPersonAccount);
    return { count: people.length, isDone: r.isDone, cursor: r.continueCursor };
  },
});

export const activePage = internalQuery({
  args: { fromDay: v.string(), toDay: v.string(), cursor: cursorV },
  returns: v.object({ accounts: v.array(v.object({ person: v.string(), day: v.string() })), isDone: v.boolean(), cursor: v.string() }),
  handler: async (ctx, { fromDay, toDay, cursor }) => {
    const r = await ctx.db.query("activeDays").withIndex("by_day", (q) => q.gte("day", fromDay).lte("day", toDay)).paginate({ numItems: PAGE, cursor });
    // One person owns several wallets (trading, fiat, demo); count the person, like "total users" does.
    const accounts = [];
    for (const a of r.page) {
      const acc = await ctx.db.get(a.accountId);
      accounts.push({ person: acc?.owner ?? a.accountId, day: a.day });
    }
    return { accounts, isDone: r.isDone, cursor: r.continueCursor };
  },
});

/**
 * Orders placed = positions opened that day (closed since, or still open) plus pending orders
 * placed that day that are still waiting. `source` walks the three tables in turn.
 */
export const ordersPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV, source: v.union(v.literal("trades"), v.literal("positions"), v.literal("orders")) },
  returns: pageOut({ count: v.number() }),
  handler: async (ctx, { from, to, cursor, source }) => {
    const opts = { numItems: PAGE, cursor };
    const r =
      source === "trades"
        ? await ctx.db.query("trades").withIndex("by_openedAt", (q) => q.gte("openedAt", from).lt("openedAt", to)).paginate(opts)
        : source === "positions"
          ? await ctx.db.query("positions").withIndex("by_openedAt", (q) => q.gte("openedAt", from).lt("openedAt", to)).paginate(opts)
          : await ctx.db.query("orders").withIndex("by_createdAt", (q) => q.gte("createdAt", from).lt("createdAt", to)).paginate(opts);
    return { count: r.page.length, isDone: r.isDone, cursor: r.continueCursor };
  },
});

export const tradesPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV },
  returns: v.object({ count: v.number(), lots: v.number(), notional: v.number(), bySymbol: v.record(v.string(), v.number()), isDone: v.boolean(), cursor: v.string() }),
  handler: async (ctx, { from, to, cursor }) => {
    const r = await ctx.db.query("trades").withIndex("by_closedAt", (q) => q.gte("closedAt", from).lt("closedAt", to)).paginate({ numItems: PAGE, cursor });
    const board = await readBoard(ctx);
    const rates = (s: string) => {
      const q = board.quotes[s];
      return q ? { bid: q.bid, ask: q.ask } : undefined;
    };
    let lots = dec(0);
    let notional = dec(0);
    const bySymbol: Record<string, number> = {};
    for (const t of r.page) {
      lots = lots.plus(t.lots);
      bySymbol[t.symbol] = (bySymbol[t.symbol] ?? 0) + Number(t.lots);
      const spec = getSpec(t.symbol);
      if (!spec) continue;
      try {
        notional = notional.plus(toUsd(dec(t.lots).mul(spec.contractSize).mul(t.closePrice), spec.quote, rates));
      } catch {
        // No conversion rate on the board: leave this trade's notional out.
      }
    }
    return { count: r.page.length, lots: lots.toNumber(), notional: Math.round(notional.toNumber()), bySymbol, isDone: r.isDone, cursor: r.continueCursor };
  },
});

export const paymentsPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV },
  returns: v.object({
    count: v.number(),
    revenue: v.number(),
    fees: v.number(),
    tax: v.number(),
    renewals: v.number(),
    byPlan: v.record(v.string(), v.number()),
    purchasesByPlan: v.record(v.string(), v.number()),
    byMethod: v.record(v.string(), v.number()),
    byCoupon: v.record(v.string(), v.number()),
    isDone: v.boolean(),
    cursor: v.string(),
  }),
  handler: async (ctx, { from, to, cursor }) => {
    const r = await ctx.db.query("payments").withIndex("by_paidAt", (q) => q.gte("paidAt", from).lt("paidAt", to)).paginate({ numItems: PAGE, cursor });
    const out = { count: 0, revenue: 0, fees: 0, tax: 0, renewals: 0, byPlan: {} as Record<string, number>, purchasesByPlan: {} as Record<string, number>, byMethod: {} as Record<string, number>, byCoupon: {} as Record<string, number> };
    for (const p of r.page) {
      if (p.plan === DEPOSIT_PLAN) continue; // deposits are funds held, not Pro revenue
      out.count++;
      out.revenue += p.amount;
      out.fees += p.fee ?? 0;
      out.tax += p.tax ?? 0;
      out.byPlan[p.plan] = (out.byPlan[p.plan] ?? 0) + p.amount;
      out.purchasesByPlan[p.plan] = (out.purchasesByPlan[p.plan] ?? 0) + 1;
      const m = p.method ?? "other";
      out.byMethod[m] = (out.byMethod[m] ?? 0) + p.amount;
      if (p.couponId) {
        const c = await ctx.db.get(p.couponId);
        const code = c?.code ?? "coupon";
        out.byCoupon[code] = (out.byCoupon[code] ?? 0) + p.amount;
      }
      const acc = await ctx.db.get(p.accountId);
      if (acc?.firstPaidAt !== undefined && p.paidAt !== null && acc.firstPaidAt < p.paidAt) out.renewals++;
    }
    return { ...out, isDone: r.isDone, cursor: r.continueCursor };
  },
});

export const refundsPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV },
  returns: pageOut({ amount: v.number() }),
  handler: async (ctx, { from, to, cursor }) => {
    const r = await ctx.db.query("refunds").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lt("_creationTime", to)).paginate({ numItems: PAGE, cursor });
    return { amount: r.page.filter((x) => x.status !== "failed").reduce((s, x) => s + x.amount, 0), isDone: r.isDone, cursor: r.continueCursor };
  },
});

export const riskPage = internalQuery({
  args: { from: v.number(), to: v.number(), cursor: cursorV },
  returns: pageOut({ marginCalls: v.number(), stopOuts: v.number() }),
  handler: async (ctx, { from, to, cursor }) => {
    const r = await ctx.db.query("riskEvents").withIndex("by_at", (q) => q.gte("at", from).lt("at", to)).paginate({ numItems: PAGE, cursor });
    return {
      marginCalls: r.page.filter((x) => x.kind === "margin_call").length,
      stopOuts: r.page.filter((x) => x.kind === "stop_out").length,
      isDone: r.isDone,
      cursor: r.continueCursor,
    };
  },
});

export const snapshot = internalQuery({
  args: { at: v.number(), cursor: cursorV },
  returns: v.object({ proActive: v.number(), openPositions: v.number(), isDone: v.boolean(), cursor: v.string() }),
  handler: async (ctx, { at, cursor }) => {
    const r = await ctx.db.query("positions").paginate({ numItems: PAGE, cursor });
    const proActive = cursor === null ? await usersByProUntil.count(ctx, { bounds: { lower: { key: at, inclusive: false } } }) : 0;
    return { proActive, openPositions: r.page.length, isDone: r.isDone, cursor: r.continueCursor };
  },
});

const add = (a: Record<string, number>, b: Record<string, number>) => {
  for (const [k, n] of Object.entries(b)) a[k] = (a[k] ?? 0) + n;
};

/** Recomputes one IST day ("2026-10-14"). */
export const rollupDay = internalAction({
  args: { day: v.string() },
  returns: v.null(),
  handler: async (ctx, { day }) => {
    const from = istDayStart(day);
    const to = from + DAY_MS;
    const today = istDay(Date.now());
    const row = {
      day,
      signups: 0,
      dau: 0,
      mau: 0,
      ordersPlaced: 0,
      tradesClosed: 0,
      volumeLots: 0,
      notionalUsd: 0,
      proPurchases: 0,
      revenue: 0,
      refunds: 0,
      proActive: 0,
      marginCalls: 0,
      stopOuts: 0,
      openPositions: 0,
      revenueByPlan: {} as Record<string, number>,
      purchasesByPlan: {} as Record<string, number>,
      revenueByMethod: {} as Record<string, number>,
      revenueByCoupon: {} as Record<string, number>,
      fees: 0,
      tax: 0,
      lotsBySymbol: {} as Record<string, number>,
      renewals: 0,
      computedAt: Date.now(),
    };
    let c: string | null = null;
    do {
      const p: { count: number; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.signupsPage, { from, to, cursor: c });
      row.signups += p.count;
      c = p.isDone ? null : p.cursor;
    } while (c);
    // DAU = accounts active today; MAU = distinct accounts active in the 30 days ending today.
    const monthStart = istDay(from - 29 * DAY_MS);
    const seen = new Set<string>();
    const seenToday = new Set<string>();
    do {
      const p: { accounts: Array<{ person: string; day: string }>; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.activePage, { fromDay: monthStart, toDay: day, cursor: c });
      for (const a of p.accounts) {
        seen.add(a.person);
        if (a.day === day) seenToday.add(a.person);
      }
      c = p.isDone ? null : p.cursor;
    } while (c);
    row.dau = seenToday.size;
    row.mau = seen.size;
    for (const source of ["trades", "positions", "orders"] as const) {
      do {
        const p: { count: number; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.ordersPage, { from, to, cursor: c, source });
        row.ordersPlaced += p.count;
        c = p.isDone ? null : p.cursor;
      } while (c);
    }
    do {
      const p: { count: number; lots: number; notional: number; bySymbol: Record<string, number>; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.tradesPage, { from, to, cursor: c });
      row.tradesClosed += p.count;
      row.volumeLots += p.lots;
      row.notionalUsd += p.notional;
      add(row.lotsBySymbol, p.bySymbol);
      c = p.isDone ? null : p.cursor;
    } while (c);
    do {
      const p: {
        count: number;
        revenue: number;
        fees: number;
        tax: number;
        renewals: number;
        byPlan: Record<string, number>;
        purchasesByPlan: Record<string, number>;
        byMethod: Record<string, number>;
        byCoupon: Record<string, number>;
        isDone: boolean;
        cursor: string;
      } = await ctx.runQuery(internal.admin.stats.paymentsPage, { from, to, cursor: c });
      row.proPurchases += p.count;
      row.revenue += p.revenue;
      row.fees += p.fees;
      row.tax += p.tax;
      row.renewals += p.renewals;
      add(row.revenueByPlan, p.byPlan);
      add(row.purchasesByPlan, p.purchasesByPlan);
      add(row.revenueByMethod, p.byMethod);
      add(row.revenueByCoupon, p.byCoupon);
      c = p.isDone ? null : p.cursor;
    } while (c);
    do {
      const p: { amount: number; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.refundsPage, { from, to, cursor: c });
      row.refunds += p.amount;
      c = p.isDone ? null : p.cursor;
    } while (c);
    do {
      const p: { marginCalls: number; stopOuts: number; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.riskPage, { from, to, cursor: c });
      row.marginCalls += p.marginCalls;
      row.stopOuts += p.stopOuts;
      c = p.isDone ? null : p.cursor;
    } while (c);
    // Pro active and open positions are point-in-time: measured for today, kept for past days.
    if (day === today) {
      do {
        const p: { proActive: number; openPositions: number; isDone: boolean; cursor: string } = await ctx.runQuery(internal.admin.stats.snapshot, { at: Date.now(), cursor: c });
        if (c === null) row.proActive = p.proActive;
        row.openPositions += p.openPositions;
        c = p.isDone ? null : p.cursor;
      } while (c);
    }
    row.volumeLots = Math.round(row.volumeLots * 100) / 100;
    await ctx.runMutation(internal.admin.stats.upsertDay, { row, pointInTime: day === today });
    return null;
  },
});

export const upsertDay = internalMutation({
  args: { row: v.any(), pointInTime: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { row, pointInTime }) => {
    const existing = await ctx.db.query("dailyStats").withIndex("by_day", (q) => q.eq("day", row.day)).unique();
    if (existing) {
      const keep = pointInTime ? {} : { proActive: existing.proActive, openPositions: existing.openPositions };
      await ctx.db.patch(existing._id, { ...row, ...keep });
    } else {
      if (!pointInTime) {
        // A past day computed for the first time: estimate Pro active from current expiries.
        row.proActive = await usersByProUntil.count(ctx, { bounds: { lower: { key: Date.parse(`${row.day}T18:29:59.999Z`), inclusive: false } } });
      }
      await ctx.db.insert("dailyStats", row);
    }
    return null;
  },
});

/** Cron: keep today's row fresh (every 15 minutes). */
export const rollupToday = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.runAction(internal.admin.stats.rollupDay, { day: istDay(Date.now()) });
    return null;
  },
});

/** Cron at 00:05 IST: finalise yesterday. */
export const rollupYesterday = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.runAction(internal.admin.stats.rollupDay, { day: istDay(Date.now() - DAY_MS) });
    await ctx.runAction(internal.admin.stats.rollupDay, { day: istDay(Date.now()) });
    return null;
  },
});

export const firstAccountAt = internalQuery({
  args: {},
  returns: v.union(v.number(), v.null()),
  handler: async (ctx) => {
    const first = await ctx.db.query("accounts").withIndex("by_createdAt", (q) => q.gt("createdAt", 0)).order("asc").first();
    return first?.createdAt ?? null;
  },
});

/** Fills `dailyStats` for every day since the first account, or exactly the last `days`. Run once. */
export const backfill = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.number(),
  handler: async (ctx, { days }): Promise<number> => {
    const now = Date.now();
    const first: number | null = days !== undefined ? now - days * DAY_MS : await ctx.runQuery(internal.admin.stats.firstAccountAt, {});
    if (first === null) return 0;
    const start = first;
    let n = 0;
    for (let t = istDayStart(istDay(start)); t <= now; t += DAY_MS) {
      await ctx.runAction(internal.admin.stats.rollupDay, { day: istDay(t) });
      n++;
    }
    return n;
  },
});
