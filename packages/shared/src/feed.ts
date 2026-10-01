import { dec } from './decimal';
import type { FeedState, Quote } from './protocol';
import { isMarketOpen, type SymbolSpec } from './symbols';
import type { Candle } from './timeframes';

/** The feed runner counts as dead when it hasn't written the board for this long. */
export const RUNNER_TTL_MS = 12_000;

/** Latest quote for one symbol as stored in the backend's board document. */
export interface BoardQuote {
  bid: string;
  ask: string;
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

/**
 * live       – streaming, fresh ticks: tradable
 * connecting – just subscribed, waiting for the first tick
 * stale      – subscribed but no tick for staleAfterSeconds: trading paused
 * idle       – not streaming (feed off, or outside the data plan's live slots)
 * closed     – outside market hours
 */
export function feedStateOf(
  spec: Pick<SymbolSpec, 'symbol' | 'session' | 'staleAfterSeconds'>,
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
  spec: Pick<SymbolSpec, 'symbol' | 'session' | 'staleAfterSeconds'>,
  board: Pick<BoardView, 'quotes' | 'live' | 'feed'>,
  now: number,
): Quote | null {
  const q = board.quotes[spec.symbol];
  if (!q) return null;
  const prev = q.prevClose;
  return {
    symbol: spec.symbol,
    bid: q.bid,
    ask: q.ask,
    ts: q.ts,
    state: feedStateOf(spec, board, now),
    changePct: prev && !dec(prev).isZero() ? dec(q.bid).minus(prev).div(prev).mul(100).toFixed(2) : null,
    dayHigh: q.dayHigh ?? null,
    dayLow: q.dayLow ?? null,
  };
}
