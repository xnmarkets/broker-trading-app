export type SymbolType = 'forex' | 'metal' | 'energy' | 'crypto';
export type SessionKind = 'fx' | 'always';

/** Account types a user picks between. Each prices symbols differently (see `SymbolSpec.pricing`). */
export type AccountType = 'standard' | 'zero' | 'raw';
export const ACCOUNT_TYPES: readonly AccountType[] = ['standard', 'zero', 'raw'];

export const ACCOUNT_TYPE_INFO: Record<
  AccountType,
  { name: string; spreadFrom: string; commission: string; execution: string; suitableFor: string; minDeposit?: string }
> = {
  standard: { name: 'Standard', spreadFrom: '1.0 pips', commission: 'No commission', execution: 'Market', suitableFor: 'Beginners' },
  zero: {
    name: 'Zero Spread',
    spreadFrom: '0.0 pips',
    commission: 'From $3.50 per lot per side',
    execution: 'Market',
    suitableFor: 'Scalping / low cost',
    minDeposit: 'From $1,000 per deposit',
  },
  raw: {
    name: 'Raw Spread',
    spreadFrom: '0.0 pips',
    commission: 'Lower commission, from $2.50 per lot per side',
    execution: 'Market',
    suitableFor: 'Advanced traders',
    minDeposit: 'From $1,500 per deposit',
  },
};

/**
 * Minimum a single deposit must be, per account type ('0' = no minimum). Zero Spread and Raw Spread
 * trade at 0.0 pips with commission instead, so they're funded accounts with a floor on every
 * deposit into them: $1,000 for Zero, $1,500 for Raw.
 */
export const MIN_DEPOSIT: Record<AccountType, string> = { standard: '0', zero: '1000', raw: '1500' };

/** The deposit floor for an account; a type that has not been picked yet is priced as Standard. */
export function minDepositFor(type: AccountType | null | undefined): string {
  return type ? MIN_DEPOSIT[type] : MIN_DEPOSIT.standard;
}

/**
 * floating – the market spread plus `pricing[type].spreadPoints`
 * fixed    – exactly `pricing[type].spreadPoints`, centred on the market mid
 * Either way the result is held between the min and max spread, and widened during news / rollover.
 */
export type SpreadType = 'floating' | 'fixed';

export interface TierPricing {
  /** Points added to the market spread (floating), or the whole spread (fixed). */
  spreadPoints: number;
  /** USD per lot, charged on opening and again on closing. */
  commissionPerSide: string;
}

/** Daily trading window in server time, "HH:MM". Outside it the symbol is closed. */
export interface TradingHours {
  from: string;
  to: string;
}

export interface SymbolSpec {
  symbol: string;
  name: string;
  type: SymbolType;
  base: string;
  quote: string;
  digits: number;
  /** Size of one pip, e.g. "0.0001" for EURUSD. Display only; stops/markup are in points (10^-digits). */
  pipSize: string;
  contractSize: string;
  minLot: string;
  maxLot: string;
  lotStep: string;
  spreadType: SpreadType;
  /** Spread and commission per account type. */
  pricing: Record<AccountType, TierPricing>;
  /** The client spread never goes below / above these (points). Null max = no cap. */
  minSpreadPoints: number;
  maxSpreadPoints: number | null;
  /** Minimum spread while news mode is on (`newsUntil`), and around the daily rollover (points). */
  newsSpreadPoints: number;
  rolloverSpreadPoints: number;
  /** News mode is on until this time (ms); set by an admin. */
  newsUntil: number | null;
  /** Set when a spread rule applies (see spread.ts): the quote carries exactly that spread, with no rounding point added. */
  exactSpread?: boolean;
  /** Null = the session hours only. */
  tradingHours: TradingHours | null;
  maxLeverage: number;
  /** Minimum SL/TP/pending distance from market, in points. */
  stopsLevelPoints: number;
  staleAfterSeconds: number;
  session: SessionKind;
  /** Product code at AllTick (case sensitive). */
  alltickCode: string;
}

/** Standard: spread only. Zero / Raw: market spread plus a commission on each side. */
const tiers = (standardPoints: number, zeroCommission: string, rawCommission: string): Record<AccountType, TierPricing> => ({
  standard: { spreadPoints: standardPoints, commissionPerSide: '0.00' },
  zero: { spreadPoints: 0, commissionPerSide: zeroCommission },
  raw: { spreadPoints: 0, commissionPerSide: rawCommission },
});

