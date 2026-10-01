import { D, dec, type Dec, type DecLike } from './decimal';
import { pointOf, type SymbolSpec } from './symbols';

export type Side = 'buy' | 'sell';
export type PendingType = 'buy_limit' | 'sell_limit' | 'buy_stop' | 'sell_stop';

export interface BidAsk {
  bid: string;
  ask: string;
}

/** Looks up the latest (client-side, marked-up) quote for a symbol, for currency conversion. */
export type RateLookup = (symbol: string) => BidAsk | undefined;

export const pendingSide = (type: PendingType): Side => (type.startsWith('buy') ? 'buy' : 'sell');

/** Buy opens at ask, sell opens at bid. */
export const openPriceFor = (side: Side, q: BidAsk): string => (side === 'buy' ? q.ask : q.bid);
/** Buy closes at bid, sell closes at ask. */
export const closePriceFor = (side: Side, q: BidAsk): string => (side === 'buy' ? q.bid : q.ask);

export const mid = (q: BidAsk): Dec => dec(q.bid).plus(q.ask).div(2);

/** Adds the broker's spread markup to a raw provider quote, half on each side. */
export function applyMarkup(raw: BidAsk, spec: Pick<SymbolSpec, 'digits' | 'spreadMarkupPoints'>): BidAsk {
  const point = dec(pointOf(spec));
  const half = point.mul(spec.spreadMarkupPoints).div(2);
  const bid = dec(raw.bid).minus(half).toDecimalPlaces(spec.digits, D.ROUND_DOWN);
  let ask = dec(raw.ask).plus(half).toDecimalPlaces(spec.digits, D.ROUND_UP);
  if (ask.lt(bid)) ask = bid;
  return { bid: bid.toFixed(spec.digits), ask: ask.toFixed(spec.digits) };
}

export const spreadPoints = (q: BidAsk, spec: Pick<SymbolSpec, 'digits'>): number =>
  dec(q.ask).minus(q.bid).div(pointOf(spec)).round().toNumber();

export class ConversionUnavailableError extends Error {
  constructor(public readonly currency: string) {
    super(`No conversion rate available for ${currency}/USD`);
  }
}

/** How many USD one unit of `ccy` is worth, using the direct (XXXUSD) or inverse (USDXXX) pair. */
export function usdRate(ccy: string, rates: RateLookup): Dec | null {
  if (ccy === 'USD') return dec(1);
  const direct = rates(`${ccy}USD`);
  if (direct) return mid(direct);
  const inverse = rates(`USD${ccy}`);
  if (inverse) return dec(1).div(mid(inverse));
  return null;
}

export function toUsd(amount: DecLike, ccy: string, rates: RateLookup): Dec {
  const rate = usdRate(ccy, rates);
  if (!rate) throw new ConversionUnavailableError(ccy);
  return dec(amount).mul(rate);
}

export const effectiveLeverage = (accountLeverage: number, spec: Pick<SymbolSpec, 'maxLeverage'>): number =>
  Math.max(1, Math.min(accountLeverage, spec.maxLeverage));

/** requiredMargin = lots × contractSize × price (quote ccy) → USD, ÷ leverage. Rounded up to cents. */
export function requiredMargin(args: {
  spec: SymbolSpec;
  lots: DecLike;
  price: DecLike;
  leverage: number;
  rates: RateLookup;
}): Dec {
  const { spec, lots, price, leverage, rates } = args;
  const notionalQuote = dec(lots).mul(spec.contractSize).mul(price);
  const notionalUsd = toUsd(notionalQuote, spec.quote, rates);
  return notionalUsd.div(effectiveLeverage(leverage, spec)).toDecimalPlaces(2, D.ROUND_UP);
}

/** floatingPnL = (close − open) × lots × contractSize × (buy ? 1 : −1), converted to USD. Unrounded. */
export function pnlUsd(args: {
  spec: SymbolSpec;
  side: Side;
  lots: DecLike;
  openPrice: DecLike;
  closePrice: DecLike;
  rates: RateLookup;
}): Dec {
  const { spec, side, lots, openPrice, closePrice, rates } = args;
  const diff = dec(closePrice).minus(openPrice).mul(side === 'buy' ? 1 : -1);
  return toUsd(diff.mul(lots).mul(spec.contractSize), spec.quote, rates);
}

export const commissionFor = (spec: Pick<SymbolSpec, 'commissionPerLot'>, lots: DecLike): Dec =>
  dec(spec.commissionPerLot).mul(lots).toDecimalPlaces(2, D.ROUND_HALF_UP);

export interface AccountMetrics {
  balance: Dec;
  equity: Dec;
  floatingPnl: Dec;
  usedMargin: Dec;
  freeMargin: Dec;
  /** equity / usedMargin × 100, or null with no open positions. */
  marginLevel: Dec | null;
}

export function accountMetrics(
  balance: DecLike,
  positions: ReadonlyArray<{ margin: DecLike; pnl: DecLike; swap?: DecLike }>,
): AccountMetrics {
  let floating = dec(0);
  let used = dec(0);
  for (const p of positions) {
    floating = floating.plus(p.pnl).plus(p.swap ?? 0);
    used = used.plus(p.margin);
  }
  const bal = dec(balance);
  const equity = bal.plus(floating);
  return {
    balance: bal,
    equity,
    floatingPnl: floating,
    usedMargin: used,
    freeMargin: equity.minus(used),
    marginLevel: used.gt(0) ? equity.div(used).mul(100) : null,
  };
}

