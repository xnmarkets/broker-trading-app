import type { PendingType, Side } from './math';
import type { AccountType } from './symbols';

/**
 * live       – streaming, fresh ticks: tradable
 * connecting – subscribed, waiting for the first tick
 * stale      – subscribed but no tick for staleAfterSeconds: trading paused
 * idle       – not streaming right now (data plan symbol limit); last known price shown
 * closed     – outside market hours
 */
export type FeedState = 'live' | 'connecting' | 'stale' | 'idle' | 'closed';

export interface Quote {
  symbol: string;
  bid: string;
  ask: string;
  /** Market bid before markup, which candles are built on. Missing when the board doesn't have it. */
  rawBid?: string;
  /** Tick time (ms) of the last valid quote. */
  ts: number;
  state: FeedState;
  /** % change vs previous daily close, e.g. "-0.42". Null until known. */
  changePct: string | null;
  dayHigh: string | null;
  dayLow: string | null;
}

export type RejectCode =
  | 'INVALID_REQUEST'
  | 'INVALID_SYMBOL'
  | 'INVALID_VOLUME'
  | 'INVALID_STOPS'
  | 'INVALID_PRICE'
  | 'NOT_ENOUGH_MONEY'
  | 'MARKET_CLOSED'
  | 'PRICES_UNAVAILABLE'
  | 'NOT_STREAMING'
  | 'ACCOUNT_BLOCKED'
  | 'TRADING_DISABLED'
  | 'TRADING_PAUSED'
  | 'KYC_REQUIRED'
  | 'LIVE_ONLY'
  | 'REVERIFY_REQUIRED'
  | 'NOT_FOUND';

export const REJECT_MESSAGES: Record<RejectCode, string> = {
  INVALID_REQUEST: 'Invalid request',
  INVALID_SYMBOL: 'Unknown or disabled symbol',
  INVALID_VOLUME: 'Invalid volume',
  INVALID_STOPS: 'Invalid SL/TP',
  INVALID_PRICE: 'Invalid price',
  NOT_ENOUGH_MONEY: 'Not enough free margin',
  MARKET_CLOSED: 'Market closed',
  PRICES_UNAVAILABLE: 'Prices delayed, trading paused',
  NOT_STREAMING: 'Live prices are not streaming for this symbol',
  ACCOUNT_BLOCKED: 'Account is blocked',
  TRADING_DISABLED: 'Trading is disabled on this account. You can still close open positions',
  TRADING_PAUSED: 'Trading is paused for this symbol. You can still close open positions',
  KYC_REQUIRED: 'Verify your identity (KYC) to trade',
  LIVE_ONLY: 'Switch to your live account to use this',
  REVERIFY_REQUIRED: 'Confirm it\'s you with the code we email you',
  NOT_FOUND: 'Not found',
};

export interface Position {
  id: string;
  /** Broker-style ticket number for display. */
  ticket: string;
  symbol: string;
  side: Side;
  lots: string;
  openPrice: string;
  sl: string | null;
  tp: string | null;
  margin: string;
  /** Commission charged on opening (USD). The closing side is charged when it closes. */
  commission: string;
  /** Commission rate the position opened with, USD per lot per side. */
  commissionPerSide: string;
  /** What the spread cost at opening: (Ask − Bid) × contract size × lots, in USD. */
  spreadCost: string;
  swap: string;
  accountType: AccountType;
  openedAt: number;
}

/** A position with live valuation, as pushed in account snapshots. */
export interface LivePosition extends Position {
  currentPrice: string | null;
  pnl: string;
}

export interface PendingOrder {
  id: string;
  ticket: string;
  symbol: string;
  type: PendingType;
  lots: string;
  price: string;
  sl: string | null;
  tp: string | null;
  expiresAt: number | null;
  createdAt: number;
}

/** admin = closed by support; outage = closed at the last valid price during a feed outage. */
export type CloseReason = 'manual' | 'sl' | 'tp' | 'stop_out' | 'reset' | 'admin' | 'outage';

export interface Trade {
  id: string;
  /** Ticket of the position this trade closed. */
  positionTicket: string;
  symbol: string;
  side: Side;
  lots: string;
  openPrice: string;
  closePrice: string;
  sl: string | null;
  tp: string | null;
  /** Total commission, opening and closing sides (USD). */
  commission: string;
  spreadCost: string;
  swap: string;
  /** Gross P/L from the price move (USD). Net = profit − commission + swap. */
  profit: string;
  accountType: AccountType;
  openedAt: number;
  closedAt: number;
  reason: CloseReason;
}

/**
 * ADMIN_ADJUSTMENT is a virtual credit or debit made by support; it is never linked to a payment.
 * TRANSFER_IN / TRANSFER_OUT are the two halves of a move between two wallets of the same user;
 * both carry the other wallet's number in the note and share a transfer id in refId.
 */
