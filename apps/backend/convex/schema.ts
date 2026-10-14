import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Money and prices are decimal strings everywhere; only decimal.js touches them.

export const side = v.union(v.literal("buy"), v.literal("sell"));
export const pendingType = v.union(
  v.literal("buy_limit"),
  v.literal("sell_limit"),
  v.literal("buy_stop"),
  v.literal("sell_stop"),
);
export const closeReason = v.union(
  v.literal("manual"),
  v.literal("sl"),
  v.literal("tp"),
  v.literal("stop_out"),
  v.literal("reset"),
);
export const ledgerType = v.union(
  v.literal("DEPOSIT"),
  v.literal("TRADE_PNL"),
  v.literal("COMMISSION"),
  v.literal("RESET"),
);
export const notificationKind = v.union(
  v.literal("order_filled"),
  v.literal("pending_triggered"),
  v.literal("position_closed"),
  v.literal("sl_hit"),
  v.literal("tp_hit"),
  v.literal("margin_call"),
  v.literal("stop_out"),
  v.literal("order_cancelled"),
  v.literal("order_rejected"),
  v.literal("order_expired"),
  v.literal("funds_added"),
  v.literal("account_reset"),
  v.literal("pro_activated"),
);
/** ProTrade Pro passes sold through Razorpay. They unlock app features only, never virtual funds. */
export const proPlan = v.union(v.literal("month"), v.literal("year"));
export const paymentStatus = v.union(v.literal("created"), v.literal("paid"), v.literal("failed"));
/** One row per Razorpay order. Amounts are in paise. */
export const paymentFields = {
  accountId: v.id("accounts"),
  plan: proPlan,
  amount: v.number(),
  currency: v.literal("INR"),
  orderId: v.string(),
  status: paymentStatus,
  paymentId: v.union(v.string(), v.null()),
  method: v.union(v.string(), v.null()),
  paidAt: v.union(v.number(), v.null()),
};
export const timeframe = v.union(
  v.literal("1m"),
  v.literal("5m"),
  v.literal("15m"),
  v.literal("30m"),
  v.literal("1h"),
  v.literal("4h"),
  v.literal("1d"),
);

export const candleFields = {
  time: v.number(),
  open: v.string(),
  high: v.string(),
  low: v.string(),
  close: v.string(),
};

/** Latest quote for one symbol, kept inside the single `board` document. */
export const boardQuote = v.object({
  /** Client prices (with broker markup). */
  bid: v.string(),
  ask: v.string(),
  /** Provider tick time (ms). */
  ts: v.number(),
  /** Server time the quote was stored (ms); drives stale detection. */
  at: v.number(),
  /** True when it came from the live stream, false for a REST snapshot. */
  streamed: v.boolean(),
  prevClose: v.optional(v.string()),
  dayKey: v.optional(v.string()),
  dayHigh: v.optional(v.string()),
  dayLow: v.optional(v.string()),
  /** Forming 1-minute candle on the raw provider bid. */
  m1: v.optional(v.object(candleFields)),
});

