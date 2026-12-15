import { dec } from './decimal';
import { clientQuote, type BidAsk, type PricingSpec } from './math';
import type { FeedState, Quote } from './protocol';
import { isMarketOpen, type AccountType, type SymbolSpec, type TradingHours } from './symbols';
import type { Candle } from './timeframes';

/** The feed runner counts as dead when it hasn't written the board for this long. */
export const RUNNER_TTL_MS = 12_000;

/** Latest quote for one symbol as stored in the backend's board document. */
export interface BoardQuote {
  /** Standard account quote. */
  bid: string;
  ask: string;
  /** Zero Spread and Raw Spread account quotes. Missing on quotes stored before account types. */
  tiers?: { zero: { bid: string; ask: string }; raw: { bid: string; ask: string } };
  /** Provider (market) prices before markup. Missing on quotes stored before this was recorded. */
  rawBid?: string;
  rawAsk?: string;
  /** Provider tick time (ms). */
  ts: number;
  /** Server time the quote was stored (ms). */
  at: number;
  /** From the live stream (true) or a REST snapshot (false). */
  streamed: boolean;
  prevClose?: string;
  dayKey?: string;
  dayHigh?: string;
  dayLow?: string;
  /** Forming 1-minute candle on the raw bid. */
  m1?: Candle;
}

export interface FeedInfo {
  provider: 'alltick' | 'mock';
  plan: string;
  maxLive: number | null;
  heartbeatAt: number;
  connected: boolean;
  outage: boolean;
}

export interface BoardView {
  quotes: Record<string, BoardQuote>;
  /** Streaming symbols → since (ms). */
  live: Record<string, number>;
  feed: FeedInfo;
  /** Server clock when the board was read (ms). */
  serverNow: number;
}

export const feedAlive = (feed: Pick<FeedInfo, 'heartbeatAt'>, now: number) => now - feed.heartbeatAt < RUNNER_TTL_MS;

/** The quote an account type trades on. */
export function tierQuote(q: Pick<BoardQuote, 'bid' | 'ask' | 'tiers'>, type: AccountType): { bid: string; ask: string } {
  if (type === 'standard' || !q.tiers) return { bid: q.bid, ask: q.ask };
  return q.tiers[type];
}

/**
 * The quote a client with their own spread (client or group rule) trades on: priced from the same
 * market quote and at the same moment as the board, so the server and the app agree to the point.
 * `spec` carries the rule (applyRule / withCustomSpread). Without a spec, or on a quote stored before
 * market prices were recorded, it's the account type's board quote.
 */
export function accountQuote(q: BoardQuote, type: AccountType, spec?: PricingSpec | null): BidAsk {
  if (!spec || q.rawBid === undefined || q.rawAsk === undefined) return tierQuote(q, type);
  return clientQuote({ bid: q.rawBid, ask: q.rawAsk }, spec, type, q.at);
}

type StateSpec = Pick<SymbolSpec, 'symbol' | 'session' | 'staleAfterSeconds'> & { tradingHours?: TradingHours | null };

/**
 * live       – streaming, fresh ticks: tradable
 * connecting – just subscribed, waiting for the first tick
 * stale      – subscribed but no tick for staleAfterSeconds: trading paused
 * idle       – not streaming (feed off, or outside the data plan's live slots)
 * closed     – outside market hours
 */
export function feedStateOf(
  spec: StateSpec,
  board: Pick<BoardView, 'quotes' | 'live' | 'feed'>,
  now: number,
): FeedState {
  if (!isMarketOpen(spec, now)) return 'closed';
  const since = board.live[spec.symbol];
  if (since === undefined || !feedAlive(board.feed, now)) return 'idle';
  const staleMs = spec.staleAfterSeconds * 1000;
  const q = board.quotes[spec.symbol];
  if (!q || !q.streamed || q.at < since) return now - since < staleMs ? 'connecting' : 'stale';
  return now - q.at > staleMs ? 'stale' : 'live';
}

export function quoteFromBoard(
  spec: StateSpec,
  board: Pick<BoardView, 'quotes' | 'live' | 'feed'>,
  now: number,
  type: AccountType = 'standard',
  /** The symbol's spec with the client's own spread, when they have one. */
  custom?: PricingSpec | null,
): Quote | null {
  const q = board.quotes[spec.symbol];
  if (!q) return null;
  const prev = q.prevClose;
  const t = accountQuote(q, type, custom);
  return {
    symbol: spec.symbol,
    bid: t.bid,
    ask: t.ask,
    ...(q.rawBid ? { rawBid: q.rawBid } : {}),
    ts: q.ts,
    state: feedStateOf(spec, board, now),
    changePct: prev && !dec(prev).isZero() ? dec(q.bid).minus(prev).div(prev).mul(100).toFixed(2) : null,
    dayHigh: q.dayHigh ?? null,
    dayLow: q.dayLow ?? null,
  };
}