const fx = (
  symbol: string,
  name: string,
  digits: number,
  extra: Partial<SymbolSpec> = {},
): SymbolSpec => ({
  symbol,
  name,
  type: 'forex',
  base: symbol.slice(0, 3),
  quote: symbol.slice(3, 6),
  digits,
  pipSize: digits === 3 ? '0.01' : '0.0001',
  contractSize: '100000',
  minLot: '0.01',
  maxLot: '50',
  lotStep: '0.01',
  spreadType: 'floating',
  pricing: tiers(10, '3.50', '2.50'),
  minSpreadPoints: 0,
  maxSpreadPoints: 100,
  newsSpreadPoints: 20,
  rolloverSpreadPoints: 20,
  newsUntil: null,
  tradingHours: null,
  maxLeverage: 2000,
  stopsLevelPoints: 10,
  staleAfterSeconds: 20,
  session: 'fx',
  alltickCode: symbol,
  ...extra,
});

export const SYMBOLS: SymbolSpec[] = [
  fx('EURUSD', 'Euro vs US Dollar', 5),
  fx('GBPUSD', 'British Pound vs US Dollar', 5),
  fx('USDJPY', 'US Dollar vs Japanese Yen', 3),
  fx('AUDUSD', 'Australian Dollar vs US Dollar', 5),
  fx('USDCAD', 'US Dollar vs Canadian Dollar', 5),
  fx('USDCHF', 'US Dollar vs Swiss Franc', 5),
  fx('NZDUSD', 'New Zealand Dollar vs US Dollar', 5),
  fx('EURJPY', 'Euro vs Japanese Yen', 3),
  fx('GBPJPY', 'British Pound vs Japanese Yen', 3, { pricing: tiers(15, '3.50', '2.50') }),
  {
    symbol: 'XAUUSD',
    name: 'Gold vs US Dollar',
    type: 'metal',
    base: 'XAU',
    quote: 'USD',
    digits: 2,
    pipSize: '0.1',
    contractSize: '100',
    minLot: '0.01',
    maxLot: '50',
    lotStep: '0.01',
    spreadType: 'floating',
    pricing: tiers(30, '5.00', '3.50'),
    minSpreadPoints: 0,
    maxSpreadPoints: 500,
    newsSpreadPoints: 50,
    rolloverSpreadPoints: 50,
    newsUntil: null,
    tradingHours: { from: '00:05', to: '23:59' },
    maxLeverage: 2000,
    stopsLevelPoints: 50,
    staleAfterSeconds: 30,
    session: 'fx',
    alltickCode: 'GOLD',
  },
  {
    symbol: 'XAGUSD',
    name: 'Silver vs US Dollar',
    type: 'metal',
    base: 'XAG',
    quote: 'USD',
    digits: 3,
    pipSize: '0.01',
    contractSize: '5000',
    minLot: '0.01',
    maxLot: '20',
    lotStep: '0.01',
    spreadType: 'floating',
    pricing: tiers(30, '3.50', '2.50'),
    minSpreadPoints: 0,
    maxSpreadPoints: 100,
    newsSpreadPoints: 50,
    rolloverSpreadPoints: 50,
    newsUntil: null,
    tradingHours: { from: '00:05', to: '23:59' },
    maxLeverage: 2000,
    stopsLevelPoints: 50,
    staleAfterSeconds: 45,
    session: 'fx',
    alltickCode: 'Silver',
  },
  {
    symbol: 'USOIL',
    name: 'US Crude Oil (WTI)',
    type: 'energy',
    base: 'WTI',
    quote: 'USD',
    digits: 2,
    pipSize: '0.01',
    contractSize: '1000',
    minLot: '0.01',
    maxLot: '50',
    lotStep: '0.01',
    spreadType: 'floating',
    pricing: tiers(3, '3.00', '2.00'),
    minSpreadPoints: 0,
    maxSpreadPoints: 100,
    newsSpreadPoints: 10,
    rolloverSpreadPoints: 10,
    newsUntil: null,
    tradingHours: { from: '01:05', to: '23:55' },
    maxLeverage: 2000,
    stopsLevelPoints: 20,
    staleAfterSeconds: 30,
    session: 'fx',
    // AllTick's WTI crude code; check it against the product list on your plan.
    alltickCode: 'USOIL',
  },
  {
    symbol: 'BTCUSD',
    name: 'Bitcoin vs US Dollar',
    type: 'crypto',
    base: 'BTC',
    quote: 'USD',
    digits: 2,
    pipSize: '1',
    contractSize: '1',
    minLot: '0.01',
    maxLot: '10',
    lotStep: '0.01',
    spreadType: 'floating',
    pricing: tiers(1000, '3.50', '2.50'),
    minSpreadPoints: 0,
    maxSpreadPoints: null,
    newsSpreadPoints: 2000,
    rolloverSpreadPoints: 0,
    newsUntil: null,
    tradingHours: null,
    maxLeverage: 20,
    stopsLevelPoints: 1000,
    staleAfterSeconds: 20,
    session: 'always',
    alltickCode: 'BTCUSDT',
  },
  {
    symbol: 'ETHUSD',
    name: 'Ethereum vs US Dollar',
    type: 'crypto',
    base: 'ETH',
    quote: 'USD',
    digits: 2,
    pipSize: '0.1',
    contractSize: '1',
    minLot: '0.1',
    maxLot: '100',
    lotStep: '0.1',
    spreadType: 'floating',
    pricing: tiers(100, '3.50', '2.50'),
    minSpreadPoints: 0,
    maxSpreadPoints: null,
    newsSpreadPoints: 200,
    rolloverSpreadPoints: 0,
    newsUntil: null,
    tradingHours: null,
    maxLeverage: 20,
    stopsLevelPoints: 100,
    staleAfterSeconds: 20,
    session: 'always',
    alltickCode: 'ETHUSDT',
  },
];

