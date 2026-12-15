import { D, dec, type Dec, type DecLike } from './decimal';
import { inRollover, pointOf, type AccountType, type SymbolSpec } from './symbols';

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

export type PricingSpec = Pick<
  SymbolSpec,
  'digits' | 'spreadType' | 'pricing' | 'minSpreadPoints' | 'maxSpreadPoints' | 'newsSpreadPoints' | 'rolloverSpreadPoints' | 'newsUntil' | 'exactSpread'
>;

/** Whether the dynamic spread rules apply right now. */
export const spreadConditions = (spec: Pick<SymbolSpec, 'newsUntil'>, at: number) => ({
  news: spec.newsUntil !== null && spec.newsUntil > at,
  rollover: inRollover(at),
});

/** The limit a spread was held at, when the configured one fell outside it. */
export type SpreadHeld = 'min' | 'max' | 'news' | 'rollover';

/**
 * The spread of one account type in points, before and after the limits: floating = market spread +
 * the type's points, fixed = the type's points; then at least the min spread (and the news /
 * rollover spread while those apply), at most the max spread.
 */
export function clientSpread(raw: BidAsk, spec: PricingSpec, type: AccountType, at: number): { configured: Dec; points: Dec; held: SpreadHeld | null } {
  const tier = spec.pricing[type];
  const configured = spec.spreadType === 'fixed' ? dec(tier.spreadPoints) : dec(raw.ask).minus(raw.bid).div(pointOf(spec)).plus(tier.spreadPoints);
  const { news, rollover } = spreadConditions(spec, at);
  let floor = Math.max(0, spec.minSpreadPoints);
  let why: SpreadHeld = 'min';
  if (news && spec.newsSpreadPoints > floor) [floor, why] = [spec.newsSpreadPoints, 'news'];
  if (rollover && spec.rolloverSpreadPoints > floor) [floor, why] = [spec.rolloverSpreadPoints, 'rollover'];
  let points = configured;
  let held: SpreadHeld | null = null;
  if (points.lt(floor)) [points, held] = [dec(floor), why];
  if (spec.maxSpreadPoints !== null && points.gt(spec.maxSpreadPoints)) [points, held] = [dec(spec.maxSpreadPoints), 'max'];
  return { configured, points, held };
}

/**
 * The client quote for one account type: its spread (see clientSpread) around the market mid from a
 * raw provider quote. Bid rounds down and Ask rounds up to the symbol's digits, which can add a point
 * when the spread doesn't split evenly; with `exactSpread` the Ask is the Bid plus the spread instead,
 * so the quote shows exactly the spread an admin set.
 */
export function clientQuote(raw: BidAsk, spec: PricingSpec, type: AccountType, at: number): BidAsk {
  const point = dec(pointOf(spec));
  const { points } = clientSpread(raw, spec, type, at);
  const m = mid(raw);
  const half = points.mul(point).div(2);
  const bid = m.minus(half).toDecimalPlaces(spec.digits, D.ROUND_DOWN);
  let ask = spec.exactSpread ? bid.plus(points.toDecimalPlaces(0, D.ROUND_UP).mul(point)) : m.plus(half).toDecimalPlaces(spec.digits, D.ROUND_UP);
  if (ask.lt(bid)) ask = bid;
  return { bid: bid.toFixed(spec.digits), ask: ask.toFixed(spec.digits) };
}

/** Client quotes for every account type. */
export const clientQuotes = (raw: BidAsk, spec: PricingSpec, at: number): Record<AccountType, BidAsk> => ({
  standard: clientQuote(raw, spec, 'standard', at),
  zero: clientQuote(raw, spec, 'zero', at),
  raw: clientQuote(raw, spec, 'raw', at),
});

export const spreadPoints = (q: BidAsk, spec: Pick<SymbolSpec, 'digits'>): number =>
  dec(q.ask).minus(q.bid).div(pointOf(spec)).round().toNumber();

/** The Bid/Ask gap as a price difference in the quote currency per unit, e.g. "1.00" = $1.00 per ounce of gold. */
export const spreadPrice = (q: BidAsk, spec: Pick<SymbolSpec, 'digits'>): string =>
  dec(q.ask).minus(q.bid).toFixed(spec.digits);

/** Points as a price difference in the quote currency, e.g. 30 points on gold = "0.30". */
export const pointsToPrice = (points: number, spec: Pick<SymbolSpec, 'digits'>): string =>
  dec(pointOf(spec)).mul(points).toFixed(spec.digits);

/** A price difference in pips, one decimal, e.g. "1.2". */
export const priceToPips = (diff: DecLike, spec: Pick<SymbolSpec, 'pipSize'>): string => dec(diff).div(spec.pipSize).toFixed(1);

/**
 * How a spread reads to a trader: pips for forex ("1.2 pips"), the price difference with its unit
 * for everything else ("$0.30").
 */
export function spreadLabel(diff: DecLike, spec: Pick<SymbolSpec, 'type' | 'pipSize' | 'digits' | 'quote'>): string {
  if (spec.type === 'forex') return `${priceToPips(diff, spec)} pips`;
  const v = dec(diff).toFixed(spec.digits);
  return spec.quote === 'USD' ? `$${v}` : `${v} ${spec.quote}`;
}

/** USD value of one pip on `lots` (pip size × contract size × lots, converted). */
export const pipValueUsd = (spec: Pick<SymbolSpec, 'pipSize' | 'contractSize' | 'quote'>, lots: DecLike, rates: RateLookup): Dec =>
  toUsd(dec(spec.pipSize).mul(spec.contractSize).mul(lots), spec.quote, rates);

/** A price difference to whole points (rounded); the admin enters markup as a price. */
export const pointsFromPrice = (price: DecLike, spec: Pick<SymbolSpec, 'digits'>): number =>
  dec(price).div(pointOf(spec)).round().toNumber();

/**
 * What the spread costs on `lots`, in USD: spread × contract size × lots, converted from the quote
 * currency. Separate from price-movement P/L, commission, swap and slippage.
 * e.g. XAUUSD, $1.00 spread, 100 oz per lot: 0.01 lot = $1, 1.00 lot = $100.
 */
export function spreadCostUsd(a: {
  spec: Pick<SymbolSpec, 'contractSize' | 'quote'>;
  lots: DecLike;
  quote: BidAsk;
  rates: RateLookup;
}): Dec {
  const inQuote = dec(a.quote.ask).minus(a.quote.bid).mul(a.spec.contractSize).mul(a.lots);
  return toUsd(inQuote, a.spec.quote, a.rates).toDecimalPlaces(2, D.ROUND_HALF_UP);
}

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

/**
 * Commission is charged per lot on each side. The open side is rounded to cents; the close side is
 * the rest of the rounded round-trip total, so open + close always equals rate × lots × 2 rounded
 * (0.01 lot at $3.50: $0.04 + $0.03 = $0.07).
 */
export function commissionSides(perSide: DecLike, lots: DecLike): { open: Dec; close: Dec; total: Dec } {
  const exact = dec(perSide).mul(lots);
  const total = exact.mul(2).toDecimalPlaces(2, D.ROUND_HALF_UP);
  const open = exact.toDecimalPlaces(2, D.ROUND_HALF_UP);
  return { open, close: total.minus(open), total };
}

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
