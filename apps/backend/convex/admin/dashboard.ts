import { v } from "convex/values";
import { SYMBOLS, feedAlive, feedStateOf } from "@protrade/shared";
import { env, query } from "../_generated/server";
import { paidPayments, processedRefunds, usersByCreated, usersByFirstPaid, usersByProUntil, usersByStatus } from "../lib/aggregates";
import { getAppConfig } from "../lib/appConfig";
import { billingConfig } from "../lib/billing";
import { deploymentName, marketConfig } from "../lib/config";
import { DAY_MS, istDay, istDayStart } from "../lib/ids";
import { activeClients, readBoard } from "../lib/market";
import { requireAdmin } from "./lib";
import { can } from "./permissions";

// The overview (admin section 6.1). Live totals come from aggregates; everything per-day comes
// from `dailyStats`. No query here scans a table.

const range = (from: number, to: number) => ({ bounds: { lower: { key: from, inclusive: true }, upper: { key: to, inclusive: false } } });

export const kpis = query({
  args: { from: v.number(), to: v.number(), prevFrom: v.number(), prevTo: v.number() },
  returns: v.object({
    users: v.object({ total: v.number(), blocked: v.number(), signups: v.number(), prevSignups: v.number(), dau: v.number(), prevDau: v.number(), mau: v.number(), prevMau: v.number() }),
    pro: v.object({ active: v.number(), prevActive: v.union(v.number(), v.null()), payingUsers: v.number(), conversionPct: v.number() }),
    revenue: v.union(
      v.null(),
      v.object({
        today: v.object({ gross: v.number(), refunds: v.number() }),
        mtd: v.object({ gross: v.number(), refunds: v.number() }),
        allTime: v.object({ gross: v.number(), refunds: v.number() }),
        period: v.object({ gross: v.number(), refunds: v.number(), purchases: v.number() }),
        prevPeriod: v.object({ gross: v.number(), refunds: v.number(), purchases: v.number() }),
        arppu: v.number(),
      }),
    ),
    trading: v.object({
      ordersPlaced: v.number(),
      prevOrdersPlaced: v.number(),
      tradesClosed: v.number(),
      prevTradesClosed: v.number(),
      volumeLots: v.number(),
      prevVolumeLots: v.number(),
      notionalUsd: v.number(),
      prevNotionalUsd: v.number(),
      openPositions: v.number(),
    }),
    risk: v.object({ marginCalls: v.number(), prevMarginCalls: v.number(), stopOuts: v.number(), prevStopOuts: v.number() }),
    statsUpdatedAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, { from, to, prevFrom, prevTo }) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const now = Date.now();
    const [total, signups, prevSignups] = await usersByCreated.countBatch(ctx, [{}, range(from, to), range(prevFrom, prevTo)]);
    const blocked = await usersByStatus.count(ctx, { bounds: { lower: { key: "BLOCKED", inclusive: true }, upper: { key: "BLOCKED", inclusive: true } } });
    const proActive = await usersByProUntil.count(ctx, { bounds: { lower: { key: now, inclusive: false } } });
    const paying = await usersByFirstPaid.count(ctx, { bounds: { lower: { key: 0, inclusive: false } } });

    const days = await ctx.db
      .query("dailyStats")
      .withIndex("by_day", (q) => q.gte("day", istDay(prevFrom)).lte("day", istDay(to - 1)))
      .take(800);
    const inRange = (d: string, a: number, b: number) => d >= istDay(a) && d <= istDay(b - 1);
    const sum = (a: number, b: number, f: (r: (typeof days)[number]) => number) => days.filter((r) => inRange(r.day, a, b)).reduce((s, r) => s + f(r), 0);
    const last = (a: number, b: number) => days.filter((r) => inRange(r.day, a, b)).at(-1);
    const today = days.find((r) => r.day === istDay(now));
    const lastCur = last(from, to);
    const lastPrev = last(prevFrom, prevTo);

    let revenue = null;
    if (can(me.role, "payments.view")) {
      const dayStart = istDayStart(istDay(now));
      const monthStart = istDayStart(`${istDay(now).slice(0, 8)}01`);
      const [gToday, gMtd, gAll, gPeriod, gPrev] = await paidPayments.sumBatch(ctx, [range(dayStart, now + 1), range(monthStart, now + 1), {}, range(from, to), range(prevFrom, prevTo)]);
      const [rToday, rMtd, rAll, rPeriod, rPrev] = await processedRefunds.sumBatch(ctx, [range(dayStart, now + 1), range(monthStart, now + 1), {}, range(from, to), range(prevFrom, prevTo)]);
      const [nPeriod, nPrev] = await paidPayments.countBatch(ctx, [range(from, to), range(prevFrom, prevTo)]);
      revenue = {
        today: { gross: gToday!, refunds: rToday! },
        mtd: { gross: gMtd!, refunds: rMtd! },
        allTime: { gross: gAll!, refunds: rAll! },
        period: { gross: gPeriod!, refunds: rPeriod!, purchases: nPeriod! },
        prevPeriod: { gross: gPrev!, refunds: rPrev!, purchases: nPrev! },
        arppu: paying > 0 ? Math.round((gAll! - rAll!) / paying) : 0,
      };
    }
    return {
      users: {
        total: total!,
        blocked,
        signups: signups!,
        prevSignups: prevSignups!,
        dau: today?.dau ?? lastCur?.dau ?? 0,
        prevDau: lastPrev?.dau ?? 0,
        mau: today?.mau ?? lastCur?.mau ?? 0,
        prevMau: lastPrev?.mau ?? 0,
      },
      pro: { active: proActive, prevActive: lastPrev?.proActive ?? null, payingUsers: paying, conversionPct: total ? Math.round((paying / total!) * 1000) / 10 : 0 },
      revenue,
      trading: {
        ordersPlaced: sum(from, to, (r) => r.ordersPlaced),
        prevOrdersPlaced: sum(prevFrom, prevTo, (r) => r.ordersPlaced),
        tradesClosed: sum(from, to, (r) => r.tradesClosed),
        prevTradesClosed: sum(prevFrom, prevTo, (r) => r.tradesClosed),
        volumeLots: Math.round(sum(from, to, (r) => r.volumeLots) * 100) / 100,
        prevVolumeLots: Math.round(sum(prevFrom, prevTo, (r) => r.volumeLots) * 100) / 100,
        notionalUsd: sum(from, to, (r) => r.notionalUsd),
        prevNotionalUsd: sum(prevFrom, prevTo, (r) => r.notionalUsd),
        openPositions: today?.openPositions ?? 0,
      },
      risk: {
        marginCalls: sum(from, to, (r) => r.marginCalls),
        prevMarginCalls: sum(prevFrom, prevTo, (r) => r.marginCalls),
        stopOuts: sum(from, to, (r) => r.stopOuts),
        prevStopOuts: sum(prevFrom, prevTo, (r) => r.stopOuts),
      },
      statsUpdatedAt: today?.computedAt ?? null,
    };
  },
});

