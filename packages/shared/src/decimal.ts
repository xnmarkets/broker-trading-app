import Decimal from 'decimal.js';

// One configured Decimal constructor for every money/price path. Never use JS floats for these.
export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;
export type DecLike = Dec | string | number;

export const dec = (v: DecLike): Dec => new D(v);
export const ZERO = new D(0);

/** Fixed-point string with exactly `dp` decimals. */
export const fixed = (v: DecLike, dp: number): string => dec(v).toFixed(dp);

/** Money is stored and sent with 2 decimals (USD cents). */
export const money = (v: DecLike): string => dec(v).toDecimalPlaces(2).toFixed(2);

export const isDecimalString = (s: unknown): s is string =>
  typeof s === 'string' && /^-?\d+(\.\d+)?$/.test(s.trim());
