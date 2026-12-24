import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Money and prices are decimal strings everywhere; only decimal.js touches them.

/** Bank account users can pay into (see lib/upi.ts BankAccount). */
export const bankAccountV = v.object({ holder: v.string(), accountNumber: v.string(), ifsc: v.string(), bankName: v.string(), branch: v.string() });
export const cryptoDepositV = v.object({ network: v.string(), address: v.string() });
/** A bank account a user withdraws to (see lib/upi.ts PayoutAccount). */
export const payoutAccountV = v.object({ holder: v.string(), accountNumber: v.string(), ifsc: v.string() });
/** A USDT address a user withdraws to (see lib/upi.ts cleanCryptoAddress). */
export const cryptoPayoutV = v.object({ network: v.string(), address: v.string() });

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
  v.literal("admin"),
  v.literal("outage"),
);
export const accountType = v.union(v.literal("standard"), v.literal("zero"), v.literal("raw"));
const bidAsk = v.object({ bid: v.string(), ask: v.string() });
const tierPricingV = v.object({ spreadPoints: v.optional(v.number()), commissionPerSide: v.optional(v.string()) });
export const ledgerType = v.union(
  v.literal("DEPOSIT"),
  v.literal("WITHDRAWAL"),
  v.literal("TRADE_PNL"),
  v.literal("COMMISSION"),
  v.literal("RESET"),
  /** Virtual credit or debit by an admin. Never linked to a payment; the note carries the reason. */
  v.literal("ADMIN_ADJUSTMENT"),
  /** The two halves of a transfer between two wallets of the same user; refId is the transfer id. */
  v.literal("TRANSFER_IN"),
  v.literal("TRANSFER_OUT"),
);
export const withdrawalStatus = v.union(v.literal("pending"), v.literal("paid"), v.literal("rejected"));
/** A user's one cash hub ("fiat") versus the trading wallets they create. */
export const walletKind = v.union(v.literal("fiat"), v.literal("trading"));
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
  v.literal("funds_withdrawn"),
  v.literal("account_reset"),
  v.literal("pro_activated"),
  v.literal("pro_granted"),
  v.literal("admin_message"),
  v.literal("announcement"),
  v.literal("support_reply"),
  v.literal("kyc_approved"),
  v.literal("kyc_rejected"),
);
/** XN Markets Pro passes and funds deposits, paid by direct UPI. Pro unlocks app features only. */
export const paymentStatus = v.union(
  v.literal("created"),
  v.literal("paid"),
  v.literal("failed"),
  v.literal("refunded"),
  v.literal("partially_refunded"),
);
/** One row per order (direct UPI; older rows are Razorpay orders). Amounts are in paise. */
export const paymentFields = {
  accountId: v.id("accounts"),
  /** Plan code from the `plans` table ("month" and "year" are the original two), or "funds" for a demo-funds deposit. */
  plan: v.string(),
  amount: v.number(),
  currency: v.literal("INR"),
  orderId: v.string(),
  status: paymentStatus,
  paymentId: v.union(v.string(), v.null()),
  method: v.union(v.string(), v.null()),
  paidAt: v.union(v.number(), v.null()),
  /** Order time (ms) when it differs from _creationTime (seeded demo history). */
  createdAt: v.optional(v.number()),
  /** Pro days this payment buys, fixed when the order is created (price changes apply to new orders only). */
  days: v.optional(v.number()),
  /** Plan price before the coupon (paise). */
  listAmount: v.optional(v.number()),
  couponId: v.optional(v.id("coupons")),
  amountRefunded: v.optional(v.number()),
  /** Pro days already taken back by refunds with "revoke", so a second refund can't take them again. */
  daysRevoked: v.optional(v.number()),
  /** Gateway fee and GST on it (paise): only on older Razorpay payments. */
  fee: v.optional(v.number()),
  tax: v.optional(v.number()),
  /** Virtual USD a "funds" payment credits to the demo balance, fixed when the order is created. */
  credit: v.optional(v.string()),
  /** How it was paid. "upi" = direct UPI to our merchant VPA, confirmed by an admin (every new order). Unset = an older Razorpay order. */
  provider: v.optional(v.union(v.literal("razorpay"), v.literal("upi"))),
  /** UPI: the 12-digit UTR the user entered after paying. Unique across payments. */
  utr: v.optional(v.string()),
  /** UPI: when the user submitted the UTR (the order then waits for admin review). */
  submittedAt: v.optional(v.number()),
  /** UPI: screenshot of the payment the user uploaded with the UTR. */
  proofId: v.optional(v.id("_storage")),
  /** UPI: the user closed this card in the app (cancelled before paying, or dismissed a rejection). */
  dismissedAt: v.optional(v.number()),
  /** UPI: why an admin rejected it, shown to the user. */
  rejectReason: v.optional(v.string()),
};
export const role = v.union(
  v.literal("owner"),
  v.literal("admin"),
  v.literal("support"),
  v.literal("finance"),
  v.literal("viewer"),
);
export const legalDocType = v.union(
  v.literal("terms"),
  v.literal("privacy"),
  v.literal("refund"),
  v.literal("simulator_notice"),
);
export const audience = v.union(v.literal("all"), v.literal("pro"), v.literal("non_pro"));
/** Who a broadcast goes to. */
export const segment = v.union(
  v.object({ kind: v.literal("all") }),
  v.object({ kind: v.literal("pro") }),
  v.object({ kind: v.literal("non_pro") }),
  v.object({ kind: v.literal("inactive"), days: v.number() }),
  v.object({ kind: v.literal("open_positions") }),
  v.object({ kind: v.literal("signed_up"), from: v.number(), to: v.number() }),
  v.object({ kind: v.literal("accounts"), numbers: v.array(v.string()) }),
);
export const ticketStatus = v.union(v.literal("open"), v.literal("pending"), v.literal("resolved"));
export const ticketPriority = v.union(v.literal("low"), v.literal("normal"), v.literal("high"), v.literal("urgent"));
export const ticketCategory = v.union(
  v.literal("account"),
  v.literal("trading"),
  v.literal("pro"),
  v.literal("bug"),
  v.literal("feedback"),
  v.literal("other"),
);
export const refundStatus = v.union(v.literal("pending"), v.literal("processed"), v.literal("failed"));
export const alertKind = v.union(
  v.literal("payment_not_activated"),
  v.literal("webhook_invalid_signature"),
  v.literal("refund_failed"),
  v.literal("webhook_error"),
  v.literal("feed_simulated_on_prod"),
);
export const activityKind = v.union(
  v.literal("signup"),
  v.literal("pro_purchase"),
  v.literal("deposit"),
  v.literal("refund"),
  v.literal("block"),
  v.literal("unblock"),
  v.literal("ticket"),
  v.literal("pro_grant"),
  v.literal("kyc_submitted"),
);
export const exportKind = v.union(
  v.literal("users"),
  v.literal("trades"),
  v.literal("ledger"),
  v.literal("payments"),
  v.literal("refunds"),
  v.literal("revenue_daily"),
  v.literal("revenue_monthly"),
  v.literal("audit"),
);
/** Unset on an account = "none" (never submitted). */
export const kycStatus = v.union(v.literal("none"), v.literal("pending"), v.literal("approved"), v.literal("rejected"));
export const kycReviewStatus = v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"));
export const kycIdType = v.union(v.literal("aadhaar"), v.literal("passport"), v.literal("pan"), v.literal("driving_licence"));
/** What the user filled in. Option fields hold codes from @protrade/shared's KYC lists. */
export const kycDetailsFields = {
  fullName: v.string(),
  /** Mobile number from the KYC form (E.164, not SMS-verified). Missing on older submissions. */
  phone: v.optional(v.string()),
  /** YYYY-MM-DD. */
  dateOfBirth: v.string(),
  gender: v.string(),
  nationality: v.string(),
  country: v.string(),
  employmentStatus: v.string(),
  occupation: v.string(),
  sourceOfFunds: v.string(),
  annualIncome: v.string(),
  idType: kycIdType,
};