export type VolumeError = 'NOT_A_NUMBER' | 'TOO_SMALL' | 'TOO_LARGE' | 'BAD_STEP';

export function validateVolume(
  spec: Pick<SymbolSpec, 'minLot' | 'maxLot' | 'lotStep'>,
  lots: string,
): VolumeError | null {
  if (!/^\d+(\.\d+)?$/.test(lots)) return 'NOT_A_NUMBER';
  const v = dec(lots);
  if (v.lt(spec.minLot)) return 'TOO_SMALL';
  if (v.gt(spec.maxLot)) return 'TOO_LARGE';
  if (!v.mod(spec.lotStep).isZero()) return 'BAD_STEP';
  return null;
}

/** Snaps a volume to the symbol's lot grid and range. */
export function normalizeVolume(spec: Pick<SymbolSpec, 'minLot' | 'maxLot' | 'lotStep'>, lots: DecLike): string {
  const step = dec(spec.lotStep);
  let v = dec(lots).div(step).round().mul(step);
  if (v.lt(spec.minLot)) v = dec(spec.minLot);
  if (v.gt(spec.maxLot)) v = dec(spec.maxLot);
  return v.toFixed(step.decimalPlaces());
}

/**
 * SL/TP must sit on the correct side of `ref` and at least `stopsLevelPoints` away.
 * `ref` is the price the position closes against: bid for a buy, ask for a sell,
 * or the entry price for a pending order.
 */
export function validateStops(args: {
  spec: Pick<SymbolSpec, 'digits' | 'stopsLevelPoints'>;
  side: Side;
  ref: DecLike;
  sl?: string | null;
  tp?: string | null;
}): 'SL' | 'TP' | null {
  const { spec, side, sl, tp } = args;
  const ref = dec(args.ref);
  const gap = dec(pointOf(spec)).mul(spec.stopsLevelPoints);
  if (sl) {
    const s = dec(sl);
    const ok = side === 'buy' ? s.lte(ref.minus(gap)) : s.gte(ref.plus(gap));
    if (!ok || s.lte(0)) return 'SL';
  }
  if (tp) {
    const t = dec(tp);
    const ok = side === 'buy' ? t.gte(ref.plus(gap)) : t.lte(ref.minus(gap));
    if (!ok || t.lte(0)) return 'TP';
  }
  return null;
}

/** A pending order's trigger price must be on the correct side of the market, beyond the stops level. */
export function validatePendingPrice(args: {
  spec: Pick<SymbolSpec, 'digits' | 'stopsLevelPoints'>;
  type: PendingType;
  price: DecLike;
  quote: BidAsk;
}): boolean {
  const { spec, type, quote } = args;
  const price = dec(args.price);
  const gap = dec(pointOf(spec)).mul(spec.stopsLevelPoints);
  if (price.lte(0)) return false;
  switch (type) {
    case 'buy_limit':
      return price.lte(dec(quote.ask).minus(gap));
    case 'sell_limit':
      return price.gte(dec(quote.bid).plus(gap));
    case 'buy_stop':
      return price.gte(dec(quote.ask).plus(gap));
    case 'sell_stop':
      return price.lte(dec(quote.bid).minus(gap));
  }
}

export function pendingTriggered(type: PendingType, price: DecLike, q: BidAsk): boolean {
  const p = dec(price);
  switch (type) {
    case 'buy_limit':
      return dec(q.ask).lte(p);
    case 'sell_limit':
      return dec(q.bid).gte(p);
    case 'buy_stop':
      return dec(q.ask).gte(p);
    case 'sell_stop':
      return dec(q.bid).lte(p);
  }
}

export function stopHit(
  pos: { side: Side; sl: string | null; tp: string | null },
  q: BidAsk,
): 'sl' | 'tp' | null {
  const px = dec(closePriceFor(pos.side, q));
  if (pos.side === 'buy') {
    if (pos.sl && px.lte(pos.sl)) return 'sl';
    if (pos.tp && px.gte(pos.tp)) return 'tp';
  } else {
    if (pos.sl && px.gte(pos.sl)) return 'sl';
    if (pos.tp && px.lte(pos.tp)) return 'tp';
  }
  return null;
}

/**
 * Stop-out cascade: while margin level is below `stopOutLevel`, close the most-losing position
 * (among `closable`) and recompute. Returns the ids to close, in order.
 */
export function stopOutPlan(
  balance: DecLike,
  positions: ReadonlyArray<{ id: string; margin: DecLike; pnl: DecLike; closable: boolean }>,
  stopOutLevel: DecLike,
): string[] {
  let bal = dec(balance);
  let open = [...positions];
  const plan: string[] = [];
  for (;;) {
    const m = accountMetrics(bal, open);
    if (m.marginLevel === null || m.marginLevel.gte(stopOutLevel)) break;
    const candidates = open.filter((p) => p.closable);
    if (candidates.length === 0) break;
    const worst = candidates.reduce((a, b) => (dec(b.pnl).lt(a.pnl) ? b : a));
    plan.push(worst.id);
    bal = bal.plus(worst.pnl);
    open = open.filter((p) => p.id !== worst.id);
  }
  return plan;
}
