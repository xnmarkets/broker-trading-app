import { paginationOptsValidator, type PaginationResult } from "convex/server";
import { v } from "convex/values";
import { closePriceFor, dec, MAX_TRADING_WALLETS, money, type CustomSpread } from "@protrade/shared";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { patchAccount } from "../lib/aggregates";
import { patchOwned } from "../lib/owner";
import { getAppConfig } from "../lib/appConfig";
import { extendPro, formatDay } from "../lib/billing";
import {
  cancelOrder as cancelOrderTx,
  closeInTx,
  ledger,
  notify,
  ordersOf,
  positionsOf,
  typeOf,
  resetAccount,
  setLeverage as setLeverageTx,
} from "../lib/engine";
import { clerkIdOf, DAY_MS, maskPhone } from "../lib/ids";
import { rateLimiter } from "../lib/limits";
import { kycStateOf } from "../lib/kyc";
import { loadMarket, loadPricing, type Pricing } from "../lib/market";
import { customSpreadV } from "../lib/shape";
import { accountType, closeReason, kycStatus, ledgerType, notificationKind, cryptoPayoutV, paymentStatus, payoutAccountV, pendingType, side, walletKind, withdrawalStatus } from "../schema";
import { MAX_PAYOUT_ACCOUNTS } from "../payouts";
import { accountOr404, audit, checkAdjustLimit, checkProDaysLimit, clientLookup, invalid, requireAdmin, requireReason } from "./lib";
import { can } from "./permissions";
import { pageV } from "./shape";

// Users & accounts (admin sections 6.2–6.3). Phones are masked everywhere; the full number comes
// only from `revealPhone`, which is audited. Every change writes an audit row in the same
// transaction, and anything touching money, state or Pro needs a reason.

const proStateV = v.union(v.literal("active"), v.literal("expired"), v.literal("never"));
const openPositionV = v.object({
  id: v.string(),
  ticket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  openPrice: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.string(),
  commission: v.string(),
  swap: v.string(),
  accountType,
  openedAt: v.number(),
  spread: v.union(customSpreadV, v.null()),
});
export const userRowV = v.object({
  id: v.id("accounts"),
  number: v.string(),
  /** Which of the owner's wallets this row is: their one cash hub, or a trading wallet. */
  kind: walletKind,
  /** The name the user gave this wallet, if any. */
  label: v.union(v.string(), v.null()),
  /** The owner's KYC full name (newest submission on any of their wallets). Null = never submitted. */
  name: v.union(v.string(), v.null()),
  phone: v.string(),
  createdAt: v.number(),
  lastSeenAt: v.union(v.number(), v.null()),
  proState: proStateV,
  proUntil: v.union(v.number(), v.null()),
  balance: v.string(),
  leverage: v.number(),
  /** Null until the user picks one (priced as Standard). */
  accountType: v.union(accountType, v.null()),
  /** Open positions; the admin site values them against the live board (equity). */
  positions: v.array(openPositionV),
  tradeCount: v.number(),
  realizedPnl: v.string(),
  status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
  tags: v.array(v.string()),
  seeded: v.boolean(),
  erased: v.boolean(),
  appVersion: v.union(v.string(), v.null()),
});

export const proStateOf = (acc: Pick<Doc<"accounts">, "proUntil">, now: number) =>
  acc.proUntil === undefined ? ("never" as const) : acc.proUntil > now ? ("active" as const) : ("expired" as const);

/** `spread` is the client's own spread on the symbol, so the browser values it on the right quote. */
export const positionView = (p: Doc<"positions">, spread: CustomSpread | null) => ({
  id: p._id,
  ticket: p.ticket,
  symbol: p.symbol,
  side: p.side,
  lots: p.lots,
  openPrice: p.openPrice,
  sl: p.sl,
  tp: p.tp,
  margin: p.margin,
  commission: p.commission,
  swap: p.swap,
  accountType: p.accountType ?? ("standard" as const),
  openedAt: p.openedAt,
  spread,
});

/** Pass one `clientLookup(ctx)` and one `loadPricing(ctx)` when building many rows, so shared data is read once. */
export async function userRow(ctx: QueryCtx, acc: Doc<"accounts">, now: number, client = clientLookup(ctx), pricing?: Pricing) {
  const positions = await positionsOf(ctx, acc._id);
  const spread = positions.length ? await (pricing ?? (await loadPricing(ctx))).client(acc._id) : null;
  return {
    id: acc._id,
    number: acc.number,
    kind: acc.kind ?? ("trading" as const),
    label: acc.label ?? null,
    name: (await client(acc)).name,
    phone: maskPhone(acc.phone),
    createdAt: acc.createdAt ?? Math.floor(acc._creationTime),
    lastSeenAt: acc.lastSeenAt ?? null,
    proState: proStateOf(acc, now),
    proUntil: acc.proUntil ?? null,
    balance: acc.balance,
    leverage: acc.leverage,
    accountType: acc.accountType ?? null,
    positions: positions.map((p) => positionView(p, spread!.custom(p.symbol))),
    tradeCount: acc.tradeCount ?? 0,
    realizedPnl: acc.realizedPnl ?? "0.00",
    status: acc.status,
    tags: acc.tags ?? [],
    seeded: acc.seeded === true,
    erased: acc.erasedAt !== undefined,
    appVersion: acc.appVersion ?? null,
  };
}

const listArgs = {
  paginationOpts: paginationOptsValidator,
  search: v.optional(v.string()),
  status: v.optional(v.union(v.literal("ACTIVE"), v.literal("BLOCKED"))),
  pro: v.optional(proStateV),
  signedUpFrom: v.optional(v.number()),
  signedUpTo: v.optional(v.number()),
  inactiveDays: v.optional(v.number()),
  hasPositions: v.optional(v.boolean()),
  hasTicket: v.optional(v.boolean()),
  tag: v.optional(v.string()),
  sort: v.optional(v.union(v.literal("newest"), v.literal("oldest"), v.literal("last_active"))),
};