const dayV = v.object({
  day: v.string(),
  signups: v.number(),
  dau: v.number(),
  mau: v.number(),
  ordersPlaced: v.number(),
  tradesClosed: v.number(),
  volumeLots: v.number(),
  notionalUsd: v.number(),
  proPurchases: v.number(),
  revenue: v.number(),
  refunds: v.number(),
  proActive: v.number(),
  marginCalls: v.number(),
  stopOuts: v.number(),
  revenueByPlan: v.record(v.string(), v.number()),
  purchasesByPlan: v.record(v.string(), v.number()),
  revenueByMethod: v.record(v.string(), v.number()),
  revenueByCoupon: v.record(v.string(), v.number()),
  fees: v.number(),
  tax: v.number(),
  lotsBySymbol: v.record(v.string(), v.number()),
  renewals: v.number(),
});

/** Daily rows for charts and sparklines (revenue fields zeroed for roles without payments access). */
export const series = query({
  args: { fromDay: v.string(), toDay: v.string() },
  returns: v.array(dayV),
  handler: async (ctx, { fromDay, toDay }) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const money = can(me.role, "payments.view");
    const rows = await ctx.db.query("dailyStats").withIndex("by_day", (q) => q.gte("day", fromDay).lte("day", toDay)).take(800);
    return rows.map(({ _id, _creationTime, computedAt: _c, openPositions: _o, ...r }) =>
      money ? r : { ...r, revenue: 0, refunds: 0, fees: 0, tax: 0, revenueByPlan: {}, revenueByMethod: {}, revenueByCoupon: {} },
    );
  },
});

export const activity = query({
  args: {},
  returns: v.array(v.object({ id: v.id("activity"), kind: v.string(), text: v.string(), accountId: v.union(v.id("accounts"), v.null()), refId: v.union(v.string(), v.null()), at: v.number() })),
  handler: async (ctx) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const money = can(me.role, "payments.view");
    const rows = await ctx.db.query("activity").order("desc").take(40);
    return rows
      .filter((a) => money || (a.kind !== "pro_purchase" && a.kind !== "deposit" && a.kind !== "refund"))
      .map((a) => ({ id: a._id, kind: a.kind, text: a.text, accountId: a.accountId, refId: a.refId, at: a.at ?? Math.floor(a._creationTime) }));
  },
});

const alertV = v.object({
  key: v.string(),
  severity: v.union(v.literal("critical"), v.literal("warning"), v.literal("info")),
  title: v.string(),
  detail: v.string(),
  href: v.string(),
  at: v.union(v.number(), v.null()),
  alertId: v.union(v.id("alerts"), v.null()),
});

