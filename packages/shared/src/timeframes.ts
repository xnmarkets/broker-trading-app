export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TF_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export const TF_LABEL: Record<Timeframe, string> = {
  '1m': '1M',
  '5m': '5M',
  '15m': '15M',
  '30m': '30M',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
};

export const isTimeframe = (v: unknown): v is Timeframe =>
  typeof v === 'string' && (TIMEFRAMES as readonly string[]).includes(v);

/**
 * Start of the bucket containing `tsSec`. `offsetSec` lets live candles line up with the provider's
 * own bucket boundaries (e.g. daily bars that start at 22:00 UTC instead of midnight).
 */
export function bucketStart(tsSec: number, tf: Timeframe, offsetSec = 0): number {
  const size = TF_SECONDS[tf];
  return Math.floor((tsSec - offsetSec) / size) * size + offsetSec;
}

/** Candle with decimal-string prices; `time` is the bucket start in UNIX seconds. */
export interface Candle {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
}
