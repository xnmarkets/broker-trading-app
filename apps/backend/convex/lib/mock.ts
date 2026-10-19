import {
  TF_SECONDS,
  bucketStart,
  getSpec,
  isMarketOpen,
  type Candle,
  type SymbolSpec,
  type Timeframe,
} from "@protrade/shared";

// Simulated feed used when no AllTick token is configured. Floats are fine here: this stands in
// for an upstream provider and every price leaves as a fixed-digit string.

interface MockParams {
  base: number;
  /** Relative per-minute volatility. */
  vol: number;
  /** Raw provider spread in points. */
  spread: number;
}

const PARAMS: Record<string, MockParams> = {
  EURUSD: { base: 1.1712, vol: 0.00012, spread: 2 },
  GBPUSD: { base: 1.3448, vol: 0.00015, spread: 4 },
  USDJPY: { base: 148.35, vol: 0.00014, spread: 3 },
  AUDUSD: { base: 0.6598, vol: 0.00016, spread: 4 },
  USDCAD: { base: 1.3912, vol: 0.00012, spread: 5 },
  USDCHF: { base: 0.7968, vol: 0.00013, spread: 5 },
  NZDUSD: { base: 0.5821, vol: 0.00017, spread: 6 },
  EURJPY: { base: 173.72, vol: 0.00016, spread: 6 },
  GBPJPY: { base: 199.48, vol: 0.0002, spread: 9 },
  XAUUSD: { base: 3812.4, vol: 0.00025, spread: 18 },
  XAGUSD: { base: 46.12, vol: 0.0004, spread: 25 },
  USOIL: { base: 62.4, vol: 0.0005, spread: 3 },
  BTCUSD: { base: 113420, vol: 0.0008, spread: 1200 },
  ETHUSD: { base: 4135, vol: 0.001, spread: 150 },
};

function hash(i: number, seed: number): number {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(seed | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function valueNoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}

const OCTAVES = Array.from({ length: 11 }, (_, k) => 60 * 3 ** k);

/** Deterministic fractal random walk: the same `t` always gives the same price. */
function pathPrice(symbol: string, tSec: number): number {
  const p = PARAMS[symbol]!;
  const seed = symbol.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0;
  let x = 0;
  OCTAVES.forEach((period, k) => {
    x += Math.sqrt(period / 60) * valueNoise(tSec / period, seed + k * 101);
  });
  x += 0.6 * hash(Math.floor(tSec / 5), seed + 999);
  return p.base * Math.exp(p.vol * x);
}

export interface RawTick {
  symbol: string;
  bid: string;
  ask: string;
  ts: number;
}

export function mockTick(spec: SymbolSpec, nowMs: number, noisy = true): RawTick {
  const p = PARAMS[spec.symbol]!;
  const point = 10 ** -spec.digits;
  let mid = pathPrice(spec.symbol, nowMs / 1000);
  if (noisy) mid *= 1 + (Math.random() - 0.5) * p.vol * 0.4;
  const spread = p.spread * (0.8 + Math.random() * 0.5) * point;
  return {
    symbol: spec.symbol,
    bid: (mid - spread / 2).toFixed(spec.digits),
    ask: (mid + spread / 2).toFixed(spec.digits),
    ts: nowMs,
  };
}

/** Bars ending before `endSec` (or now), oldest first, skipping closed-market buckets like real FX. */
export function mockKlines(symbol: string, tf: Timeframe, endSec: number | null, count: number, nowMs: number): Candle[] {
  const spec = getSpec(symbol);
  if (!spec) return [];
  const size = TF_SECONDS[tf];
  const nowSec = Math.floor(nowMs / 1000);
  const end = Math.min(endSec ?? nowSec, nowSec);
  const step = Math.max(5, Math.floor(size / 30));
  const out: Candle[] = [];
  for (let t = bucketStart(end, tf); out.length < count && t > nowSec - size * 5000; t -= size) {
    if (endSec !== null && t >= endSec) continue;
    if (!isMarketOpen(spec, t * 1000) && !isMarketOpen(spec, (t + size - 1) * 1000)) continue;
    let hi = -Infinity;
    let lo = Infinity;
    let open = NaN;
    let close = NaN;
    for (let s = t; s < Math.min(t + size, nowSec + 1); s += step) {
      const px = pathPrice(symbol, s);
      if (Number.isNaN(open)) open = px;
      close = px;
      hi = Math.max(hi, px);
      lo = Math.min(lo, px);
    }
    if (Number.isNaN(open)) continue;
    out.push({
      time: t,
      open: open.toFixed(spec.digits),
      high: hi.toFixed(spec.digits),
      low: lo.toFixed(spec.digits),
      close: close.toFixed(spec.digits),
    });
  }
  return out.reverse();
}

/** Previous UTC day's closing price on the simulated path. */
export function mockPrevClose(spec: SymbolSpec, nowMs: number): string {
  const dayStart = Math.floor(nowMs / 86_400_000) * 86_400;
  return pathPrice(spec.symbol, dayStart - 1).toFixed(spec.digits);
}