/** Stored alerts (payments, webhooks, refunds) plus live checks (feed, AllTick quota, old tickets). */
export const alerts = query({
  args: {},
  returns: v.array(alertV),
  handler: async (ctx) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const now = Date.now();
    const out: Array<typeof alertV.type> = [];
    if (can(me.role, "payments.view")) {
      const stored = await ctx.db.query("alerts").withIndex("by_resolved", (q) => q.eq("resolvedAt", null)).order("desc").take(50);
      for (const a of stored) {
        const href = a.refType === "payment" ? `/payments/${a.refId}` : a.refType === "webhook" ? `/payments/webhooks?event=${a.refId}` : a.refType === "refund" ? `/payments?search=${a.refId}` : "/payments";
        const titles: Record<string, string> = {
          payment_not_activated: "Paid at Razorpay, Pro not activated",
          webhook_invalid_signature: "Webhook with an invalid signature",
          feed_simulated_on_prod: "Price feed not configured — trading is halted",
          refund_failed: "Refund failed",
          webhook_error: "Webhook processing error",
        };
        out.push({ key: a._id, severity: a.kind === "webhook_invalid_signature" ? "warning" : "critical", title: titles[a.kind] ?? a.kind, detail: a.message, href, at: Math.floor(a._creationTime), alertId: a._id });
      }
    }
    const board = await readBoard(ctx);
    const clients = await activeClients(ctx, now);
    const cfg = marketConfig();
    if (clients.length > 0) {
      const alive = feedAlive(board.feed, now);
      const stale = SYMBOLS.filter((s) => cfg.symbols.includes(s.symbol) && board.live[s.symbol] !== undefined && feedStateOf(s, board, now) === "stale");
      if (!alive || !board.feed.connected) {
        out.push({ key: "feed-down", severity: "critical", title: "Price feed is down", detail: `${clients.length} app${clients.length === 1 ? "" : "s"} open, but the feed isn't ${alive ? "connected" : "running"}.`, href: "/markets?tab=feed", at: board.feed.heartbeatAt || null, alertId: null });
      } else if (stale.length > 0) {
        out.push({ key: "feed-stale", severity: "warning", title: "Stale prices", detail: `${stale.map((s) => s.symbol).join(", ")} stopped ticking while users are online.`, href: "/markets?tab=feed", at: null, alertId: null });
      }
    }
    if (cfg.provider === "alltick") {
      const gate = await ctx.db.query("kv").withIndex("by_key", (q) => q.eq("key", "alltick-rest")).unique();
      const day = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
      const used = gate?.day === day ? gate.count : 0;
      if (used > cfg.restDailyLimit * 0.8) {
        out.push({ key: "alltick-quota", severity: "warning", title: "AllTick REST quota above 80%", detail: `${used} of ${cfg.restDailyLimit} calls used today (resets 00:00 UTC+8).`, href: "/markets?tab=feed", at: null, alertId: null });
      }
    }
    if (can(me.role, "support.inbox")) {
      const old = await ctx.db
        .query("supportTickets")
        .withIndex("by_status_created", (q) => q.eq("status", "open").lt("createdAt", now - DAY_MS))
        .take(100);
      if (old.length > 0) {
        out.push({ key: "tickets-old", severity: "warning", title: `${old.length}${old.length === 100 ? "+" : ""} open ticket${old.length === 1 ? "" : "s"} older than 24 h`, detail: `Oldest: ${old[0]!.subject}`, href: "/support?status=open", at: old[0]!.createdAt, alertId: null });
      }
    }
    return out;
  },
});

export const system = query({
  args: {},
  returns: v.object({
    provider: v.string(),
    plan: v.string(),
    connected: v.boolean(),
    running: v.boolean(),
    liveSymbols: v.number(),
    maxLive: v.union(v.number(), v.null()),
    lastTickAt: v.union(v.number(), v.null()),
    restCallsToday: v.union(v.number(), v.null()),
    restDailyLimit: v.union(v.number(), v.null()),
    razorpayMode: v.union(v.literal("test"), v.literal("live"), v.literal("off")),
    deployment: v.string(),
    minAppVersion: v.string(),
    clientsOnline: v.number(),
    maintenance: v.boolean(),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const now = Date.now();
    const cfg = marketConfig();
    const board = await readBoard(ctx);
    const gate = await ctx.db.query("kv").withIndex("by_key", (q) => q.eq("key", "alltick-rest")).unique();
    const day = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
    const live = Object.keys(board.live);
    const ticks = live.map((s) => board.quotes[s]?.at ?? 0).filter((x) => x > 0);
    const rzp = billingConfig();
    const app = await getAppConfig(ctx);
    return {
      provider: cfg.provider,
      plan: cfg.plan,
      connected: board.feed.connected,
      running: feedAlive(board.feed, now) && board.feed.runnerId !== null,
      liveSymbols: live.length,
      maxLive: cfg.maxLive,
      lastTickAt: ticks.length ? Math.max(...ticks) : null,
      restCallsToday: cfg.provider === "alltick" ? (gate?.day === day ? gate.count : 0) : null,
      restDailyLimit: cfg.provider === "alltick" ? cfg.restDailyLimit : null,
      razorpayMode: !rzp.enabled ? ("off" as const) : rzp.testMode ? ("test" as const) : ("live" as const),
      deployment: deploymentName(),
      minAppVersion: app.minAppVersion,
      clientsOnline: (await activeClients(ctx, now)).length,
      maintenance: app.maintenance.on,
    };
  },
});
