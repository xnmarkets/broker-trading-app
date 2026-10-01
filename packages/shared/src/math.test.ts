import { describe, expect, it } from 'vitest';
import {
  accountMetrics,
  applyMarkup,
  commissionFor,
  normalizeVolume,
  pendingTriggered,
  pnlUsd,
  requiredMargin,
  stopHit,
  stopOutPlan,
  toUsd,
  validatePendingPrice,
  validateStops,
  validateVolume,
  type BidAsk,
  type RateLookup,
} from './math';
import { SYMBOL_MAP, isMarketOpen } from './symbols';

const quotes: Record<string, BidAsk> = {
  EURUSD: { bid: '1.10000', ask: '1.10010' },
  USDJPY: { bid: '150.000', ask: '150.020' },
  XAUUSD: { bid: '2400.00', ask: '2400.40' },
  BTCUSD: { bid: '60000.00', ask: '60010.00' },
  GBPUSD: { bid: '1.27000', ask: '1.27010' },
};
const rates: RateLookup = (s) => quotes[s];
const spec = (s: string) => SYMBOL_MAP[s]!;

describe('conversion', () => {
  it('USD is 1:1', () => expect(toUsd('100', 'USD', rates).toFixed(2)).toBe('100.00'));
  it('JPY converts via inverse USDJPY mid', () =>
    expect(toUsd('150010', 'JPY', rates).toFixed(2)).toBe('1000.00'));
  it('EUR converts via direct EURUSD mid', () =>
    expect(toUsd('1000', 'EUR', rates).toFixed(2)).toBe('1100.05'));
  it('throws when no rate exists', () => expect(() => toUsd('1', 'SEK', rates)).toThrow());
});

describe('required margin', () => {
  it('EURUSD 1 lot @ 1:100', () =>
    expect(
      requiredMargin({ spec: spec('EURUSD'), lots: '1', price: '1.10010', leverage: 100, rates }).toFixed(2),
    ).toBe('1100.10'));

  it('USDJPY 1 lot @ 1:100 is ~1000 USD (base is USD)', () =>
    // notional 100000 × 150.020 JPY ÷ 150.010 mid = 100006.67 USD → ÷100 = 1000.07 (rounded up)
    expect(
      requiredMargin({ spec: spec('USDJPY'), lots: '1', price: '150.020', leverage: 100, rates }).toFixed(2),
    ).toBe('1000.07'));

  it('XAUUSD 0.5 lot @ 1:100', () =>
    expect(
      requiredMargin({ spec: spec('XAUUSD'), lots: '0.5', price: '2400.40', leverage: 100, rates }).toFixed(2),
    ).toBe('1200.20'));

  it('BTCUSD caps account leverage at symbol max (1:20)', () =>
    expect(
      requiredMargin({ spec: spec('BTCUSD'), lots: '0.1', price: '60010', leverage: 500, rates }).toFixed(2),
    ).toBe('300.05'));
});

describe('P&L', () => {
  it('EURUSD buy +10 pips on 1 lot = +100 USD', () =>
    expect(
      pnlUsd({ spec: spec('EURUSD'), side: 'buy', lots: '1', openPrice: '1.10010', closePrice: '1.10110', rates }).toFixed(2),
    ).toBe('100.00'));

  it('EURUSD sell loses when price rises', () =>
    expect(
      pnlUsd({ spec: spec('EURUSD'), side: 'sell', lots: '0.1', openPrice: '1.10000', closePrice: '1.10050', rates }).toFixed(2),
    ).toBe('-5.00'));

  it('USDJPY buy 1 lot +1.000 JPY converts at USDJPY', () =>
    // 1.000 × 100000 = 100000 JPY ÷ 150.010 = 666.62 USD
    expect(
      pnlUsd({ spec: spec('USDJPY'), side: 'buy', lots: '1', openPrice: '149.000', closePrice: '150.000', rates }).toFixed(2),
    ).toBe('666.62'));

  it('XAUUSD sell 1 lot, gold falls $10 = +1000', () =>
    expect(
      pnlUsd({ spec: spec('XAUUSD'), side: 'sell', lots: '1', openPrice: '2410.00', closePrice: '2400.00', rates }).toFixed(2),
    ).toBe('1000.00'));

  it('BTCUSD buy 0.5 lot +$1000 = +500', () =>
    expect(
      pnlUsd({ spec: spec('BTCUSD'), side: 'buy', lots: '0.5', openPrice: '60000', closePrice: '61000', rates }).toFixed(2),
    ).toBe('500.00'));
});