/** Master Admin corrections. entry_price / volume change the open position; the rest post to the ledger. */
export const correctionKind = v.union(
  v.literal("entry_price"),
  v.literal("volume"),
  v.literal("swap"),
  v.literal("commission"),
  v.literal("pnl"),
);
export const correctionStatus = v.union(v.literal("pending"), v.literal("applied"), v.literal("rejected"), v.literal("failed"));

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
  /** Zero Spread and Raw Spread account quotes (bid/ask above are Standard). */
  tiers: v.optional(v.object({ zero: bidAsk, raw: bidAsk })),
  /** Provider (market) prices before markup. Unset on quotes stored before this was recorded. */
  rawBid: v.optional(v.string()),
  rawAsk: v.optional(v.string()),
  /** Legacy: Standard markup in points, from before account types. */
  markupPoints: v.optional(v.number()),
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

/** A client's own deposit / withdrawal limits. Unset fields use the platform defaults. */
export const depositLimitsV = v.object({
  /** Smallest UPI / bank deposit, in dollars (charged in rupees at the deposit rate). */
  upiMinUsd: v.optional(v.number()),
  /** Largest UPI / bank deposit, in whole rupees. */
  upiMaxInr: v.optional(v.number()),
  /** Smallest and largest crypto deposit, in USDT. */
  cryptoMinUsd: v.optional(v.number()),
  cryptoMaxUsd: v.optional(v.number()),
  /** Smallest and largest withdrawal, in dollars. */
  withdrawMinUsd: v.optional(v.number()),
  withdrawMaxUsd: v.optional(v.number()),
  /** Smallest amount per deposit / transfer into a trading wallet of each type, in dollars. */
  standardMinUsd: v.optional(v.number()),
  zeroMinUsd: v.optional(v.number()),
  rawMinUsd: v.optional(v.number()),
});

/** One spread rule (see SpreadRule in @protrade/shared). symbol null = every symbol without its own rule. */
export const spreadRuleV = v.object({
  symbol: v.union(v.string(), v.null()),
  mode: v.union(v.literal("floating"), v.literal("fixed")),
  unit: v.union(v.literal("points"), v.literal("pips")),
  value: v.number(),
});
/** A symbol's own spread settings, as kept in the spread history. */
export const symbolSpreadV = v.object({
  spreadType: v.union(v.literal("floating"), v.literal("fixed")),
  standard: v.number(),
  zero: v.number(),
  raw: v.number(),
  minSpreadPoints: v.number(),
  maxSpreadPoints: v.union(v.number(), v.null()),
  newsSpreadPoints: v.number(),
  rolloverSpreadPoints: v.number(),
  /** The symbol's additional spread for all clients. */
  rule: v.union(spreadRuleV, v.null()),
});
/** Everything one spread change can touch, before and after it. */
export const spreadStateV = v.union(
  v.object({ scope: v.literal("global"), enabled: v.boolean(), rule: v.union(spreadRuleV, v.null()) }),
  v.object({ scope: v.literal("symbol"), spread: symbolSpreadV }),
  v.object({ scope: v.literal("group"), name: v.string(), rules: v.array(spreadRuleV) }),
  v.object({ scope: v.literal("client"), groupId: v.union(v.id("spreadGroups"), v.null()), groupName: v.union(v.string(), v.null()), rules: v.array(spreadRuleV) }),
);
export const spreadScope = v.union(v.literal("global"), v.literal("symbol"), v.literal("group"), v.literal("client"));

