import { D, dec } from './decimal';
import { clientQuote, clientSpread, type BidAsk, type PricingSpec, type SpreadHeld } from './math';
import { ACCOUNT_TYPES, pointOf, type AccountType, type SpreadType, type SymbolSpec } from './symbols';

// Spread rules (admin → Spread control). A rule changes a symbol's base spread (Markets & risk: the
// market spread plus the account type's points, or a fixed number of points) for everyone, a client
// group or one client. Only one rule applies to a client and symbol, the first found in this order:
//   client → group → global, and within each: the symbol's own rule → the all-symbols rule.
// The result is then held between the symbol's minimum and maximum spread by clientSpread.

export type SpreadUnit = 'points' | 'pips';

export interface SpreadRule {
  /** Null = every symbol that has no rule of its own at the same level. */
  symbol: string | null;
  /** floating: `value` is added to the base spread (negative = tighter). fixed: `value` is the whole spread. */
  mode: SpreadType;
  unit: SpreadUnit;
  value: number;
}

export type SpreadLevel = 'client' | 'group' | 'global';
export interface AppliedRule {
  level: SpreadLevel;
  rule: SpreadRule;
}

type PipSpec = Pick<SymbolSpec, 'digits' | 'pipSize'>;

export const pointsPerPip = (spec: PipSpec): number => dec(spec.pipSize).div(pointOf(spec)).toNumber();

/** A rule's value in this symbol's points; an all-symbols rule in pips rounds to the symbol's nearest point. */
export const rulePoints = (rule: Pick<SpreadRule, 'unit' | 'value'>, spec: PipSpec): number =>
  (rule.unit === 'pips' ? dec(rule.value).mul(pointsPerPip(spec)) : dec(rule.value)).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();

/** The rule for a symbol at one level: its own before the all-symbols one. */
export const pickRule = (rules: readonly SpreadRule[], symbol: string): SpreadRule | null =>
  rules.find((r) => r.symbol === symbol) ?? rules.find((r) => r.symbol === null) ?? null;

/** Client, then group, then global. Null = the base spread applies. */
export function resolveRule(levels: Partial<Record<SpreadLevel, readonly SpreadRule[]>>, symbol: string): AppliedRule | null {
  for (const level of ['client', 'group', 'global'] as const) {
    const rule = pickRule(levels[level] ?? [], symbol);
    if (rule) return { level, rule };
  }
  return null;
}

/** The symbol's spec with a rule folded into its pricing. Commission and the limits don't change. */
export function applyRule<S extends PricingSpec & PipSpec>(spec: S, rule: SpreadRule | null): S {
  if (!rule) return spec;
  const points = rulePoints(rule, spec);
  const pricing = { ...spec.pricing };
  for (const t of ACCOUNT_TYPES) pricing[t] = { ...pricing[t], spreadPoints: rule.mode === 'fixed' ? points : pricing[t].spreadPoints + points };
  return { ...spec, spreadType: rule.mode === 'fixed' ? 'fixed' : spec.spreadType, pricing, exactSpread: true };
}

/** What the app needs to price a client with their own spread: the resolved result, not the rules. */
export interface CustomSpread {
  symbol: string;
  spreadType: SpreadType;
  spreadPoints: Record<AccountType, number>;
}

export function customSpreadOf(spec: SymbolSpec, rule: SpreadRule): CustomSpread {
  const s = applyRule(spec, rule);
  return {
    symbol: spec.symbol,
    spreadType: s.spreadType,
    spreadPoints: { standard: s.pricing.standard.spreadPoints, zero: s.pricing.zero.spreadPoints, raw: s.pricing.raw.spreadPoints },
  };
}

export function withCustomSpread(spec: SymbolSpec, c: CustomSpread): SymbolSpec {
  const pricing = { ...spec.pricing };
  for (const t of ACCOUNT_TYPES) pricing[t] = { ...pricing[t], spreadPoints: c.spreadPoints[t] };
  return { ...spec, spreadType: c.spreadType, pricing, exactSpread: true };
}

const MAX_POINTS = 1_000_000;

/**
 * Why a rule can't be saved for a symbol, or null. The limits are checked on the configured spread
 * (before the market's own, which moves all the time), for the widest account type: Zero and Raw
 * already sit at the minimum, so a decrease for Standard must not be refused because of them. The
 * engine holds every live quote inside the limits whatever the rule says.
 */
