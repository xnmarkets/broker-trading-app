import { SYMBOLS, dec, getSpec, type Candle, type Timeframe } from "@protrade/shared";
import type { RawTick } from "./mock";

// AllTick protocol helpers (see websocket_interface/*.md and http_interface/*.md in AllTick's docs).

export const CMD = {
  heartbeat: 22000,
  depthSubscribe: 22002,
  depthSubscribeAck: 22003,
  depthPush: 22999,
} as const;

export const KLINE_TYPE: Record<Timeframe, number> = {
  "1m": 1,
  "5m": 2,
  "15m": 3,
  "30m": 4,
  "1h": 5,
  "4h": 7,
  "1d": 8,
};

const BY_CODE = new Map(SYMBOLS.map((s) => [s.alltickCode, s.symbol]));

export interface DepthTick {
  code: string;
  tick_time: string | number;
  bids?: Array<{ price: string }>;
  asks?: Array<{ price: string }>;
}

interface KlineBar {
  timestamp: string;
  open_price: string;
  high_price: string;
  low_price: string;
  close_price: string;
}

export class RateLimitedError extends Error {}

const toMs = (t: string | number) => {
  const n = Number(t);
  return n < 1e12 ? n * 1000 : n;
};

export function depthToTick(d: DepthTick): RawTick | null {
  const symbol = BY_CODE.get(d.code);
  const spec = symbol ? getSpec(symbol) : undefined;
  const bid = d.bids?.[0]?.price;
  const ask = d.asks?.[0]?.price;
  if (!spec || !bid || !ask) return null;
  return {
    symbol: spec.symbol,
    bid: dec(bid).toFixed(spec.digits),
    ask: dec(ask).toFixed(spec.digits),
    ts: toMs(d.tick_time),
  };
}

export const codesFor = (symbols: string[]) =>
  symbols.map((s) => getSpec(s)?.alltickCode).filter((c): c is string => !!c);

async function get<T>(base: string, token: string, path: string, data: object): Promise<T> {
  const query = encodeURIComponent(JSON.stringify({ trace: crypto.randomUUID(), data }));
  const res = await fetch(`${base}${path}?token=${encodeURIComponent(token)}&query=${query}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 429) throw new RateLimitedError("HTTP 429");
  const body = (await res.json()) as { ret: number; msg: string; data?: T };
  if (body.ret === 429 || body.ret === 605) throw new RateLimitedError(body.msg);
  if (body.ret !== 200 || !body.data) throw new Error(`AllTick ${path}: ${body.ret} ${body.msg}`);
  return body.data;
}

export async function fetchKlines(
  cfg: { restBase: string; token: string },
  symbol: string,
  tf: Timeframe,
  endSec: number | null,
  count: number,
): Promise<Candle[]> {
  const spec = getSpec(symbol);
  if (!spec) return [];
  const data = await get<{ kline_list?: KlineBar[] }>(cfg.restBase, cfg.token, "/kline", {
    code: spec.alltickCode,
    kline_type: KLINE_TYPE[tf],
    kline_timestamp_end: endSec ?? 0,
    query_kline_num: Math.min(count, 500),
    adjust_type: 0,
  });
  return (data.kline_list ?? [])
    .map((b) => ({
      time: Number(b.timestamp),
      open: dec(b.open_price).toFixed(spec.digits),
      high: dec(b.high_price).toFixed(spec.digits),
      low: dec(b.low_price).toFixed(spec.digits),
      close: dec(b.close_price).toFixed(spec.digits),
    }))
    .filter((c) => Number.isFinite(c.time) && (endSec === null || c.time < endSec))
    .sort((a, b) => a.time - b.time);
}

export async function fetchDepth(cfg: { restBase: string; token: string }, symbols: string[]): Promise<RawTick[]> {
  const data = await get<{ tick_list?: DepthTick[] }>(cfg.restBase, cfg.token, "/depth-tick", {
    symbol_list: codesFor(symbols).map((code) => ({ code })),
  });
  return (data.tick_list ?? []).map(depthToTick).filter((t): t is RawTick => !!t);
}