export default defineSchema({
  accounts: defineTable({
    number: v.string(),
    /**
     * Unset on rows from before wallets existed, which are trading wallets. Each owner has exactly
     * one "fiat" wallet: deposits land there, withdrawals leave from it, and it never trades.
     */
    kind: v.optional(walletKind),
    /** True on the user's practice (demo) trading wallet. Unset = a live wallet. */
    demo: v.optional(v.boolean()),
    /** User-set wallet name. Unset = show the generated label (account type + number). */
    label: v.optional(v.string()),
    /**
     * True on a trading wallet the user opened themselves, after signing up. Their first wallet and
     * their fiat wallet are not "opened", which is how the sign-up metrics count one row per person
     * however many extra wallets they go on to open.
     */
    opened: v.optional(v.boolean()),
    /**
     * True on a trading wallet the user archived: it leaves their Real / Demo lists, can't open trades
     * or receive transfers, and comes back with "Enable". Money can still be moved out of it.
     */
    archived: v.optional(v.boolean()),
    leverage: v.number(),
    balance: v.string(),
    status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
    marginCallLevel: v.string(),
    stopOutLevel: v.string(),
    marginCallActive: v.boolean(),
    /** XN Markets Pro is active until this time (ms). Unset = never bought. */
    proUntil: v.optional(v.number()),
    /** Clerk user (token identifier) that owns the account. Unset = a pre-login device account. */
    owner: v.optional(v.string()),
    /** The owner's phone number when the account was claimed (display only). */
    phone: v.optional(v.string()),
    /** Sign-up time (ms). Equals _creationTime except for seeded demo accounts. Unset only on rows from before it existed. */
    createdAt: v.optional(v.number()),
    /** Last app heartbeat (ms), written at most every 10 minutes. */
    lastSeenAt: v.optional(v.number()),
    /** App version from the last heartbeat. */
    appVersion: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    /** Closed trades and their summed virtual P/L, kept by the engine for the admin lists. */
    tradeCount: v.optional(v.number()),
    /** Chosen by the user; unset = not chosen yet, priced as Standard. */
    accountType: v.optional(accountType),
    realizedPnl: v.optional(v.string()),
    /** First real Pro payment (ms); drives conversion and ARPPU. */
    firstPaidAt: v.optional(v.number()),
    /** Set when the user was erased under a DPDP request: phone anonymised, Clerk user deleted. */
    erasedAt: v.optional(v.number()),
    /** Fake demo data from admin.seed.demo (no Clerk user behind it). */
    seeded: v.optional(v.boolean()),
    /** Account number, phone digits and Clerk id, for admin search. */
    search: v.optional(v.string()),
    /** Identity verification. Unset = never submitted. Trading and deposits need "approved". */
    kycStatus: v.optional(kycStatus),
    /**
     * Set by a Master Admin: no new orders (market or pending) while true. Unlike BLOCKED, the user
     * can still sign in, close positions, modify SL/TP, cancel orders and move funds.
     */
    tradingDisabled: v.optional(v.boolean()),
    /**
     * Set by an admin on the client's fiat wallet: this client's own deposit and withdrawal limits.
     * Each unset field uses the platform default (lib/clientLimits.ts). Applies to all their wallets.
     */
    depositLimits: v.optional(depositLimitsV),
  })
    .index("by_number", ["number"])
    .index("by_owner", ["owner"])
    .index("by_createdAt", ["createdAt"])
    .index("by_phone", ["phone"])
    .index("by_status", ["status"])
    .index("by_proUntil", ["proUntil"])
    .index("by_lastSeenAt", ["lastSeenAt"])
    .searchIndex("search", { searchField: "search", filterFields: ["status"] }),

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
    /** Commission charged on opening. */
    commission: v.string(),
    /** Rate it opened with, USD per lot per side; the closing side uses it too. Unset on old rows (no closing side). */
    commissionPerSide: v.optional(v.string()),
    /** (Ask − Bid) × contract size × lots at opening, USD. */
    spreadCost: v.optional(v.string()),
    swap: v.string(),
    /** The account type it was opened under; it's valued on that type's quotes. Unset = Standard. */
    accountType: v.optional(accountType),
    openedAt: v.number(),
    /** The price it actually filled at, set the first time an admin corrects openPrice. The executions row stays as filled. */
    originalOpenPrice: v.optional(v.string()),
    /** The volume it opened with, set the first time the volume changes (partial close or correction). */
    originalLots: v.optional(v.string()),
    /** Volume already closed by partial closes. */
    closedLots: v.optional(v.string()),
    /** Gross P/L booked by partial closes so far. */
    realizedPnl: v.optional(v.string()),
  })
    .index("by_account", ["accountId"])
    .index("by_symbol", ["symbol"])
    .index("by_openedAt", ["openedAt"])
    .index("by_ticket", ["ticket"]),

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
    accountType: v.optional(accountType),
    createdAt: v.number(),
  })
    .index("by_account", ["accountId"])
    .index("by_symbol", ["symbol"])
    .index("by_expiry", ["expiresAt"])
    .index("by_createdAt", ["createdAt"]),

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
    /** Opening plus closing commission. */
    commission: v.string(),
    spreadCost: v.optional(v.string()),
    swap: v.string(),
    /** Gross P/L from the price move; net = profit − commission + swap. */
    profit: v.string(),
    accountType: v.optional(accountType),
    openedAt: v.number(),
    closedAt: v.number(),
    reason: closeReason,
    /** True when this trade closed only part of the position; the rest stayed open under the same ticket. */
    partial: v.optional(v.boolean()),
  })
    .index("by_account_closedAt", ["accountId", "closedAt"])
    .index("by_account_symbol_closedAt", ["accountId", "symbol", "closedAt"])
    .index("by_closedAt", ["closedAt"])
    .index("by_openedAt", ["openedAt"])
    .index("by_symbol_closedAt", ["symbol", "closedAt"])
    .index("by_positionTicket", ["positionTicket"]),

  ledger: defineTable({
    accountId: v.id("accounts"),
    type: ledgerType,
    amount: v.string(),
    balanceAfter: v.string(),
    refId: v.union(v.string(), v.null()),
    note: v.union(v.string(), v.null()),
    /** Entry time (ms) when it differs from _creationTime (seeded demo history). */
    at: v.optional(v.number()),
    /** WITHDRAWAL only: the bank account it was sent to, copied at the time (payoutAccounts). */
    payout: v.optional(payoutAccountV),
    /** WITHDRAWAL only: the USDT address it was sent to, copied at the time (cryptoPayouts). 1 USDT per $1. */
    cryptoPayout: v.optional(cryptoPayoutV),
    /** WITHDRAWAL only: the rupee amount owed at the withdrawal rate, e.g. "4750.00". */
    inr: v.optional(v.string()),
    /**
     * WITHDRAWAL only: where the request stands. The money leaves the wallet when it is requested
     * (so it can't be traded away) and only goes back if an admin rejects it. Older rows have no
     * value and count as paid.
     */
    withdrawal: v.optional(withdrawalStatus),
    /** WITHDRAWAL only: why an admin rejected it (shown to the user). */
    rejectReason: v.optional(v.string()),
    /** WITHDRAWAL only: when an admin approved or rejected it. */
    reviewedAt: v.optional(v.number()),
  })
    .index("by_account", ["accountId"])
    .index("by_account_and_type", ["accountId", "type"])
    .index("by_withdrawal", ["withdrawal"]),

  notifications: defineTable({
    accountId: v.id("accounts"),
    kind: notificationKind,
    title: v.string(),
    body: v.string(),
    symbol: v.union(v.string(), v.null()),
    refId: v.union(v.string(), v.null()),
    read: v.boolean(),
    /** App screen to open when tapped (e.g. "/pro"). */
    route: v.optional(v.string()),
    /** The broadcast that sent it, if any. */
    broadcastId: v.optional(v.id("broadcasts")),
  })
    .index("by_account", ["accountId"])
    .index("by_account_read", ["accountId", "read"]),

  payments: defineTable(paymentFields)
    .index("by_order", ["orderId"])
    .index("by_account", ["accountId"])
    .index("by_payment", ["paymentId"])
    .index("by_status", ["status"])
    .index("by_paidAt", ["paidAt"])
    .index("by_coupon", ["couponId"])
    .index("by_utr", ["utr"]),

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
    appVersion: v.optional(v.string()),
    /** Start of the current session: set when a heartbeat arrives after the client was offline. */
    onlineSince: v.optional(v.number()),
  })
    .index("by_client", ["clientId"])
    .index("by_seenAt", ["seenAt"])
    .index("by_account", ["accountId"]),

  /**
   * One row per admin while a console page that shows prices is open. Like `presence`, it keeps the
   * market feed running (so admins can trade and close for clients who are offline), and its focus
   * claims live slots ahead of everything else. Not counted as clients online.
   */
  adminPresence: defineTable({
    adminId: v.id("admins"),
    focus: v.array(v.string()),
    seenAt: v.number(),
  })
    .index("by_admin", ["adminId"])
    .index("by_seenAt", ["seenAt"]),

  /**
   * Single document: every symbol's latest quote plus feed status. Written by the feed several times
   * a second, so it is kept small. Go through readBoard / ensureBoard / saveBoard, never ctx.db.
   */
  board: defineTable({
    /** Legacy: quotes stored before `packed`. Emptied on the next save. */
    quotes: v.record(v.string(), boardQuote),
    /** Symbol → quote, in the compact form of lib/boardCodec. */
    packed: v.optional(v.record(v.string(), v.string())),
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

  /**
   * Single document: the parts of the board every app watches that rarely change, so
   * `market.status` doesn't re-read the whole board on every tick. Written by saveBoard.
   */
  feedStatus: defineTable({
    liveSymbols: v.array(v.string()),
    connected: v.boolean(),
    outage: v.boolean(),
  }),

  // ---------------- admin ----------------

  admins: defineTable({
    /** Set on the admin's first sign-in (Clerk issuer + user id). */
    tokenIdentifier: v.optional(v.string()),
    email: v.string(),
    name: v.string(),
    role,
    active: v.boolean(),
    invitedBy: v.union(v.id("admins"), v.null()),
    createdAt: v.number(),
    lastSeenAt: v.union(v.number(), v.null()),
    /** From Clerk, refreshed on sign-in. */
    twoFactor: v.optional(v.boolean()),
    clerkUserId: v.optional(v.string()),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"])
    .index("by_role", ["role"]),

  /** Append-only: nothing ever edits or deletes a row. */
  adminAudit: defineTable({
    adminId: v.union(v.id("admins"), v.null()),
    adminEmail: v.string(),
    adminRole: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    /** Only the changed fields. */
    before: v.optional(v.any()),
    after: v.optional(v.any()),
    reason: v.optional(v.string()),
    /** Clerk session id (Clerk keeps the IP and device per session). */
    sessionId: v.optional(v.string()),
  })
    .index("by_admin", ["adminId"])
    .index("by_action", ["action"])
    .index("by_target", ["targetType", "targetId"]),

  adminNotes: defineTable({
    accountId: v.id("accounts"),
    adminId: v.id("admins"),
    body: v.string(),
    tags: v.array(v.string()),
    pinned: v.boolean(),
    createdAt: v.number(),
  }).index("by_account", ["accountId"]),

  plans: defineTable({
    code: v.string(),
    name: v.string(),
    durationDays: v.number(),
    /** Paise. */
    priceInr: v.number(),
    active: v.boolean(),
    sortOrder: v.number(),
    badge: v.union(v.string(), v.null()),
    featureBullets: v.array(v.string()),
  })
    .index("by_code", ["code"])
    .index("by_sort", ["sortOrder"]),

  coupons: defineTable({
    code: v.string(),
    percentOff: v.union(v.number(), v.null()),
    /** Paise. */
    amountOff: v.union(v.number(), v.null()),
    validFrom: v.union(v.number(), v.null()),
    validTo: v.union(v.number(), v.null()),
    maxRedemptions: v.union(v.number(), v.null()),
    perUserLimit: v.union(v.number(), v.null()),
    /** Empty = every plan. */
    planCodes: v.array(v.string()),
    active: v.boolean(),
    redemptions: v.number(),
    createdBy: v.id("admins"),
  }).index("by_code", ["code"]),

  couponRedemptions: defineTable({
    couponId: v.id("coupons"),
    accountId: v.id("accounts"),
    paymentId: v.id("payments"),
    /** Discount given (paise). */
    discount: v.number(),
  })
    .index("by_coupon", ["couponId"])
    .index("by_coupon_account", ["couponId", "accountId"]),

  refunds: defineTable({
    paymentId: v.id("payments"),
    accountId: v.id("accounts"),
    /** Set on older refunds made through Razorpay. */
    razorpayRefundId: v.union(v.string(), v.null()),
    /** UTR of a manual UPI refund, when the admin entered it. */
    reference: v.optional(v.string()),
    /** Paise. */
    amount: v.number(),
    status: refundStatus,
    reason: v.string(),
    proAction: v.union(v.literal("revoke"), v.literal("keep")),
    /** Pro days this refund took back. */
    daysRevoked: v.number(),
    adminId: v.union(v.id("admins"), v.null()),
    createdAt: v.number(),
    processedAt: v.union(v.number(), v.null()),
    /** So a double-submitted refund is recorded once. */
    idempotencyKey: v.string(),
    error: v.union(v.string(), v.null()),
  })
    .index("by_payment", ["paymentId"])
    .index("by_rzp", ["razorpayRefundId"])
    .index("by_key", ["idempotencyKey"])
    .index("by_status", ["status"])
    .index("by_account", ["accountId"]),

  /** History: Razorpay webhooks received before payments moved to direct UPI. Nothing writes here now. */
  webhookEvents: defineTable({
    event: v.string(),
    signatureValid: v.boolean(),
    orderId: v.union(v.string(), v.null()),
    paymentId: v.union(v.string(), v.null()),
    refundId: v.union(v.string(), v.null()),
    /** received → then what processing did. */
    result: v.string(),
    payload: v.string(),
    replays: v.optional(v.number()),
  })
    .index("by_order", ["orderId"])
    .index("by_payment", ["paymentId"])
    .index("by_signature", ["signatureValid"]),

  /** Problems that need a person: shown on the dashboard until resolved. */
  alerts: defineTable({
    kind: alertKind,
    message: v.string(),
    refType: v.string(),
    refId: v.string(),
    resolvedAt: v.union(v.number(), v.null()),
    resolvedBy: v.union(v.id("admins"), v.null()),
  })
    .index("by_resolved", ["resolvedAt"])
    .index("by_ref", ["refType", "refId"]),

  /**
   * Admin overrides per symbol. A field that's unset (or null for the nullable legacy ones) uses the
   * default from @protrade/shared.
   */
  symbolSettings: defineTable({
    symbol: v.string(),
    tradingPaused: v.boolean(),
    /** Legacy: Standard markup in points, from before account types. `pricing.standard` wins. */
    spreadMarkupPoints: v.union(v.number(), v.null()),
    /** Legacy: one-off commission per lot, unused since account types. */
    commissionPerLot: v.union(v.string(), v.null()),
    maxLeverage: v.union(v.number(), v.null()),
    spreadType: v.optional(v.union(v.literal("floating"), v.literal("fixed"))),
    pricing: v.optional(v.object({ standard: v.optional(tierPricingV), zero: v.optional(tierPricingV), raw: v.optional(tierPricingV) })),
    minSpreadPoints: v.optional(v.number()),
    /** Null = no cap. */
    maxSpreadPoints: v.optional(v.union(v.number(), v.null())),
    newsSpreadPoints: v.optional(v.number()),
    rolloverSpreadPoints: v.optional(v.number()),
    /** News mode is on until this time (ms). */
    newsUntil: v.optional(v.union(v.number(), v.null())),
    minLot: v.optional(v.string()),
    maxLot: v.optional(v.string()),
    /** Null = session hours only. */
    tradingHours: v.optional(v.union(v.object({ from: v.string(), to: v.string() }), v.null())),
    note: v.union(v.string(), v.null()),
    updatedAt: v.number(),
  }).index("by_symbol", ["symbol"]),

  /**
   * Spread control for all clients (single document). `enabled` switches only the all-symbols default
   * (the rule with symbol null); a symbol's own additional spread applies either way.
   */
  spreadGlobal: defineTable({ enabled: v.boolean(), rules: v.array(spreadRuleV), updatedAt: v.number() }),

  /** Client groups with their own spread. They win over the global rules. */
  spreadGroups: defineTable({
    name: v.string(),
    /** Lower-cased, so names are unique whatever their case. */
    nameKey: v.string(),
    rules: v.array(spreadRuleV),
    updatedAt: v.number(),
  }).index("by_nameKey", ["nameKey"]),

  /**
   * One row per client who is in a spread group or has their own rules (which win over the group's).
   * Covers all the client's wallets, including ones opened later, so it's keyed by the person.
   */
  spreadClients: defineTable({
    /** accounts.owner, or the account id for a device account without one. */
    clientKey: v.string(),
    /** The client's fiat wallet, for display and links. */
    accountId: v.id("accounts"),
    groupId: v.union(v.id("spreadGroups"), v.null()),
    rules: v.array(spreadRuleV),
    updatedAt: v.number(),
  })
    .index("by_clientKey", ["clientKey"])
    .index("by_groupId", ["groupId"]),

  /** Append-only spread history: who changed what, when, from what to what. A row can be restored. */
  spreadChanges: defineTable({
    scope: spreadScope,
    /** "all", the symbol, the group id or the client's fiat wallet id. */
    target: v.string(),
    label: v.string(),
    /** Null = the group was created. */
    before: v.union(spreadStateV, v.null()),
    /** Null = the group was deleted. */
    after: v.union(spreadStateV, v.null()),
    adminId: v.id("admins"),
    adminEmail: v.string(),
    reason: v.string(),
    /** Set when this change restored the values from before an earlier one. */
    restoredFrom: v.union(v.id("spreadChanges"), v.null()),
  })
    .index("by_scope", ["scope"])
    .index("by_scope_and_target", ["scope", "target"]),

  /** Single document. */
  appConfig: defineTable({
    maintenance: v.object({ on: v.boolean(), message: v.string() }),
    minAppVersion: v.string(),
    demoStartingBalance: v.string(),
    defaultLeverage: v.number(),
    leverageOptions: v.array(v.number()),
    maxVirtualBalance: v.string(),
    proEnabled: v.boolean(),
    couponsEnabled: v.boolean(),
    supportEmail: v.string(),
    supportPhone: v.string(),
    supportWhatsApp: v.string(),
    /** Trading and deposits need approved KYC. Unset = on. */
    kycRequired: v.optional(v.boolean()),
    /** UPI ID payments go to, set by an admin. Unset = UPI_VPA env, then the built-in default. */
    upiVpa: v.optional(v.string()),
    /** Payee name in the UPI app. Unset = UPI_PAYEE_NAME env, then "XN Markets". */
    upiPayee: v.optional(v.string()),
    /** Payment QR image an admin uploaded, shown on the app's payment card. */
    upiQrId: v.optional(v.id("_storage")),
    /** Bank account users can pay into (NEFT / IMPS / RTGS), shown under the UPI ID. Set by an admin. */
    bankAccount: v.optional(bankAccountV),
    /** Crypto (USDT) address users can deposit to, e.g. { network: "TRC20", address: "T…" }. Unset = crypto deposits hidden. Set by an admin. */
    cryptoDeposit: v.optional(cryptoDepositV),
    /** Crypto deposit QR image an admin uploaded, shown instead of the QR the app builds from the address. */
    cryptoQrId: v.optional(v.id("_storage")),
    /** Deposit exchange rate: rupees per $1 credited, e.g. "85". Unset = 85. Set by an admin. */
    inrPerUsd: v.optional(v.string()),
    /** Withdrawal exchange rate: rupees paid out per $1 withdrawn, e.g. "83". Unset = the deposit rate. Set by an admin. */
    withdrawInrPerUsd: v.optional(v.string()),
    /** Where new withdrawal requests are emailed, set on Payments → Withdrawals. Unset = the built-in default (lib/appConfig.ts); "" = off. */
    withdrawalAlertEmail: v.optional(v.string()),
    /** App-wide deposit / withdrawal limits for all users, set by an admin. Unset fields use the built-in defaults; a client's own limits win over these. */
    depositLimits: v.optional(depositLimitsV),
  }),

  legalDocs: defineTable({
    type: legalDocType,
    version: v.number(),
    title: v.string(),
    bodyMarkdown: v.string(),
    publishedAt: v.number(),
    publishedBy: v.union(v.id("admins"), v.null()),
    /** Short summary of what changed, shown in version history. */
    changeNote: v.optional(v.string()),
  }).index("by_type_version", ["type", "version"]),

  termsAcceptances: defineTable({
    accountId: v.id("accounts"),
    docType: legalDocType,
    version: v.number(),
    acceptedAt: v.number(),
  })
    .index("by_account_doc", ["accountId", "docType", "version"])
    .index("by_doc_version", ["docType", "version"]),

  announcements: defineTable({
    title: v.string(),
    body: v.string(),
    ctaLabel: v.union(v.string(), v.null()),
    ctaRoute: v.union(v.string(), v.null()),
    audience,
    startsAt: v.number(),
    endsAt: v.union(v.number(), v.null()),
    active: v.boolean(),
    createdBy: v.union(v.id("admins"), v.null()),
  }).index("by_active", ["active"]),

  broadcasts: defineTable({
    title: v.string(),
    body: v.string(),
    route: v.union(v.string(), v.null()),
    segment,
    scheduledAt: v.number(),
    status: v.union(
      v.literal("scheduled"),
      v.literal("sending"),
      v.literal("done"),
      v.literal("cancelled"),
    ),
    /** Accounts matching the segment so far; final once status is done. */
    targetCount: v.number(),
    sentCount: v.number(),
    /** Accounts examined so far and the total to examine (progress). */
    scanned: v.number(),
    toScan: v.number(),
    cursor: v.union(v.string(), v.null()),
    createdBy: v.union(v.id("admins"), v.null()),
    finishedAt: v.union(v.number(), v.null()),
  }).index("by_status", ["status"]),

  supportTickets: defineTable({
    accountId: v.id("accounts"),
    category: ticketCategory,
    subject: v.string(),
    status: ticketStatus,
    assigneeId: v.union(v.id("admins"), v.null()),
    priority: ticketPriority,
    createdAt: v.number(),
    updatedAt: v.number(),
    /** First admin reply (SLA). */
    firstResponseAt: v.union(v.number(), v.null()),
    /** The user wrote last and nobody has answered yet. */
    awaitingAdmin: v.boolean(),
  })
    .index("by_account", ["accountId"])
    .index("by_status_created", ["status", "createdAt"])
    .index("by_updated", ["updatedAt"])
    .index("by_assignee", ["assigneeId", "status"]),

  ticketMessages: defineTable({
    ticketId: v.id("supportTickets"),
    from: v.union(v.literal("user"), v.literal("admin")),
    adminId: v.union(v.id("admins"), v.null()),
    body: v.string(),
    createdAt: v.number(),
  }).index("by_ticket", ["ticketId"]),

  savedReplies: defineTable({
    title: v.string(),
    body: v.string(),
    createdBy: v.id("admins"),
  }),

  /** One row per IST day. Amounts in paise; virtual notional in USD. */
  dailyStats: defineTable({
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
    openPositions: v.number(),
    revenueByPlan: v.record(v.string(), v.number()),
    purchasesByPlan: v.record(v.string(), v.number()),
    revenueByMethod: v.record(v.string(), v.number()),
    revenueByCoupon: v.record(v.string(), v.number()),
    fees: v.number(),
    tax: v.number(),
    lotsBySymbol: v.record(v.string(), v.number()),
    /** Repeat purchases by accounts that had paid before (renewals). */
    renewals: v.number(),
    computedAt: v.number(),
  }).index("by_day", ["day"]),

  /** One row per account per IST day it opened the app (DAU / MAU). */
  activeDays: defineTable({
    accountId: v.id("accounts"),
    day: v.string(),
  })
    .index("by_day", ["day"])
    .index("by_account_day", ["accountId", "day"]),

  /** Margin calls and stop-outs, written by the engine. */
  /**
   * One row per fill (a position opening or closing): the market quote, the client quote with
   * markup, the markup and the executed price, so any fill can be explained later.
   */
  executions: defineTable({
    accountId: v.id("accounts"),
    /** Null on a rejected request. */
    ticket: v.union(v.string(), v.null()),
    symbol: v.string(),
    side,
    lots: v.string(),
    action: v.union(v.literal("open"), v.literal("close"), v.literal("reject")),
    accountType: v.optional(accountType),
    /** Opens: "market" or "pending". Closes: the close reason. */
    reason: v.union(v.literal("market"), v.literal("pending"), closeReason),
    /** Market quote before markup; null when the quote predates this log or there was no quote. */
    rawBid: v.union(v.string(), v.null()),
    rawAsk: v.union(v.string(), v.null()),
    /** Client quote after markup; null when the position closed without a quote (reset at open price). */
    bid: v.union(v.string(), v.null()),
    ask: v.union(v.string(), v.null()),
    markupPoints: v.union(v.number(), v.null()),
    /** Executed price; null on a rejected request. */
    price: v.union(v.string(), v.null()),
    /** The price the fill was asked at: what the user saw (market), the order price (pending), the SL / TP level. */
    requestedPrice: v.optional(v.union(v.string(), v.null())),
    /** Executed vs requested, in price; positive = worse for the user. */
    slippage: v.optional(v.union(v.string(), v.null())),
    /** Commission charged on this side (USD). */
    commission: v.optional(v.string()),
    rejectCode: v.optional(v.string()),
    message: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_at", ["at"])
    .index("by_symbol_at", ["symbol", "at"])
    .index("by_ticket", ["ticket"]),

  riskEvents: defineTable({
    accountId: v.id("accounts"),
    kind: v.union(v.literal("margin_call"), v.literal("stop_out")),
    marginLevel: v.string(),
    symbol: v.union(v.string(), v.null()),
    at: v.number(),
  })
    .index("by_at", ["at"])
    .index("by_account", ["accountId"]),

  /** The dashboard's live feed: sign-ups, purchases, refunds, blocks, tickets. */
  activity: defineTable({
    kind: activityKind,
    accountId: v.union(v.id("accounts"), v.null()),
    text: v.string(),
    refId: v.union(v.string(), v.null()),
    /** Event time (ms) when it differs from _creationTime (seeded demo history). */
    at: v.optional(v.number()),
  }).index("by_account", ["accountId"]),

  /**
   * One row per KYC submission; a resubmission after a rejection is a new row, so the history stays.
   * The documents live in Convex file storage and are only ever served to admins with kyc.review.
   */
  kycSubmissions: defineTable({
    accountId: v.id("accounts"),
    status: kycReviewStatus,
    ...kycDetailsFields,
    /** Legacy: the contact and address steps were removed; only earlier submissions have these. */
    addressDocType: v.optional(v.string()),
    addressDoc: v.optional(v.id("_storage")),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    idFront: v.id("_storage"),
    /** Null for ID types with one side (PAN). */
    idBack: v.union(v.id("_storage"), v.null()),
    submittedAt: v.number(),
    reviewedAt: v.union(v.number(), v.null()),
    reviewedBy: v.union(v.id("admins"), v.null()),
    /** Shown to the user when rejected. */
    rejectReason: v.union(v.string(), v.null()),
  })
    .index("by_account", ["accountId"])
    .index("by_status_submitted", ["status", "submittedAt"])
    .index("by_submitted", ["submittedAt"]),

  /** CSV exports written to file storage. */
  exports: defineTable({
    kind: exportKind,
    params: v.any(),
    status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
    rows: v.number(),
    fileId: v.union(v.id("_storage"), v.null()),
    error: v.union(v.string(), v.null()),
    adminId: v.id("admins"),
  }).index("by_admin", ["adminId"]),

  /**
   * Master Admin position corrections (Position Management → Full Control). Each row is one request:
   * it is appended, then approved (applied) or rejected; the position, trade and execution records
   * it touches are never rewritten silently — the original values stay here and in the audit log.
   */
  positionCorrections: defineTable({
    kind: correctionKind,
    accountId: v.id("accounts"),
    /** The position ticket (open or closed). */
    ticket: v.string(),
    symbol: v.string(),
    side,
    /** "open" while the position was open when requested, "closed" for a closed trade. */
    target: v.union(v.literal("open"), v.literal("closed")),
    /** entry_price: the corrected price. volume: the corrected lots. Adjustments: the signed USD amount. */
    value: v.string(),
    /** The value before (entry price / lots / current swap or commission or profit). */
    previous: v.string(),
    reason: v.string(),
    /** External reference (ticket, statement line, LP report…), required for accounting adjustments. */
    reference: v.union(v.string(), v.null()),
    status: correctionStatus,
    requestedBy: v.id("admins"),
    requestedByEmail: v.string(),
    requestedAt: v.number(),
    reviewedBy: v.union(v.id("admins"), v.null()),
    reviewedByEmail: v.union(v.string(), v.null()),
    reviewedAt: v.union(v.number(), v.null()),
    reviewNote: v.union(v.string(), v.null()),
    /** What happened when it was applied (or why it failed). */
    result: v.union(v.string(), v.null()),
  })
    .index("by_status_requestedAt", ["status", "requestedAt"])
    .index("by_ticket", ["ticket"])
    .index("by_account", ["accountId"])
    .index("by_requestedAt", ["requestedAt"]),

  /**
   * Bank accounts a user withdraws to, added by the user in the app. Keyed by the Clerk
   * tokenIdentifier, like accounts.owner, so every wallet of theirs can use them.
   */
  payoutAccounts: defineTable({
    owner: v.string(),
    holder: v.string(),
    accountNumber: v.string(),
    ifsc: v.string(),
  }).index("by_owner", ["owner"]),

  /**
   * USDT addresses a user withdraws to, added by the user in the app. Keyed like payoutAccounts.
   * Only users who deposited by crypto can withdraw to one (lib/withdrawRoutes.ts).
   */
  cryptoPayouts: defineTable({
    owner: v.string(),
    network: v.string(),
    address: v.string(),
  }).index("by_owner", ["owner"]),

  /**
   * Last time each app user re-entered an emailed sign-in code (Clerk reverification), as proven
   * by a signed Clerk session token (stepUp.confirm). Withdrawals need one within the last few
   * minutes (lib/auth.ts recentlyVerified).
   */
  stepUps: defineTable({
    owner: v.string(),
    verifiedAt: v.number(),
  }).index("by_owner", ["owner"]),

  /** Small shared state: the provider REST rate gate. */
  kv: defineTable({
    key: v.string(),
    nextAt: v.number(),
    day: v.string(),
    count: v.number(),
  }).index("by_key", ["key"]),
});