export function ruleProblem(
  rule: SpreadRule,
  spec: Pick<SymbolSpec, 'symbol' | 'digits' | 'pipSize' | 'pricing' | 'minSpreadPoints' | 'maxSpreadPoints'>,
): string | null {
  if (!Number.isFinite(rule.value)) return 'Enter a number.';
  const v = dec(rule.value);
  if (rule.unit === 'points' && !v.isInteger()) return 'Points must be a whole number.';
  if (rule.unit === 'pips' && v.decimalPlaces() > 2) return 'Pips can have at most 2 decimals.';
  if (rule.mode === 'fixed' && v.lt(0)) return 'A fixed spread can’t be negative.';
  const exact = rule.unit === 'pips' ? v.mul(pointsPerPip(spec)) : v;
  if (rule.symbol !== null && !exact.isInteger()) return `${spec.symbol}: ${rule.value} pips isn’t a whole number of points (1 pip = ${pointsPerPip(spec)} points).`;
  const points = rulePoints(rule, spec);
  if (Math.abs(points) > MAX_POINTS) return `${spec.symbol}: at most ${MAX_POINTS.toLocaleString('en-US')} points.`;
  const total = rule.mode === 'fixed' ? points : Math.max(...ACCOUNT_TYPES.map((t) => spec.pricing[t].spreadPoints)) + points;
  const what = rule.mode === 'fixed' ? `a fixed spread of ${total} points` : `the spread would be ${total} points before the market spread, which`;
  if (spec.maxSpreadPoints !== null && total > spec.maxSpreadPoints && (rule.mode === 'fixed' || points > 0)) {
    return `${spec.symbol}: ${what} is above the maximum of ${spec.maxSpreadPoints} points.`;
  }
  if (total < spec.minSpreadPoints && (rule.mode === 'fixed' || points < 0)) {
    return `${spec.symbol}: ${what} is below the minimum of ${spec.minSpreadPoints} points.`;
  }
  return null;
}

/** The first problem in one level's rules, or null. An all-symbols rule is checked on every symbol it reaches. */
export function rulesProblem(rules: readonly SpreadRule[], specs: readonly SymbolSpec[]): string | null {
  const seen = new Set<string | null>();
  for (const rule of rules) {
    if (seen.has(rule.symbol)) return `${rule.symbol ?? 'All symbols'} has more than one rule.`;
    seen.add(rule.symbol);
  }
  for (const rule of rules) {
    const reach = specs.filter((s) => (rule.symbol === null ? !seen.has(s.symbol) : s.symbol === rule.symbol));
    if (rule.symbol !== null && reach.length === 0) return `Unknown symbol ${rule.symbol}.`;
    for (const s of reach) {
      const problem = ruleProblem(rule, s);
      if (problem) return problem;
    }
  }
  return null;
}

/** "+10 points", "−0.5 pips", "Fixed 20 points", "No adjustment". */
export function describeRule(rule: Pick<SpreadRule, 'mode' | 'unit' | 'value'> | null): string {
  if (!rule) return 'Not set';
  const unit = Math.abs(rule.value) === 1 ? rule.unit.slice(0, -1) : rule.unit;
  if (rule.mode === 'fixed') return `Fixed ${rule.value} ${unit}`;
  if (rule.value === 0) return 'No adjustment';
  return `${rule.value > 0 ? '+' : '−'}${Math.abs(rule.value)} ${unit}`;
}

export interface SpreadBreakdown {
  /** The market's own spread. */
  marketPoints: number;
  /** The base spread before any rule. */
  basePoints: number;
  /** What the rule adds; for a fixed rule, the difference to the base. */
  adjustPoints: number;
  /** The spread the client actually gets: Ask − Bid of `quote`. */
  finalPoints: number;
  /** Set when a limit (or news / rollover) decided the final spread instead of base + adjustment. */
  held: SpreadHeld | null;
  quote: BidAsk;
}

/** Base + adjustment = final for one market quote, computed with the function that prices real quotes. */
export function spreadBreakdown(raw: BidAsk, spec: PricingSpec & PipSpec, type: AccountType, at: number, rule: SpreadRule | null): SpreadBreakdown {
  const eff = applyRule(spec, rule);
  const base = clientSpread(raw, spec, type, at).configured;
  const { configured, held } = clientSpread(raw, eff, type, at);
  const quote = clientQuote(raw, eff, type, at);
  const point = pointOf(spec);
  return {
    marketPoints: dec(raw.ask).minus(raw.bid).div(point).toNumber(),
    basePoints: base.toNumber(),
    adjustPoints: configured.minus(base).toNumber(),
    finalPoints: dec(quote.ask).minus(quote.bid).div(point).toNumber(),
    held,
    quote,
  };
}