export default defineSchema({
  accounts: defineTable({
    number: v.string(),
    leverage: v.number(),
    balance: v.string(),
    status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
    marginCallLevel: v.string(),
    stopOutLevel: v.string(),
    marginCallActive: v.boolean(),
    /** ProTrade Pro is active until this time (ms). Unset = never bought. */
    proUntil: v.optional(v.number()),
    /** Clerk user (token identifier) that owns the account. Unset = a pre-login device account. */
    owner: v.optional(v.string()),
    /** The owner's phone number when the account was claimed (display only). */
    phone: v.optional(v.string()),
  })
    .index("by_number", ["number"])
    .index("by_owner", ["owner"]),

  positions: defineTable({
    accountId: v.id("accounts"),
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
    openedAt: v.number(),
  })
    .index("by_account", ["accountId"])
    .index("by_symbol", ["symbol"]),

  orders: defineTable({
    accountId: v.id("accounts"),
    ticket: v.string(),
    symbol: v.string(),
    type: pendingType,
    lots: v.string(),
    price: v.string(),
    sl: v.union(v.string(), v.null()),
    tp: v.union(v.string(), v.null()),
    expiresAt: v.union(v.number(), v.null()),
    createdAt: v.number(),
  })
    .index("by_account", ["accountId"])
    .index("by_symbol", ["symbol"])
    .index("by_expiry", ["expiresAt"]),

  trades: defineTable({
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
    swap: v.string(),
    profit: v.string(),
    openedAt: v.number(),
    closedAt: v.number(),
    reason: closeReason,
  }).index("by_account_closedAt", ["accountId", "closedAt"]),

  ledger: defineTable({
    accountId: v.id("accounts"),
    type: ledgerType,
    amount: v.string(),
    balanceAfter: v.string(),
    refId: v.union(v.string(), v.null()),
    note: v.union(v.string(), v.null()),
  }).index("by_account", ["accountId"]),

  notifications: defineTable({
    accountId: v.id("accounts"),
    kind: notificationKind,
    title: v.string(),
    body: v.string(),
    symbol: v.union(v.string(), v.null()),
    refId: v.union(v.string(), v.null()),
    read: v.boolean(),
  })
    .index("by_account", ["accountId"])
    .index("by_account_read", ["accountId", "read"]),

  payments: defineTable(paymentFields)
    .index("by_order", ["orderId"])
    .index("by_account", ["accountId"]),

  idempotency: defineTable({
    accountId: v.id("accounts"),
    key: v.string(),
    response: v.string(),
  }).index("by_account_key", ["accountId", "key"]),

  candles: defineTable({
    symbol: v.string(),
    tf: timeframe,
    ...candleFields,
  }).index("by_symbol_tf_time", ["symbol", "tf", "time"]),

  historyMeta: defineTable({
    symbol: v.string(),
    tf: timeframe,
    /** When the latest bars were last fetched from the provider (ms), 0 = never. */
    syncedAt: v.number(),
    /** Provider bucket alignment in seconds (e.g. daily bars starting 22:00 UTC). */
    offset: v.number(),
    exhausted: v.boolean(),
    /** A provider fetch is queued or running since this time (ms). */
    pendingSince: v.union(v.number(), v.null()),
    /** Last failed fetch (ms): failures cool down before retrying. */
    failedAt: v.union(v.number(), v.null()),
  }).index("by_symbol_tf", ["symbol", "tf"]),

  /** One row per app install; heartbeats keep the market feed running. */
  presence: defineTable({
    clientId: v.string(),
    accountId: v.union(v.id("accounts"), v.null()),
    focus: v.array(v.string()),
    seenAt: v.number(),
  })
    .index("by_client", ["clientId"])
    .index("by_seenAt", ["seenAt"]),

  /** Single document: every symbol's latest quote plus feed status. Written by the feed each second. */
  board: defineTable({
    quotes: v.record(v.string(), boardQuote),
    /** Symbols on the live stream right now, and since when (ms). */
    live: v.record(v.string(), v.number()),
    /** Recently focused symbols, newest first (keeps live slots stable). */
    recent: v.array(v.string()),
    feed: v.object({
      provider: v.union(v.literal("alltick"), v.literal("mock")),
      plan: v.string(),
      maxLive: v.union(v.number(), v.null()),
      runnerId: v.union(v.string(), v.null()),
      heartbeatAt: v.number(),
      connected: v.boolean(),
      outage: v.boolean(),
      nextMaintenanceAt: v.number(),
    }),
  }),

  /** Small shared state: the provider REST rate gate. */
  kv: defineTable({
    key: v.string(),
    nextAt: v.number(),
    day: v.string(),
    count: v.number(),
  }).index("by_key", ["key"]),
});
