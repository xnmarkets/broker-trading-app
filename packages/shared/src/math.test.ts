import { describe, expect, it } from 'vitest';
import {
  accountMetrics,
  clientQuote,
  clientQuotes,
  pipValueUsd,
  pointsToPrice,
  priceToPips,
  spreadLabel,
  pointsFromPrice,
  spreadCostUsd,
  spreadPrice,
  commissionSides,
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
import { SYMBOL_MAP, inRollover, isMarketOpen, serverMinutes } from './symbols';

const quotes: Record<string, BidAsk> = {
  EURUSD: { bid: '1.10000', ask: '1.10010' },
  USDJPY: { bid: '150.000', ask: '150.020' },
  XAUUSD: { bid: '2400.00', ask: '2400.40' },
  BTCUSD: { bid: '60000.00', ask: '60010.00' },
  GBPUSD: { bid: '1.27000', ask: '1.27010' },
};
const rates: RateLookup = (s) => quotes[s];
const spec = (s: string) => SYMBOL_MAP[s]!;

describe('spread', () => {
  const gold = { bid: '2400.00', ask: '2401.00' };
  it('is a price difference in the quote currency', () => {
    expect(spreadPrice(gold, spec('XAUUSD'))).toBe('1.00');
    expect(spreadPrice(quotes.EURUSD!, spec('EURUSD'))).toBe('0.00010');
  });
  it('costs spread × 100 oz × lots on gold', () => {
    const cost = (lots: string) => spreadCostUsd({ spec: spec('XAUUSD'), lots, quote: gold, rates }).toFixed(2);
    expect(cost('0.01')).toBe('1.00');
    expect(cost('0.10')).toBe('10.00');
    expect(cost('0.50')).toBe('50.00');
    expect(cost('1.00')).toBe('100.00');
  });
  it('converts a non-USD quote currency', () => {
    // 0.020 JPY × 100,000 × 1 lot = 2,000 JPY ≈ $13.33 at the USDJPY mid.
    expect(spreadCostUsd({ spec: spec('USDJPY'), lots: '1', quote: quotes.USDJPY!, rates }).toFixed(2)).toBe('13.33');
  });
  it('round-trips markup between points and price', () => {
    expect(pointsToPrice(100, spec('XAUUSD'))).toBe('1.00');
    expect(pointsFromPrice('0.35', spec('XAUUSD'))).toBe(35);
  });
});

describe('server time', () => {
  it('is New York + 7 h: GMT+2 in winter, GMT+3 in summer', () => {
    expect(serverMinutes(Date.UTC(2026, 0, 14, 22, 0))).toBe(0);
    expect(serverMinutes(Date.UTC(2026, 6, 14, 21, 0))).toBe(0);
  });
  it('widens around the rollover only', () => {
    expect(inRollover(Date.UTC(2026, 0, 14, 21, 58))).toBe(true);
    expect(inRollover(Date.UTC(2026, 0, 14, 22, 4))).toBe(true);
    expect(inRollover(Date.UTC(2026, 0, 14, 22, 6))).toBe(false);
  });
  it('closes gold outside 00:05–23:59 server time', () => {
    expect(isMarketOpen(spec('XAUUSD'), Date.UTC(2026, 0, 14, 22, 2))).toBe(false);
    expect(isMarketOpen(spec('XAUUSD'), Date.UTC(2026, 0, 14, 22, 10))).toBe(true);
  });
});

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

describe('account-type pricing', () => {
  const NOON = Date.UTC(2026, 0, 14, 12); // Wednesday, outside rollover
  const ROLL = Date.UTC(2026, 0, 14, 22, 0); // 00:00 server time in winter (GMT+2)
  const eu = { ...spec('EURUSD'), pricing: { standard: { spreadPoints: 4, commissionPerSide: '0' }, zero: { spreadPoints: 0, commissionPerSide: '3.50' }, raw: { spreadPoints: 0, commissionPerSide: '2.50' } } };
  it('floating: market spread plus the type\'s points, split across bid and ask', () => {
    expect(clientQuote({ bid: '1.10000', ask: '1.10002' }, eu, 'standard', NOON)).toEqual({ bid: '1.09998', ask: '1.10004' });
    expect(clientQuote({ bid: '1.10000', ask: '1.10002' }, eu, 'zero', NOON)).toEqual({ bid: '1.10000', ask: '1.10002' });
  });
  it('odd spreads round in the broker direction', () => {
    const odd = { ...eu, pricing: { ...eu.pricing, standard: { spreadPoints: 3, commissionPerSide: '0' } } };
    expect(clientQuote({ bid: '1.10000', ask: '1.10000' }, odd, 'standard', NOON)).toEqual({ bid: '1.09998', ask: '1.10002' });
  });
  it('fixed spread ignores the market spread', () => {
    const fixed = { ...eu, spreadType: 'fixed' as const, pricing: { ...eu.pricing, standard: { spreadPoints: 10, commissionPerSide: '0' } } };
    expect(clientQuote({ bid: '1.10000', ask: '1.10030' }, fixed, 'standard', NOON)).toEqual({ bid: '1.10010', ask: '1.10020' });
  });
  it('holds the spread between min and max', () => {
    const capped = { ...eu, minSpreadPoints: 5, maxSpreadPoints: 20 };
    expect(clientQuote({ bid: '1.10000', ask: '1.10000' }, capped, 'zero', NOON)).toEqual({ bid: '1.09997', ask: '1.10003' });
    expect(clientQuote({ bid: '1.10000', ask: '1.10100' }, capped, 'zero', NOON)).toEqual({ bid: '1.10040', ask: '1.10060' });
  });
  it('widens during news and rollover', () => {
    const g = spec('XAUUSD');
    const raw = { bid: '2400.00', ask: '2400.10' };
    expect(clientQuote(raw, g, 'zero', NOON)).toEqual({ bid: '2400.00', ask: '2400.10' });
    expect(clientQuote(raw, { ...g, newsUntil: NOON + 60_000 }, 'zero', NOON)).toEqual({ bid: '2399.80', ask: '2400.30' });
    expect(clientQuote(raw, g, 'zero', ROLL)).toEqual({ bid: '2399.80', ask: '2400.30' });
    expect(clientQuotes(raw, g, NOON).standard).toEqual({ bid: '2399.85', ask: '2400.25' });
  });
  it('charges commission per lot on each side, total matching the rounded round trip', () => {
    const c = (lots: string) => {
      const s = commissionSides('3.50', lots);
      return [s.open.toFixed(2), s.close.toFixed(2), s.total.toFixed(2)];
    };
    expect(c('0.01')).toEqual(['0.04', '0.03', '0.07']);
    expect(c('0.10')).toEqual(['0.35', '0.35', '0.70']);
    expect(c('1.00')).toEqual(['3.50', '3.50', '7.00']);
    expect(c('5.00')).toEqual(['17.50', '17.50', '35.00']);
  });
  it('reads spreads in pips for forex and in price for the rest', () => {
    expect(priceToPips('0.00012', spec('EURUSD'))).toBe('1.2');
    expect(spreadLabel('0.00010', spec('EURUSD'))).toBe('1.0 pips');
    expect(spreadLabel('0.3', spec('XAUUSD'))).toBe('$0.30');
    expect(pipValueUsd(spec('EURUSD'), '0.10', rates).toFixed(2)).toBe('1.00');
  });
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
