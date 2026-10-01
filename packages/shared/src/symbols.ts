export type SymbolType = 'forex' | 'metal' | 'crypto';
export type SessionKind = 'fx' | 'always';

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
  /** Extra spread added on top of the provider spread, in points, split evenly between bid and ask. */
  spreadMarkupPoints: number;
  commissionPerLot: string;
  maxLeverage: number;
  /** Minimum SL/TP/pending distance from market, in points. */
  stopsLevelPoints: number;
  staleAfterSeconds: number;
  session: SessionKind;
  /** Product code at AllTick (case sensitive). */
  alltickCode: string;
}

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
  spreadMarkupPoints: 3,
  commissionPerLot: '3.00',
  maxLeverage: 500,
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
  fx('GBPJPY', 'British Pound vs Japanese Yen', 3, { spreadMarkupPoints: 5 }),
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
    maxLot: '20',
    lotStep: '0.01',
    spreadMarkupPoints: 10,
    commissionPerLot: '3.00',
    maxLeverage: 200,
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
    spreadMarkupPoints: 10,
    commissionPerLot: '3.00',
    maxLeverage: 100,
    stopsLevelPoints: 50,
    staleAfterSeconds: 45,
    session: 'fx',
    alltickCode: 'Silver',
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
    spreadMarkupPoints: 1000,
    commissionPerLot: '0.00',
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
    spreadMarkupPoints: 100,
    commissionPerLot: '0.00',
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

export const pointOf = (spec: Pick<SymbolSpec, 'digits'>): string =>
  spec.digits === 0 ? '1' : `0.${'0'.repeat(spec.digits - 1)}1`;

/**
 * Market sessions in UTC. FX and metals trade Sunday ~21:00 to Friday ~22:00 UTC (the window covers
 * both DST and standard time; missing ticks inside it are handled by stale detection). Crypto is 24/7.
 */
export function isMarketOpen(spec: Pick<SymbolSpec, 'session'>, at: number = Date.now()): boolean {
  if (spec.session === 'always') return true;
  const d = new Date(at);
  const day = d.getUTCDay(); // 0 = Sunday
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 6) return false;
  if (day === 0) return minutes >= 21 * 60;
  if (day === 5) return minutes < 22 * 60;
  return true;
}