export const SYMBOL_MAP: Record<string, SymbolSpec> = Object.fromEntries(
  SYMBOLS.map((s) => [s.symbol, s]),
);

export const getSpec = (symbol: string): SymbolSpec | undefined => SYMBOL_MAP[symbol];

/** What one unit of the price is quoted per: troy ounces for metals, barrels for oil, else the base currency. */
export const unitOf = (spec: Pick<SymbolSpec, 'type' | 'base'>): string =>
  spec.type === 'metal' ? 'oz' : spec.type === 'energy' ? 'bbl' : spec.base;

/** A price difference with its currency: "$1.00" for USD-quoted symbols, "0.015 JPY" otherwise. */
export const inQuoteCcy = (value: string, spec: Pick<SymbolSpec, 'quote'>): string =>
  spec.quote === 'USD' ? `$${value}` : `${value} ${spec.quote}`;

export const pointOf = (spec: Pick<SymbolSpec, 'digits'>): string =>
  spec.digits === 0 ? '1' : `0.${'0'.repeat(spec.digits - 1)}1`;

// ---------------- server time ----------------

/** US Eastern is on daylight time from the 2nd Sunday of March to the 1st Sunday of November (02:00 local). */
function nyDst(at: number): boolean {
  const y = new Date(at).getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + (n - 1) * 7;
  };
  const start = Date.UTC(y, 2, nthSunday(2, 2), 7); // 02:00 EST = 07:00 UTC
  const end = Date.UTC(y, 10, nthSunday(10, 1), 6); // 02:00 EDT = 06:00 UTC
  return at >= start && at < end;
}

/**
 * Server time, as brokers use it: New York + 7 h (GMT+2 in winter, GMT+3 in summer), so the daily
 * rollover (17:00 New York) is always 00:00. Trading hours and the rollover window are in this time.
 */
export const serverOffsetMinutes = (at: number): number => (nyDst(at) ? 180 : 120);

/** Minutes since server midnight. */
export function serverMinutes(at: number): number {
  const d = new Date(at + serverOffsetMinutes(at) * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export const SERVER_TIME_LABEL = 'server time (GMT+2, GMT+3 in summer)';

const hm = (s: string): number => {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export const isTimeHHMM = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Inside a daily "HH:MM"–"HH:MM" window (may wrap past midnight), end exclusive. */
export function inWindow(win: TradingHours, minutes: number): boolean {
  const a = hm(win.from);
  const b = hm(win.to);
  return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

/** Spreads widen for 10 minutes around the daily rollover (23:55–00:05 server time). */
export const ROLLOVER_WINDOW: TradingHours = { from: '23:55', to: '00:05' };
export const inRollover = (at: number): boolean => inWindow(ROLLOVER_WINDOW, serverMinutes(at));

/**
 * Market sessions in UTC. FX and metals trade Sunday ~21:00 to Friday ~22:00 UTC (the window covers
 * both DST and standard time; missing ticks inside it are handled by stale detection). Crypto is 24/7.
 * A symbol with trading hours is also closed outside them each day.
 */
export function isMarketOpen(spec: Pick<SymbolSpec, 'session'> & { tradingHours?: TradingHours | null }, at: number = Date.now()): boolean {
  if (spec.tradingHours && !inWindow(spec.tradingHours, serverMinutes(at))) return false;
  if (spec.session === 'always') return true;
  const d = new Date(at);
  const day = d.getUTCDay(); // 0 = Sunday
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 6) return false;
  if (day === 0) return minutes >= 21 * 60;
  if (day === 5) return minutes < 22 * 60;
  return true;
}