describe('account metrics', () => {
  it('zero positions: equity = balance, margin level null', () => {
    const m = accountMetrics('10000', []);
    expect(m.equity.toFixed(2)).toBe('10000.00');
    expect(m.freeMargin.toFixed(2)).toBe('10000.00');
    expect(m.marginLevel).toBeNull();
  });

  it('sums pnl and margin', () => {
    const m = accountMetrics('10000', [
      { margin: '1000', pnl: '-200' },
      { margin: '500', pnl: '50' },
    ]);
    expect(m.equity.toFixed(2)).toBe('9850.00');
    expect(m.usedMargin.toFixed(2)).toBe('1500.00');
    expect(m.freeMargin.toFixed(2)).toBe('8350.00');
    expect(m.marginLevel!.toFixed(2)).toBe('656.67');
  });
});

describe('volume', () => {
  const eu = spec('EURUSD');
  it('accepts valid volumes', () => {
    expect(validateVolume(eu, '0.01')).toBeNull();
    expect(validateVolume(eu, '1.25')).toBeNull();
    expect(validateVolume(eu, '50')).toBeNull();
  });
  it('rejects off-step, too small, too large, garbage', () => {
    expect(validateVolume(eu, '0.015')).toBe('BAD_STEP');
    expect(validateVolume(eu, '0.001')).toBe('TOO_SMALL');
    expect(validateVolume(eu, '50.01')).toBe('TOO_LARGE');
    expect(validateVolume(eu, '1e2')).toBe('NOT_A_NUMBER');
    expect(validateVolume(eu, '-1')).toBe('NOT_A_NUMBER');
  });
  it('ETHUSD uses 0.1 step', () => {
    expect(validateVolume(spec('ETHUSD'), '0.15')).toBe('BAD_STEP');
    expect(validateVolume(spec('ETHUSD'), '0.3')).toBeNull();
  });
  it('normalizes to the grid', () => {
    expect(normalizeVolume(eu, '0.016')).toBe('0.02');
    expect(normalizeVolume(eu, '0')).toBe('0.01');
    expect(normalizeVolume(eu, '99')).toBe('50.00');
  });
});

describe('markup and commission', () => {
  it('splits markup across bid and ask', () => {
    const q = applyMarkup({ bid: '1.10000', ask: '1.10002' }, { digits: 5, spreadMarkupPoints: 4 });
    expect(q).toEqual({ bid: '1.09998', ask: '1.10004' });
  });
  it('odd markup rounds in the broker direction', () => {
    const q = applyMarkup({ bid: '1.10000', ask: '1.10000' }, { digits: 5, spreadMarkupPoints: 3 });
    expect(q).toEqual({ bid: '1.09998', ask: '1.10002' });
  });
  it('commission per lot', () => expect(commissionFor(spec('EURUSD'), '0.37').toFixed(2)).toBe('1.11'));
});