export type LedgerType =
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'TRADE_PNL'
  | 'COMMISSION'
  | 'RESET'
  | 'ADMIN_ADJUSTMENT'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT';

/**
 * Every user has exactly one 'fiat' wallet, created with the account: it is the cash hub that
 * deposits land in and withdrawals leave from, and it never trades. 'trading' wallets are the ones
 * the user creates (up to MAX_TRADING_WALLETS) and trades on; they are funded by transfer.
 */
export type WalletKind = 'fiat' | 'trading';

/** Trading wallets a user may create, over and above their one fiat wallet. */
export const MAX_TRADING_WALLETS = 5;

/** One of the user's wallets, as listed in the switcher and the transfer From/To pickers. */
export interface WalletSummary {
  id: string;
  number: string;
  kind: WalletKind;
  /** User-set name, or null to fall back to the generated label. */
  label: string | null;
  /** Null on a fiat wallet, which has no account type. */
  accountType: AccountType | null;
  balance: string;
  /** Live equity for a trading wallet; equals balance on the fiat wallet. */
  equity: string;
  /** What can leave this wallet right now: balance on fiat, free margin on a trading wallet. */
  available: string;
  /** True on the practice wallet; live-only features are off there. */
  demo: boolean;
  /** Archived by the user: listed under Archive, no new trades until enabled again. */
  archived: boolean;
  /** Open positions on a trading wallet (0 on fiat). */
  openPositions: number;
  createdAt: number;
}

export interface LedgerEntry {
  id: string;
  type: LedgerType;
  amount: string;
  balanceAfter: string;
  refId: string | null;
  note: string | null;
  createdAt: number;
}

/**
 * A deposit or withdrawal on the user's account, as shown in Wallet → History. Successful movements
 * come from the ledger; a deposit that is still being paid for, or whose payment failed, has no
 * ledger entry and is read from the payment itself, so the user sees it with its real status.
 */
export interface FundingItem {
  id: string;
  kind: 'deposit' | 'withdrawal';
  status: FundingStatus;
  /** Always positive: `kind` says which way the money went. */
  amount: string;
  /** The wallet it moved through, for the subtitle. */
  walletNumber: string;
  /** How it was paid, when the provider told us ("upi", "card", ...). */
  method: string | null;
  note: string | null;
  createdAt: number;
}

export type FundingStatus = 'successful' | 'pending' | 'failed';

/** Wallet → History: every deposit and withdrawal on the account, with what they add up to. */
export interface FundingHistory {
  /** Successful movements only, summed across every wallet the user owns. */
  totals: { deposits: string; withdrawals: string };
  items: FundingItem[];
}

export interface AccountSnapshot {
  id: string;
  number: string;
  kind: WalletKind;
  /** User-set name, or null to fall back to the generated label. */
  label: string | null;
  /** Null until the user picks one; priced as Standard meanwhile. */
  accountType: AccountType | null;
  currency: 'USD';
  leverage: number;
  balance: string;
  equity: string;
  floatingPnl: string;
  usedMargin: string;
  freeMargin: string;
  marginLevel: string | null;
  marginCallLevel: string;
  stopOutLevel: string;
  positions: LivePosition[];
  orders: PendingOrder[];
  createdAt: number;
}

export type NotificationKind =
  | 'order_filled'
  | 'pending_triggered'
  | 'position_closed'
  | 'sl_hit'
  | 'tp_hit'
  | 'margin_call'
  | 'stop_out'
  | 'order_cancelled'
  | 'order_rejected'
  | 'order_expired'
  | 'funds_added'
  | 'funds_withdrawn'
  | 'account_reset'
  | 'pro_activated'
  | 'pro_granted'
  | 'admin_message'
  | 'announcement'
  | 'support_reply'
  | 'kyc_approved'
  | 'kyc_rejected';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  symbol: string | null;
  refId: string | null;
  createdAt: number;
  read: boolean;
}

export interface PlaceOrderRequest {
  symbol: string;
  /** 'buy' | 'sell' for market orders, or a pending type. */
  type: Side | PendingType;
  lots: string;
  /** Trigger price, pending orders only. Market orders fill at the server's quote. */
  price?: string;
  sl?: string | null;
  tp?: string | null;
  expiresAt?: number | null;
  /** Market orders: the price the user saw (Ask to buy, Bid to sell), for the slippage record. */
  expectedPrice?: string;
  idempotencyKey: string;
}

export type PlaceOrderResult =
  | { ok: true; kind: 'position'; position: Position }
  | { ok: true; kind: 'order'; order: PendingOrder }
  | { ok: false; code: RejectCode; message: string };

export interface ProviderStatus {
  provider: 'alltick' | 'mock';
  plan: string;
  /** Symbols with market data on the current plan; the app lists only these. */
  symbols: string[];
  maxLiveSymbols: number | null;
  liveSymbols: string[];
  connected: boolean;
  restCallsToday: number | null;
  restDailyLimit: number | null;
  outage: boolean;
}