/** The users table: one index per primary filter, the remaining filters applied per page. */
export const list = query({
  args: listArgs,
  returns: pageV(userRowV),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "dashboard.view");
    const now = Date.now();
    const page = await pageOfAccounts(ctx, args, now);
    const rows: Doc<"accounts">[] = [];
    for (const acc of page.page) {
      if (args.status && acc.status !== args.status) continue;
      if (args.pro && proStateOf(acc, now) !== args.pro) continue;
      const created = acc.createdAt ?? acc._creationTime;
      if (args.signedUpFrom !== undefined && created < args.signedUpFrom) continue;
      if (args.signedUpTo !== undefined && created > args.signedUpTo) continue;
      if (args.inactiveDays !== undefined && (acc.lastSeenAt ?? 0) > now - args.inactiveDays * DAY_MS) continue;
      if (args.tag && !(acc.tags ?? []).includes(args.tag)) continue;
      if (args.hasPositions !== undefined) {
        const any = await ctx.db.query("positions").withIndex("by_account", (q) => q.eq("accountId", acc._id)).first();
        if (!!any !== args.hasPositions) continue;
      }
      if (args.hasTicket !== undefined) {
        const any = await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", acc._id)).first();
        if (!!any !== args.hasTicket) continue;
      }
      rows.push(acc);
    }
    const client = clientLookup(ctx);
    const pricing = await loadPricing(ctx);
    return { ...page, page: await Promise.all(rows.map((a) => userRow(ctx, a, now, client, pricing))) };
  },
});