describe('stops and pending', () => {
  const eu = spec('EURUSD'); // stops level 10 points = 0.00010
  it('buy SL below bid, TP above bid', () => {
    expect(validateStops({ spec: eu, side: 'buy', ref: '1.10000', sl: '1.09990', tp: '1.10010' })).toBeNull();
    expect(validateStops({ spec: eu, side: 'buy', ref: '1.10000', sl: '1.09995' })).toBe('SL');
    expect(validateStops({ spec: eu, side: 'buy', ref: '1.10000', tp: '1.09000' })).toBe('TP');
  });
  it('sell SL above ask, TP below ask', () => {
    expect(validateStops({ spec: eu, side: 'sell', ref: '1.10010', sl: '1.10100', tp: '1.09000' })).toBeNull();
    expect(validateStops({ spec: eu, side: 'sell', ref: '1.10010', sl: '1.09000' })).toBe('SL');
  });
  it('pending price must be on the correct side', () => {
    const q = quotes.EURUSD!;
    expect(validatePendingPrice({ spec: eu, type: 'buy_limit', price: '1.09900', quote: q })).toBe(true);
    expect(validatePendingPrice({ spec: eu, type: 'buy_limit', price: '1.10100', quote: q })).toBe(false);
    expect(validatePendingPrice({ spec: eu, type: 'buy_stop', price: '1.10100', quote: q })).toBe(true);
    expect(validatePendingPrice({ spec: eu, type: 'sell_limit', price: '1.10100', quote: q })).toBe(true);
    expect(validatePendingPrice({ spec: eu, type: 'sell_stop', price: '1.10100', quote: q })).toBe(false);
  });
  it('pending triggers', () => {
    expect(pendingTriggered('buy_limit', '1.10010', { bid: '1.10000', ask: '1.10010' })).toBe(true);
    expect(pendingTriggered('buy_limit', '1.10009', { bid: '1.10000', ask: '1.10010' })).toBe(false);
    expect(pendingTriggered('sell_stop', '1.10000', { bid: '1.09999', ask: '1.10010' })).toBe(true);
  });
  it('SL/TP hits use the closing side of the quote', () => {
    expect(stopHit({ side: 'buy', sl: '1.10000', tp: null }, { bid: '1.10000', ask: '1.10010' })).toBe('sl');
    expect(stopHit({ side: 'buy', sl: null, tp: '1.10010' }, { bid: '1.10000', ask: '1.10010' })).toBeNull();
    expect(stopHit({ side: 'sell', sl: '1.10010', tp: null }, { bid: '1.10000', ask: '1.10010' })).toBe('sl');
    expect(stopHit({ side: 'sell', sl: null, tp: '1.10010' }, { bid: '1.10000', ask: '1.10010' })).toBe('tp');
  });
});

describe('stop-out cascade', () => {
  it('closes most-losing first until above level', () => {
    // balance 1000; equity = 1000 - 600 - 300 + 10 = 110; used 300 → 36.7% < 50
    const plan = stopOutPlan(
      '1000',
      [
        { id: 'a', margin: '100', pnl: '-300', closable: true },
        { id: 'b', margin: '100', pnl: '-600', closable: true },
        { id: 'c', margin: '100', pnl: '10', closable: true },
      ],
      '50',
    );
    // close b → balance 400, equity 110, used 200 → 55% ≥ 50 → stop
    expect(plan).toEqual(['b']);
  });

  it('cascades through several positions', () => {
    const plan = stopOutPlan(
      '1000',
      [
        { id: 'a', margin: '400', pnl: '-500', closable: true },
        { id: 'b', margin: '400', pnl: '-450', closable: true },
      ],
      '50',
    );
    // equity 50 / 800 = 6% → close a (bal 500, eq 50, used 400 = 12.5%) → close b
    expect(plan).toEqual(['a', 'b']);
  });

  it('skips positions whose prices are stale', () => {
    const plan = stopOutPlan(
      '1000',
      [
        { id: 'a', margin: '400', pnl: '-900', closable: false },
        { id: 'b', margin: '400', pnl: '-50', closable: true },
      ],
      '50',
    );
    expect(plan).toEqual(['b']);
  });

  it('does nothing when healthy or flat', () => {
    expect(stopOutPlan('1000', [], '50')).toEqual([]);
    expect(stopOutPlan('1000', [{ id: 'a', margin: '100', pnl: '0', closable: true }], '50')).toEqual([]);
  });
});

describe('sessions', () => {
  const eu = spec('EURUSD');
  it('fx closed on Saturday, open midweek', () => {
    expect(isMarketOpen(eu, Date.UTC(2026, 8, 26, 12))).toBe(false); // Sat
    expect(isMarketOpen(eu, Date.UTC(2026, 8, 30, 12))).toBe(true); // Wed
    expect(isMarketOpen(eu, Date.UTC(2026, 8, 27, 20))).toBe(false); // Sun 20:00
    expect(isMarketOpen(eu, Date.UTC(2026, 8, 27, 21, 30))).toBe(true); // Sun 21:30
  });
  it('crypto always open', () => expect(isMarketOpen(spec('BTCUSD'), Date.UTC(2026, 8, 26, 12))).toBe(true));
});
