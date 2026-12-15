import { describe, expect, it } from 'vitest';
import { accountQuote, quoteFromBoard, type BoardQuote } from './feed';
import { clientQuote } from './math';
import { applyRule, customSpreadOf, describeRule, pickRule, pointsPerPip, resolveRule, rulePoints, rulesProblem, spreadBreakdown, withCustomSpread, type SpreadRule } from './spread';
import { ACCOUNT_TYPES, SYMBOLS, getSpec } from './symbols';

const NOON = Date.UTC(2026, 8, 30, 12, 0, 0);
const gold = getSpec('XAUUSD')!;
const eur = getSpec('EURUSD')!;
const add = (value: number, symbol: string | null = null, unit: 'points' | 'pips' = 'points'): SpreadRule => ({ symbol, mode: 'floating', unit, value });
const fixed = (value: number, symbol: string | null = null, unit: 'points' | 'pips' = 'points'): SpreadRule => ({ symbol, mode: 'fixed', unit, value });

describe('spread rules', () => {
  it('converts pips to points with each symbol’s own digits', () => {
    expect(Object.fromEntries(['EURUSD', 'USDJPY', 'XAUUSD', 'BTCUSD'].map((s) => [s, pointsPerPip(getSpec(s)!)]))).toEqual({ EURUSD: 10, USDJPY: 10, XAUUSD: 10, BTCUSD: 100 });
    expect(rulePoints({ unit: 'pips', value: 1.5 }, eur)).toBe(15);
    expect(rulePoints({ unit: 'pips', value: -0.5 }, gold)).toBe(-5);
    expect(rulePoints({ unit: 'points', value: 12 }, eur)).toBe(12);
  });

  it('resolves client → group → global, a symbol’s own rule before the all-symbols one', () => {
    const levels = { client: [add(1, 'EURUSD')], group: [add(2), add(3, 'XAUUSD')], global: [add(4), add(5, 'EURUSD')] };
    expect(resolveRule(levels, 'EURUSD')).toEqual({ level: 'client', rule: add(1, 'EURUSD') });
    expect(resolveRule(levels, 'XAUUSD')).toEqual({ level: 'group', rule: add(3, 'XAUUSD') });
    expect(resolveRule(levels, 'USDJPY')).toEqual({ level: 'group', rule: add(2) });
    expect(resolveRule({ global: levels.global }, 'USDJPY')?.level).toBe('global');
    expect(resolveRule({}, 'EURUSD')).toBeNull();
    expect(pickRule(levels.global, 'EURUSD')?.value).toBe(5);
  });

  it('20 base + 10 additional = 30 final', () => {
    const spec = { ...gold, pricing: { ...gold.pricing, standard: { ...gold.pricing.standard, spreadPoints: 0 } } };
    const b = spreadBreakdown({ bid: '2400.00', ask: '2400.20' }, spec, 'standard', NOON, add(10));
    expect(b).toMatchObject({ marketPoints: 20, basePoints: 20, adjustPoints: 10, finalPoints: 30, held: null });
  });

  it('gives exactly the spread set, on every symbol, account type and odd or even value', () => {
    for (const spec of SYMBOLS) {
      for (const points of [0, 1, 2, 7, 10, 33]) {
        for (const t of ACCOUNT_TYPES) {
          const raw = { bid: (100).toFixed(spec.digits), ask: (100).toFixed(spec.digits) };
          const open = { ...spec, minSpreadPoints: 0, maxSpreadPoints: null };
          expect(spreadBreakdown(raw, open, t, NOON, fixed(points)).finalPoints, `${spec.symbol} ${t} ${points}`).toBe(points);
        }
      }
    }
  });

  it('holds the result inside the limits, news and rollover floors', () => {
    const raw = { bid: '2400.00', ask: '2400.10' };
    expect(spreadBreakdown(raw, { ...gold, minSpreadPoints: 25 }, 'standard', NOON, add(-30))).toMatchObject({ adjustPoints: -30, finalPoints: 25, held: 'min' });
    expect(spreadBreakdown(raw, { ...gold, maxSpreadPoints: 60 }, 'standard', NOON, add(100))).toMatchObject({ finalPoints: 60, held: 'max' });
    expect(spreadBreakdown(raw, gold, 'standard', NOON, add(-100))).toMatchObject({ finalPoints: 0, held: 'min' });
    expect(spreadBreakdown(raw, { ...gold, newsUntil: NOON + 1 }, 'standard', NOON, fixed(20))).toMatchObject({ finalPoints: 50, held: 'news' });
  });

  it('no rule leaves the quote exactly as before', () => {
    for (const spec of SYMBOLS) expect(applyRule(spec, null)).toBe(spec);
  });

  it('the app prices a client’s spread the same as the server', () => {
    const raw = { bid: '2400.01', ask: '2400.12' };
    for (const rule of [add(7), add(-9), fixed(13), add(1.5, 'XAUUSD', 'pips')]) {
      const server = applyRule(gold, rule);
      // The app's spec already carries the global rule; the custom spread must replace it, not stack.
      const app = withCustomSpread(applyRule(gold, add(40)), customSpreadOf(gold, rule));
      for (const t of ACCOUNT_TYPES) {
        const q: BoardQuote = { bid: '1.00', ask: '2.00', ts: NOON, at: NOON, streamed: true, rawBid: raw.bid, rawAsk: raw.ask };
        const want = clientQuote(raw, server, t, NOON);
        expect(accountQuote(q, t, app)).toEqual(want);
        expect(quoteFromBoard(gold, { quotes: { XAUUSD: q }, live: {}, feed: { connected: true, outage: false } } as never, NOON, t, app)).toMatchObject(want);
      }
    }
  });

  it('refuses invalid values and values outside the limits', () => {
    const specs = SYMBOLS.map((s) => (s.symbol === 'XAUUSD' ? { ...s, minSpreadPoints: 10, maxSpreadPoints: 100 } : s));
    const problem = (...r: SpreadRule[]) => rulesProblem(r, specs);
    expect(problem(add(10))).toBeNull();
    expect(problem(add(NaN))).toMatch('Enter a number');
    expect(problem(add(1.5))).toMatch('whole number');
    expect(problem(add(1.234, null, 'pips'))).toMatch('2 decimals');
    expect(problem(add(0.25, 'EURUSD', 'pips'))).toMatch('whole number of points');
    expect(problem(fixed(-1, 'EURUSD'))).toMatch('negative');
    expect(problem(fixed(101, 'XAUUSD'))).toMatch('above the maximum of 100');
    expect(problem(fixed(9, 'XAUUSD'))).toMatch('below the minimum of 10');
    expect(problem(add(-21, 'XAUUSD'))).toMatch('below the minimum');
    expect(problem(add(71, 'XAUUSD'))).toMatch('above the maximum');
    expect(problem(add(70, 'XAUUSD'))).toBeNull();
    expect(problem(add(1, 'NOPE'))).toMatch('Unknown symbol');
    expect(problem(add(1, 'EURUSD'), add(2, 'EURUSD'))).toMatch('more than one');
    // An all-symbols rule is checked only on the symbols it reaches.
    expect(problem(fixed(5))).toMatch('XAUUSD');
    expect(problem(fixed(5), add(0, 'XAUUSD'))).toBeNull();
  });

  it('describes rules', () => {
    expect([add(10), add(-0.5, null, 'pips'), fixed(1), add(0), null].map(describeRule)).toEqual(['+10 points', '−0.5 pips', 'Fixed 1 point', 'No adjustment', 'Not set']);
  });
});