async function pageOfAccounts(
  ctx: QueryCtx,
  args: {
    paginationOpts: { numItems: number; cursor: string | null };
    search?: string;
    status?: "ACTIVE" | "BLOCKED";
    pro?: "active" | "expired" | "never";
    signedUpFrom?: number;
    signedUpTo?: number;
    inactiveDays?: number;
    sort?: "newest" | "oldest" | "last_active";
  },
  now: number,
): Promise<PaginationResult<Doc<"accounts">>> {
  const term = args.search?.trim().replace(/^[+#]/, "").replace(/\s+/g, "");
  if (term) {
    return await ctx.db
      .query("accounts")
      .withSearchIndex("search", (q) => {
        const s = q.search("search", term);
        return args.status ? s.eq("status", args.status) : s;
      })
      .paginate(args.paginationOpts);
  }
  if (args.pro === "active") {
    return await ctx.db.query("accounts").withIndex("by_proUntil", (q) => q.gt("proUntil", now)).order("desc").paginate(args.paginationOpts);
  }
  if (args.pro === "expired") {
    return await ctx.db
      .query("accounts")
      .withIndex("by_proUntil", (q) => q.gt("proUntil", 0).lte("proUntil", now))
      .order("desc")
      .paginate(args.paginationOpts);
  }
  if (args.pro === "never") {
    return await ctx.db.query("accounts").withIndex("by_proUntil", (q) => q.eq("proUntil", undefined)).order("desc").paginate(args.paginationOpts);
  }
  if (args.inactiveDays !== undefined || args.sort === "last_active") {
    const cut = now - (args.inactiveDays ?? 0) * DAY_MS;
    return await ctx.db
      .query("accounts")
      .withIndex("by_lastSeenAt", (q) => (args.inactiveDays !== undefined ? q.lt("lastSeenAt", cut) : q))
      .order("desc")
      .paginate(args.paginationOpts);
  }
  if (args.status) {
    return await ctx.db
      .query("accounts")
      .withIndex("by_status", (q) => q.eq("status", args.status!))
      .order(args.sort === "oldest" ? "asc" : "desc")
      .paginate(args.paginationOpts);
  }
  return await ctx.db
    .query("accounts")
    .withIndex("by_createdAt", (q) => {
      const lo = args.signedUpFrom;
      const hi = args.signedUpTo;
      if (lo !== undefined && hi !== undefined) return q.gte("createdAt", lo).lte("createdAt", hi);
      if (lo !== undefined) return q.gte("createdAt", lo);
      if (hi !== undefined) return q.lte("createdAt", hi);
      return q;
    })
    .order(args.sort === "oldest" ? "asc" : "desc")
    .paginate(args.paginationOpts);
}

/** Hover card / quick look by account number. */
export const byNumber = query({
  args: { number: v.string() },
  returns: v.union(v.null(), userRowV),
  handler: async (ctx, { number }) => {
    await requireAdmin(ctx, "dashboard.view");
    const acc = await ctx.db
      .query("accounts")
      .withIndex("by_number", (q) => q.eq("number", number.replace(/^#/, "").trim()))
      .unique();
    return acc ? await userRow(ctx, acc, Date.now()) : null;
  },
});

/** User detail: header, live account card inputs, positions and orders. */
export const get = query({
  args: { accountId: v.id("accounts") },
  returns: v.union(
    v.null(),
    v.object({
      row: userRowV,
      clerkUserId: v.union(v.string(), v.null()),
      clerkUrl: v.union(v.string(), v.null()),
      marginCallLevel: v.string(),
      stopOutLevel: v.string(),
      marginCallActive: v.boolean(),
      orders: v.array(
        v.object({
          id: v.string(),
          ticket: v.string(),
          symbol: v.string(),
          type: pendingType,
          lots: v.string(),
          price: v.string(),
          sl: v.union(v.string(), v.null()),
          tp: v.union(v.string(), v.null()),
          expiresAt: v.union(v.number(), v.null()),
          createdAt: v.number(),
        }),
      ),
      openTickets: v.number(),
      leverageOptions: v.array(v.number()),
      maxVirtualBalance: v.string(),
      startingBalance: v.string(),
      kyc: v.object({ status: kycStatus, submissionId: v.union(v.id("kycSubmissions"), v.null()) }),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "dashboard.view");
    const acc = await ctx.db.get(accountId);
    if (!acc) return null;
    const orders = await ordersOf(ctx, acc._id);
    const tickets = await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", acc._id)).take(50);
    const cfg = await getAppConfig(ctx);
    const clerkUserId = acc.seeded || acc.erasedAt !== undefined ? null : clerkIdOf(acc.owner);
    const base = process.env.CLERK_APP_DASHBOARD_URL?.trim().replace(/\/+$/, "");
    return {
      row: await userRow(ctx, acc, Date.now()),
      clerkUserId,
      clerkUrl: base && clerkUserId ? `${base}/${clerkUserId}` : null,
      marginCallLevel: acc.marginCallLevel,
      stopOutLevel: acc.stopOutLevel,
      marginCallActive: acc.marginCallActive,
      orders: orders
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((o) => ({
          id: o._id,
          ticket: o.ticket,
          symbol: o.symbol,
          type: o.type,
          lots: o.lots,
          price: o.price,
          sl: o.sl,
          tp: o.tp,
          expiresAt: o.expiresAt,
          createdAt: o.createdAt,
        })),
      openTickets: tickets.filter((t) => t.status !== "resolved").length,
      leverageOptions: cfg.leverageOptions,
      maxVirtualBalance: cfg.maxVirtualBalance,
      startingBalance: cfg.demoStartingBalance,
      kyc: {
        status: kycStateOf(acc),
        submissionId:
          (await ctx.db.query("kycSubmissions").withIndex("by_account", (q) => q.eq("accountId", acc._id)).order("desc").first())?._id ?? null,
      },
    };
  },
});

export const tradeRowV = v.object({
  id: v.id("trades"),
  accountId: v.id("accounts"),
  positionTicket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  openPrice: v.string(),
  closePrice: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  commission: v.string(),
  spreadCost: v.string(),
  swap: v.string(),
  profit: v.string(),
  accountType,
  openedAt: v.number(),
  closedAt: v.number(),
  reason: closeReason,
});
export const tradeRow = (t: Doc<"trades">) => ({
  id: t._id,
  accountId: t.accountId,
  positionTicket: t.positionTicket,
  symbol: t.symbol,
  side: t.side,
  lots: t.lots,
  openPrice: t.openPrice,
  closePrice: t.closePrice,
  sl: t.sl,
  tp: t.tp,
  commission: t.commission,
  spreadCost: t.spreadCost ?? "0.00",
  swap: t.swap,
  profit: t.profit,
  accountType: t.accountType ?? ("standard" as const),
  openedAt: t.openedAt,
  closedAt: t.closedAt,
  reason: t.reason,
});

export const trades = query({
  args: {
    accountId: v.id("accounts"),
    paginationOpts: paginationOptsValidator,
    symbol: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
  },
  returns: pageV(tradeRowV),
  handler: async (ctx, { accountId, paginationOpts, symbol, from, to }) => {
    await requireAdmin(ctx, "dashboard.view");
    const lo = from ?? 0;
    const hi = to ?? Number.MAX_SAFE_INTEGER;
    const res = symbol
      ? await ctx.db
          .query("trades")
          .withIndex("by_account_symbol_closedAt", (q) => q.eq("accountId", accountId).eq("symbol", symbol).gte("closedAt", lo).lte("closedAt", hi))
          .order("desc")
          .paginate(paginationOpts)
      : await ctx.db
          .query("trades")
          .withIndex("by_account_closedAt", (q) => q.eq("accountId", accountId).gte("closedAt", lo).lte("closedAt", hi))
          .order("desc")
          .paginate(paginationOpts);
    return { ...res, page: res.page.map(tradeRow) };
  },
});

export const ledgerPage = query({
  args: { accountId: v.id("accounts"), paginationOpts: paginationOptsValidator },
  returns: pageV(
    v.object({
      id: v.id("ledger"),
      type: ledgerType,
      amount: v.string(),
      balanceAfter: v.string(),
      refId: v.union(v.string(), v.null()),
      note: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { accountId, paginationOpts }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = await ctx.db
      .query("ledger")
      .withIndex("by_account", (q) => q.eq("accountId", accountId))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...res,
      page: res.page.map((r) => ({
        id: r._id,
        type: r.type,
        amount: r.amount,
        balanceAfter: r.balanceAfter,
        refId: r.refId,
        note: r.note,
        createdAt: r.at ?? Math.floor(r._creationTime),
      })),
    };
  },
});

export const paymentsOf = query({
  args: { accountId: v.id("accounts") },
  returns: v.object({
    payments: v.array(
      v.object({
        id: v.id("payments"),
        createdAt: v.number(),
        plan: v.string(),
        amount: v.number(),
        status: paymentStatus,
        orderId: v.string(),
        paymentId: v.union(v.string(), v.null()),
        method: v.union(v.string(), v.null()),
        paidAt: v.union(v.number(), v.null()),
        days: v.union(v.number(), v.null()),
        amountRefunded: v.number(),
      }),
    ),
    refunds: v.array(
      v.object({
        id: v.id("refunds"),
        paymentId: v.id("payments"),
        amount: v.number(),
        status: v.union(v.literal("pending"), v.literal("processed"), v.literal("failed")),
        reason: v.string(),
        proAction: v.union(v.literal("revoke"), v.literal("keep")),
        createdAt: v.number(),
        razorpayRefundId: v.union(v.string(), v.null()),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "payments.view");
    const payments = await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(200);
    const refunds = await ctx.db.query("refunds").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(200);
    return {
      payments: payments.map((p) => ({
        id: p._id,
        createdAt: p.createdAt ?? Math.floor(p._creationTime),
        plan: p.plan,
        amount: p.amount,
        status: p.status,
        orderId: p.orderId,
        paymentId: p.paymentId,
        method: p.method,
        paidAt: p.paidAt,
        days: p.days ?? null,
        amountRefunded: p.amountRefunded ?? 0,
      })),
      refunds: refunds.map((r) => ({
        id: r._id,
        paymentId: r.paymentId,
        amount: r.amount,
        status: r.status,
        reason: r.reason,
        proAction: r.proAction,
        createdAt: r.createdAt,
        razorpayRefundId: r.razorpayRefundId,
      })),
    };
  },
});

/** Withdrawals read per wallet for the admin's list; deep enough for a long-lived account. */
const WITHDRAWAL_SCAN = 500;

/**
 * Bank & withdrawals: the user's saved payout accounts and every withdrawal with the full bank
 * details it went to, so the payout can be made. Covers all of the owner's live wallets.
 */
export const payoutsOf = query({
  args: { accountId: v.id("accounts") },
  returns: v.object({
    accounts: v.array(v.object({ id: v.id("payoutAccounts"), holder: v.string(), accountNumber: v.string(), ifsc: v.string(), createdAt: v.number() })),
    withdrawals: v.array(
      v.object({
        id: v.id("ledger"),
        createdAt: v.number(),
        walletNumber: v.string(),
        /** Positive USD. */
        amount: v.string(),
        inr: v.union(v.string(), v.null()),
        payout: v.union(payoutAccountV, v.null()),
        /** Set instead of payout for a crypto (USDT) withdrawal. */
        cryptoPayout: v.union(cryptoPayoutV, v.null()),
        note: v.union(v.string(), v.null()),
        status: withdrawalStatus,
        rejectReason: v.union(v.string(), v.null()),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "payments.view");
    const acc = await accountOr404(ctx, accountId);
    const wallets = acc.owner
      ? (await ctx.db.query("accounts").withIndex("by_owner", (q) => q.eq("owner", acc.owner)).take(MAX_TRADING_WALLETS + 3)).filter((w) => w.demo !== true)
      : [acc];
    const accounts = acc.owner ? await ctx.db.query("payoutAccounts").withIndex("by_owner", (q) => q.eq("owner", acc.owner!)).take(MAX_PAYOUT_ACCOUNTS) : [];

    const withdrawals = [];
    for (const w of wallets) {
      const rows = await ctx.db.query("ledger").withIndex("by_account", (q) => q.eq("accountId", w._id)).order("desc").take(WITHDRAWAL_SCAN);
      for (const r of rows) {
        if (r.type !== "WITHDRAWAL") continue;
        withdrawals.push({
          id: r._id,
          createdAt: r.at ?? Math.floor(r._creationTime),
          walletNumber: w.number,
          amount: money(dec(r.amount).abs()),
          inr: r.inr ?? null,
          payout: r.payout ?? null,
          cryptoPayout: r.cryptoPayout ?? null,
          note: r.note,
          status: r.withdrawal ?? "paid",
          rejectReason: r.rejectReason ?? null,
        });
      }
    }
    withdrawals.sort((a, b) => b.createdAt - a.createdAt);
    return {
      accounts: accounts.map((a) => ({ id: a._id, holder: a.holder, accountNumber: a.accountNumber, ifsc: a.ifsc, createdAt: Math.floor(a._creationTime) })),
      withdrawals,
    };
  },
});

export const notificationsOf = query({
  args: { accountId: v.id("accounts"), paginationOpts: paginationOptsValidator },
  returns: pageV(
    v.object({
      id: v.id("notifications"),
      kind: notificationKind,
      title: v.string(),
      body: v.string(),
      read: v.boolean(),
      route: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { accountId, paginationOpts }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = await ctx.db
      .query("notifications")
      .withIndex("by_account", (q) => q.eq("accountId", accountId))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...res,
      page: res.page.map((n) => ({
        id: n._id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        read: n.read,
        route: n.route ?? null,
        createdAt: Math.floor(n._creationTime),
      })),
    };
  },
});

/** Sign-ups, trades, payments, risk events, tickets and admin actions, merged newest first. */
export const timeline = query({
  args: { accountId: v.id("accounts") },
  returns: v.array(
    v.object({
      at: v.number(),
      kind: v.string(),
      title: v.string(),
      detail: v.union(v.string(), v.null()),
      tone: v.union(v.literal("neutral"), v.literal("good"), v.literal("bad"), v.literal("admin")),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const seeAudit = can(me.role, "audit.view") ? "all" : can(me.role, "audit.viewOwn") ? "own" : "none";
    const acc = await accountOr404(ctx, accountId);
    type Item = { at: number; kind: string; title: string; detail: string | null; tone: "neutral" | "good" | "bad" | "admin" };
    const items: Item[] = [{ at: acc.createdAt ?? Math.floor(acc._creationTime), kind: "signup", title: "Account opened", detail: `#${acc.number}`, tone: "good" }];
    for (const t of await ctx.db.query("trades").withIndex("by_account_closedAt", (q) => q.eq("accountId", accountId)).order("desc").take(40)) {
      const pnl = dec(t.profit);
      items.push({
        at: t.closedAt,
        kind: "trade",
        title: `${t.side === "buy" ? "Buy" : "Sell"} ${t.lots} ${t.symbol} closed (${t.reason.replace("_", " ")})`,
        detail: `${pnl.gte(0) ? "+" : "−"}$${pnl.abs().toFixed(2)} virtual`,
        tone: pnl.gte(0) ? "good" : "bad",
      });
    }
    for (const p of await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(30)) {
      items.push({
        at: p.paidAt ?? p.createdAt ?? Math.floor(p._creationTime),
        kind: "payment",
        title: `Pro ${p.plan} · ${p.status.replace("_", " ")}`,
        detail: `₹${(p.amount / 100).toLocaleString("en-IN")}${p.method ? ` · ${p.method}` : ""}`,
        tone: p.status === "paid" ? "good" : p.status === "failed" ? "bad" : "neutral",
      });
    }
    for (const r of await ctx.db.query("riskEvents").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(20)) {
      items.push({ at: r.at, kind: r.kind, title: r.kind === "margin_call" ? "Margin call" : "Stop out", detail: `Margin level ${r.marginLevel}%`, tone: "bad" });
    }
    for (const t of await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(20)) {
      items.push({ at: t.createdAt, kind: "ticket", title: `Support ticket: ${t.subject}`, detail: t.status, tone: "neutral" });
    }
    for (const a of await ctx.db
      .query("adminAudit")
      .withIndex("by_target", (q) => q.eq("targetType", "account").eq("targetId", accountId))
      .order("desc")
      .take(40)) {
      if (seeAudit === "none" || (seeAudit === "own" && a.adminId !== me.admin._id)) continue;
      items.push({ at: Math.floor(a._creationTime), kind: "admin", title: `${a.action} by ${a.adminEmail}`, detail: a.reason ?? null, tone: "admin" });
    }
    if (acc.lastSeenAt) items.push({ at: acc.lastSeenAt, kind: "seen", title: "Last seen in the app", detail: acc.appVersion ? `v${acc.appVersion}` : null, tone: "neutral" });
    return items.sort((a, b) => b.at - a.at).slice(0, 150);
  },
});

const noteV = v.object({
  id: v.id("adminNotes"),
  body: v.string(),
  tags: v.array(v.string()),
  pinned: v.boolean(),
  createdAt: v.number(),
  author: v.string(),
});

export const notes = query({
  args: { accountId: v.id("accounts") },
  returns: v.array(noteV),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "dashboard.view");
    const rows = await ctx.db.query("adminNotes").withIndex("by_account", (q) => q.eq("accountId", accountId)).order("desc").take(200);
    const out = [];
    for (const n of rows) {
      const a = await ctx.db.get(n.adminId);
      out.push({ id: n._id, body: n.body, tags: n.tags, pinned: n.pinned, createdAt: n.createdAt, author: a?.name ?? "Unknown" });
    }
    return out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
  },
});

// ---------------- actions ----------------

/** Full phone number, audited. */
export const revealPhone = mutation({
  args: { accountId: v.id("accounts") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { accountId }) => {
    const me = await requireAdmin(ctx, "users.revealPhone");
    await rateLimiter.limit(ctx, "revealPhone", { key: me.admin._id, throws: true });
    const acc = await accountOr404(ctx, accountId);
    await audit(ctx, me, { action: "account.reveal_phone", targetType: "account", targetId: accountId });
    return acc.phone ?? null;
  },
});

async function activity(ctx: MutationCtx, kind: Doc<"activity">["kind"], acc: Doc<"accounts">, text: string) {
  await ctx.db.insert("activity", { kind, accountId: acc._id, text: `${maskPhone(acc.phone)} ${text}`, refId: null });
}

export const block = mutation({
  args: { accountId: v.id("accounts"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, reason }) => {
    const me = await requireAdmin(ctx, "users.block");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    if (acc.status === "BLOCKED") throw invalid("This account is already blocked.");
    await patchAccount(ctx, accountId, { status: "BLOCKED" });
    await audit(ctx, me, { action: "account.block", targetType: "account", targetId: accountId, before: { status: "ACTIVE" }, after: { status: "BLOCKED" }, reason: why });
    await activity(ctx, "block", acc, `was blocked · #${acc.number}`);
    await ctx.scheduler.runAfter(0, internal.admin.clerk.setBanned, { accountId, banned: true });
    return null;
  },
});

export const unblock = mutation({
  args: { accountId: v.id("accounts"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, reason }) => {
    const me = await requireAdmin(ctx, "users.block");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    if (acc.status === "ACTIVE") throw invalid("This account isn't blocked.");
    if (acc.erasedAt !== undefined) throw invalid("An erased user can't be unblocked.");
    await patchAccount(ctx, accountId, { status: "ACTIVE" });
    await audit(ctx, me, { action: "account.unblock", targetType: "account", targetId: accountId, before: { status: "BLOCKED" }, after: { status: "ACTIVE" }, reason: why });
    await activity(ctx, "unblock", acc, `was unblocked · #${acc.number}`);
    await ctx.scheduler.runAfter(0, internal.admin.clerk.setBanned, { accountId, banned: false });
    return null;
  },
});

export const signOutEverywhere = mutation({
  args: { accountId: v.id("accounts"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, reason }) => {
    const me = await requireAdmin(ctx, "users.block");
    const why = requireReason(reason);
    await accountOr404(ctx, accountId);
    await audit(ctx, me, { action: "account.sign_out_everywhere", targetType: "account", targetId: accountId, reason: why });
    await ctx.scheduler.runAfter(0, internal.admin.clerk.revokeSessions, { accountId });
    return null;
  },
});

export const setLeverage = mutation({
  args: { accountId: v.id("accounts"), leverage: v.number(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, leverage, reason }) => {
    const me = await requireAdmin(ctx, "users.trading");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    const res = await setLeverageTx(ctx, accountId, leverage);
    if (!res.ok) throw invalid("Pick one of the leverage options in App settings.");
    await audit(ctx, me, { action: "account.set_leverage", targetType: "account", targetId: accountId, before: { leverage: acc.leverage }, after: { leverage }, reason: why });
    return null;
  },
});

export const forceClose = mutation({
  args: { accountId: v.id("accounts"), positionId: v.id("positions"), reason: v.string() },
  returns: v.object({ profit: v.string(), closePrice: v.string() }),
  handler: async (ctx, { accountId, positionId, reason }) => {
    const me = await requireAdmin(ctx, "users.trading");
    const why = requireReason(reason);
    const p = await ctx.db.get(positionId);
    if (!p || p.accountId !== accountId) throw invalid("That position is already closed.");
    const market = await loadMarket(ctx);
    const t = (await market.forAccount(p.accountId)).tradable(p.symbol, typeOf(p));
    if (!t.ok) throw invalid(`${p.symbol} has no live price right now (${t.code}). Use Markets → Feed tools to close at the last valid price.`);
    const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, t.quote), "admin");
    await audit(ctx, me, {
      action: "position.force_close",
      targetType: "account",
      targetId: accountId,
      before: { position: p.ticket, symbol: p.symbol, side: p.side, lots: p.lots },
      after: { closePrice: trade.closePrice, profitVirtualUsd: trade.profit },
      reason: why,
    });
    return { profit: trade.profit, closePrice: trade.closePrice };
  },
});

export const forceCloseAll = mutation({
  args: { accountId: v.id("accounts"), reason: v.string() },
  returns: v.object({ closed: v.number(), skipped: v.array(v.string()), profit: v.string() }),
  handler: async (ctx, { accountId, reason }) => {
    const me = await requireAdmin(ctx, "users.trading");
    const why = requireReason(reason);
    await accountOr404(ctx, accountId);
    const market = await loadMarket(ctx);
    const prices = await market.forAccount(accountId);
    let closed = 0;
    let total = dec(0);
    const skipped: string[] = [];
    for (const p of await positionsOf(ctx, accountId)) {
      const t = prices.tradable(p.symbol, typeOf(p));
      if (!t.ok) {
        skipped.push(p.symbol);
        continue;
      }
      const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, t.quote), "admin");
      total = total.plus(trade.profit);
      closed++;
    }
    await audit(ctx, me, {
      action: "position.force_close_all",
      targetType: "account",
      targetId: accountId,
      after: { closed, skipped, profitVirtualUsd: money(total) },
      reason: why,
    });
    return { closed, skipped: [...new Set(skipped)], profit: money(total) };
  },
});

export const cancelOrder = mutation({
  args: { accountId: v.id("accounts"), orderId: v.id("orders"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, orderId, reason }) => {
    const me = await requireAdmin(ctx, "users.trading");
    const why = requireReason(reason);
    const o = await ctx.db.get(orderId);
    if (!o || o.accountId !== accountId) throw invalid("That order is no longer pending.");
    await cancelOrderTx(ctx, accountId, orderId);
    await audit(ctx, me, {
      action: "order.cancel",
      targetType: "account",
      targetId: accountId,
      before: { order: o.ticket, symbol: o.symbol, type: o.type, lots: o.lots, price: o.price },
      reason: why,
    });
    return null;
  },
});

const AMOUNT_RE = /^-?\d{1,9}(\.\d{1,2})?$/;

/** Virtual credit (+) or debit (−) in USD. Never linked to a payment. */
export const adjustBalance = mutation({
  args: { accountId: v.id("accounts"), amount: v.string(), reason: v.string() },
  returns: v.object({ balance: v.string() }),
  handler: async (ctx, { accountId, amount, reason }) => {
    const me = await requireAdmin(ctx, "users.balance");
    const why = requireReason(reason);
    if (!AMOUNT_RE.test(amount) || dec(amount).isZero()) throw invalid("Enter a non-zero amount in virtual USD, e.g. 500 or -250.");
    checkAdjustLimit(me, dec(amount).toNumber());
    const acc = await accountOr404(ctx, accountId);
    const after = dec(acc.balance).plus(amount);
    const cap = (await getAppConfig(ctx)).maxVirtualBalance;
    if (after.lt(0)) throw invalid("A debit can't take the virtual balance below $0.");
    if (after.gt(cap)) throw invalid(`The virtual balance is capped at $${dec(cap).toNumber().toLocaleString("en-US")}.`);
    await rateLimiter.limit(ctx, "balanceAdjust", { key: me.admin._id, throws: true });
    const balance = await ledger(ctx, accountId, "ADMIN_ADJUSTMENT", money(amount), null, why ? `Virtual adjustment by support: ${why}` : "Virtual adjustment by support");
    const credit = dec(amount).gt(0);
    await notify(
      ctx,
      accountId,
      "admin_message",
      credit ? "Virtual funds added" : "Virtual balance adjusted",
      `Support ${credit ? "credited" : "debited"} $${dec(amount).abs().toFixed(2)} virtual USD ${credit ? "to" : "from"} your practice account. Virtual funds have no monetary value.`,
    );
    await audit(ctx, me, {
      action: "account.adjust_balance",
      targetType: "account",
      targetId: accountId,
      before: { balanceVirtualUsd: acc.balance },
      after: { balanceVirtualUsd: balance, adjustmentVirtualUsd: money(amount) },
      reason: why,
    });
    return { balance };
  },
});

/** Closes everything at the last price, cancels orders, and sets the virtual balance. */
export const resetBalance = mutation({
  args: { accountId: v.id("accounts"), balance: v.optional(v.string()), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, balance, reason }) => {
    const me = await requireAdmin(ctx, "users.balance");
    const why = requireReason(reason);
    const cfg = await getAppConfig(ctx);
    const target = balance ?? cfg.demoStartingBalance;
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(target)) throw invalid("Enter the new virtual balance, e.g. 10000.");
    if (dec(target).gt(cfg.maxVirtualBalance)) throw invalid(`The virtual balance is capped at $${cfg.maxVirtualBalance}.`);
    checkAdjustLimit(me, dec(target).toNumber());
    await rateLimiter.limit(ctx, "balanceAdjust", { key: me.admin._id, throws: true });
    const acc = await accountOr404(ctx, accountId);
    const positions = (await positionsOf(ctx, accountId)).length;
    const res = await resetAccount(ctx, await loadMarket(ctx), accountId, target);
    if (!res.ok) throw invalid(res.message);
    const after = (await ctx.db.get(accountId))!;
    await audit(ctx, me, {
      action: "account.reset",
      targetType: "account",
      targetId: accountId,
      before: { balanceVirtualUsd: acc.balance, openPositions: positions },
      after: { balanceVirtualUsd: after.balance, openPositions: 0 },
      reason: why,
    });
    return null;
  },
});

/** Courtesy Pro: adds days on top of any active Pro. Never linked to a payment. */
export const grantPro = mutation({
  args: { accountId: v.id("accounts"), days: v.number(), reason: v.string() },
  returns: v.object({ proUntil: v.number() }),
  handler: async (ctx, { accountId, days, reason }) => {
    const me = await requireAdmin(ctx, "users.pro");
    const why = requireReason(reason);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw invalid("Grant between 1 and 3650 days.");
    checkProDaysLimit(me, days);
    const acc = await accountOr404(ctx, accountId);
    const proUntil = extendPro(acc.proUntil, Date.now(), days);
    // Pro is the person's, so grants and revocations land on every wallet they own.
    await patchOwned(ctx, acc, { proUntil });
    await ctx.db.insert("notifications", {
      accountId,
      kind: "pro_granted",
      title: "XN Markets Pro added",
      body: `Support added ${days} days of Pro. It's active until ${formatDay(proUntil)}.`,
      symbol: null,
      refId: null,
      read: false,
      route: "/performance",
    });
    await activity(ctx, "pro_grant", acc, `got ${days} days of Pro from support`);
    await audit(ctx, me, {
      action: "pro.grant",
      targetType: "account",
      targetId: accountId,
      before: { proUntil: acc.proUntil ?? null },
      after: { proUntil, days },
      reason: why,
    });
    return { proUntil };
  },
});

/** Takes days off Pro (never below now). `days` omitted = end Pro now. */
export const revokePro = mutation({
  args: { accountId: v.id("accounts"), days: v.optional(v.number()), reason: v.string() },
  returns: v.object({ proUntil: v.number() }),
  handler: async (ctx, { accountId, days, reason }) => {
    const me = await requireAdmin(ctx, "users.pro");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    const now = Date.now();
    if (acc.proUntil === undefined || acc.proUntil <= now) throw invalid("Pro isn't active on this account.");
    const remaining = Math.ceil((acc.proUntil - now) / DAY_MS);
    const take = days ?? remaining;
    if (!Number.isInteger(take) || take < 1) throw invalid("Revoke at least 1 day.");
    checkProDaysLimit(me, Math.min(take, remaining));
    const proUntil = Math.max(now, acc.proUntil - take * DAY_MS);
    // Pro is the person's, so grants and revocations land on every wallet they own.
    await patchOwned(ctx, acc, { proUntil });
    await audit(ctx, me, {
      action: "pro.revoke",
      targetType: "account",
      targetId: accountId,
      before: { proUntil: acc.proUntil },
      after: { proUntil, days: take },
      reason: why,
    });
    return { proUntil };
  },
});

export const ROUTE_RE = /^\/[a-z0-9/_-]{0,60}$/;

export const sendMessage = mutation({
  args: { accountId: v.id("accounts"), title: v.string(), body: v.string(), route: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { accountId, title, body, route }) => {
    const me = await requireAdmin(ctx, "messages.send");
    const t = title.trim();
    const b = body.trim();
    if (t.length < 2 || t.length > 80) throw invalid("Title: 2–80 characters.");
    if (b.length < 2 || b.length > 1000) throw invalid("Message: 2–1000 characters.");
    if (route && !ROUTE_RE.test(route)) throw invalid("Deep link must be an app screen like /pro.");
    await accountOr404(ctx, accountId);
    const id = await ctx.db.insert("notifications", {
      accountId,
      kind: "admin_message",
      title: t,
      body: b,
      symbol: null,
      refId: null,
      read: false,
      ...(route ? { route } : {}),
    });
    await audit(ctx, me, { action: "message.send", targetType: "account", targetId: accountId, after: { notification: id, title: t } });
    return null;
  },
});

export const cleanTags = (tags: string[]) =>
  [...new Set(tags.map((t) => t.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-")).filter((t) => t.length > 0 && t.length <= 24))].slice(0, 12);

export const addNote = mutation({
  args: { accountId: v.id("accounts"), body: v.string(), tags: v.optional(v.array(v.string())), pinned: v.optional(v.boolean()) },
  returns: v.id("adminNotes"),
  handler: async (ctx, { accountId, body, tags, pinned }) => {
    const me = await requireAdmin(ctx, "users.notes");
    const b = body.trim();
    if (b.length < 1 || b.length > 4000) throw invalid("Notes are 1–4000 characters.");
    await accountOr404(ctx, accountId);
    const id = await ctx.db.insert("adminNotes", {
      accountId,
      adminId: me.admin._id,
      body: b,
      tags: cleanTags(tags ?? []),
      pinned: pinned ?? false,
      createdAt: Date.now(),
    });
    await audit(ctx, me, { action: "note.add", targetType: "account", targetId: accountId, after: { note: id, pinned: pinned ?? false } });
    return id;
  },
});

export const setNotePinned = mutation({
  args: { noteId: v.id("adminNotes"), pinned: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { noteId, pinned }) => {
    const me = await requireAdmin(ctx, "users.notes");
    const n = await ctx.db.get(noteId);
    if (!n) throw invalid("Note not found.");
    await ctx.db.patch(noteId, { pinned });
    await audit(ctx, me, { action: pinned ? "note.pin" : "note.unpin", targetType: "account", targetId: n.accountId, before: { pinned: n.pinned }, after: { pinned } });
    return null;
  },
});

export const setTags = mutation({
  args: { accountId: v.id("accounts"), tags: v.array(v.string()) },
  returns: v.array(v.string()),
  handler: async (ctx, { accountId, tags }) => {
    const me = await requireAdmin(ctx, "users.notes");
    const acc = await accountOr404(ctx, accountId);
    const next = cleanTags(tags);
    await ctx.db.patch(accountId, { tags: next });
    await audit(ctx, me, { action: "account.set_tags", targetType: "account", targetId: accountId, before: { tags: acc.tags ?? [] }, after: { tags: next } });
    return next;
  },
});

export const bulkTag = mutation({
  args: { accountIds: v.array(v.id("accounts")), tag: v.string(), confirm: v.optional(v.string()) },
  returns: v.number(),
  handler: async (ctx, { accountIds, tag, confirm }) => {
    const me = await requireAdmin(ctx, "users.notes");
    if (accountIds.length > 10 && confirm !== "CONFIRM") throw invalid("Type CONFIRM to tag more than 10 users.");
    if (accountIds.length > 500) throw invalid("Tag at most 500 users at a time.");
    const [clean] = cleanTags([tag]);
    if (!clean) throw invalid("Enter a tag.");
    let n = 0;
    for (const id of accountIds) {
      const acc = await ctx.db.get(id);
      if (!acc || (acc.tags ?? []).includes(clean)) continue;
      const tags = [...(acc.tags ?? []), clean].slice(0, 12);
      await ctx.db.patch(id, { tags });
      await audit(ctx, me, { action: "account.add_tag", targetType: "account", targetId: id, before: { tags: acc.tags ?? [] }, after: { tags } });
      n++;
    }
    return n;
  },
});

/**
 * Erasure under the DPDP Act: anonymises the phone, deletes the Clerk user, removes messages and
 * notes; trades, ledger and payments stay, linked to the account number only.
 */
export const erase = mutation({
  args: { accountId: v.id("accounts"), confirmNumber: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, confirmNumber, reason }) => {
    const me = await requireAdmin(ctx, "users.erase");
    const why = requireReason(reason);
    const acc = await accountOr404(ctx, accountId);
    if (acc.erasedAt !== undefined) throw invalid("This user was already erased.");
    if (confirmNumber.trim().replace(/^#/, "") !== acc.number) throw invalid("Type the account number exactly to confirm.");
    await rateLimiter.limit(ctx, "erase", { key: me.admin._id, throws: true });
    const clerkUserId = acc.seeded ? null : clerkIdOf(acc.owner);
    await patchAccount(ctx, accountId, {
      phone: undefined,
      owner: `erased|${accountId}`,
      tags: [],
      erasedAt: Date.now(),
      search: acc.number,
      status: "BLOCKED",
    });
    await ctx.scheduler.runAfter(0, internal.admin.users.eraseRest, { accountId });
    if (clerkUserId) await ctx.scheduler.runAfter(0, internal.admin.clerk.deleteUser, { clerkUserId });
    await audit(ctx, me, {
      action: "account.erase",
      targetType: "account",
      targetId: accountId,
      before: { phone: maskPhone(acc.phone), status: acc.status },
      after: { phone: null, status: "BLOCKED", erased: true },
      reason: why,
    });
    return null;
  },
});

/** Removes personal content in batches after an erasure. */
export const eraseRest = internalMutation({
  args: { accountId: v.id("accounts") },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const notes = await ctx.db.query("notifications").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(300);
    for (const n of notes) await ctx.db.delete(n._id);
    for (const n of await ctx.db.query("adminNotes").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(200)) await ctx.db.delete(n._id);
    for (const t of await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(50)) {
      await ctx.db.patch(t._id, { subject: "[erased]" });
      for (const m of await ctx.db.query("ticketMessages").withIndex("by_ticket", (q) => q.eq("ticketId", t._id)).take(200)) {
        if (m.from === "user") await ctx.db.patch(m._id, { body: "[erased]" });
      }
    }
    for (const a of await ctx.db.query("activity").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(200)) {
      await ctx.db.patch(a._id, { text: a.text.replace(/^\+[\d•\s]+|^—/, "Erased user") });
    }
    for (const p of await ctx.db.query("presence").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(50)) {
      await ctx.db.delete(p._id);
    }
    if (notes.length === 300) await ctx.scheduler.runAfter(0, internal.admin.users.eraseRest, { accountId });
    return null;
  },
});

/** Everything stored about a user, as JSON, for a DPDP data-access request. Audited. */
export const exportData = action({
  args: { accountId: v.id("accounts") },
  returns: v.string(),
  handler: async (ctx, { accountId }): Promise<string> => {
    const data: unknown = await ctx.runMutation(internal.admin.users.collectData, { accountId });
    return JSON.stringify(data, null, 2);
  },
});

export const collectData = internalMutation({
  args: { accountId: v.id("accounts") },
  returns: v.any(),
  handler: async (ctx, { accountId }) => {
    const me = await requireAdmin(ctx, "exports");
    await rateLimiter.limit(ctx, "export", { key: me.admin._id, throws: true });
    const acc = await accountOr404(ctx, accountId);
    const trades = await ctx.db.query("trades").withIndex("by_account_closedAt", (q) => q.eq("accountId", accountId)).take(5000);
    const ledgerRows = await ctx.db.query("ledger").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(5000);
    const payments = await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(500);
    const notifications = await ctx.db.query("notifications").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(2000);
    const tickets = await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(200);
    const messages = [];
    for (const t of tickets) messages.push(...(await ctx.db.query("ticketMessages").withIndex("by_ticket", (q) => q.eq("ticketId", t._id)).take(500)));
    const acceptances = await ctx.db.query("termsAcceptances").withIndex("by_account_doc", (q) => q.eq("accountId", accountId)).take(200);
    await audit(ctx, me, { action: "account.export_data", targetType: "account", targetId: accountId });
    const strip = <T extends { _id: unknown; _creationTime: number }>(r: T) => {
      const { _id, _creationTime, ...rest } = r;
      return { id: _id, createdAt: new Date(_creationTime).toISOString(), ...rest };
    };
    const { owner: _owner, search: _search, ...account } = acc;
    return {
      exportedAt: new Date().toISOString(),
      note: "Virtual balances and P/L are simulated and have no monetary value. Payments are real XN Markets Pro purchases, in paise.",
      account: strip(account),
      trades: trades.map(strip),
      ledger: ledgerRows.map(strip),
      payments: payments.map(strip),
      notifications: notifications.map(strip),
      supportTickets: tickets.map(strip),
      supportMessages: messages.map(strip),
      termsAcceptances: acceptances.map(strip),
    };
  },
});
