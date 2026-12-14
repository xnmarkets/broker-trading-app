import { useQuery } from 'convex/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { bucketStart, dec, type Candle, type LivePosition, type PendingOrder, type SymbolSpec, type Timeframe } from '@protrade/shared';
import { Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { useApp, useQuote } from '@/lib/store';
import { colors, font } from '@/theme';
import { CHART_HTML } from './chartHtml';

export interface IndicatorConfig {
  sma: { on: boolean; period: number };
  ema: { on: boolean; period: number };
  bb: { on: boolean; period: number; mult: number };
  rsi: { on: boolean; period: number };
}

export const DEFAULT_INDICATORS: IndicatorConfig = {
  sma: { on: false, period: 20 },
  ema: { on: false, period: 50 },
  bb: { on: false, period: 20, mult: 2 },
  rsi: { on: false, period: 14 },
};

/**
 * One position's SL or TP line in drag mode. P/L at a price is `k * (price - open) - costs` (USD), so
 * the chart can label the line while it moves; `price` null starts it a short way from the market.
 */
export interface ChartEdit {
  id: string;
  kind: 'sl' | 'tp';
  side: 'buy' | 'sell';
  price: string | null;
  open: string;
  k: number;
  costs: number;
  point: number;
}

export interface ChartLines {
  bid?: string;
  ask?: string;
  positions: LivePosition[];
  orders: PendingOrder[];
}

type ToChart =
  | { type: 'init'; symbol: string; tf: string; digits: number }
  | { type: 'sync'; candles: Candle[]; fit: boolean }
  | { type: 'update'; candle: Candle }
  | { type: 'shift'; value: string }
  | { type: 'lines'; lines: unknown }
  | { type: 'indicators'; config: IndicatorConfig }
  | { type: 'moreDone'; exhausted: boolean }
  | { type: 'edit'; edit: ChartEdit | null };

type FromChart =
  | { type: 'ready' }
  | { type: 'needMore'; before: number }
  | { type: 'error'; message: string }
  | { type: 'tapPosition'; id: string; line: 'open' | 'sl' | 'tp' }
  | { type: 'editPrice'; price: string };

const PAGE = 400;
const MAX_BARS = 1500;

const ORDER_LABEL: Record<PendingOrder['type'], string> = {
  buy_limit: 'BUY LMT',
  sell_limit: 'SELL LMT',
  buy_stop: 'BUY STP',
  sell_stop: 'SELL STP',
};

/** The live forming bar for `tf`: the stored bar for this bucket merged with the current minute. */
function liveBar(tf: Timeframe, offset: number, m1: Candle, last: Candle | undefined): Candle | null {
  const time = bucketStart(m1.time, tf, offset);
  if (last && last.time === time) {
    return {
      time,
      open: last.open,
      high: Number(m1.high) > Number(last.high) ? m1.high : last.high,
      low: Number(m1.low) < Number(last.low) ? m1.low : last.low,
      close: m1.close,
    };
  }
  if (!last || time > last.time) return { ...m1, time };
  return null;
}

export function PriceChart({
  spec,
  tf,
  indicators,
  lines,
  edit = null,
  onTapPosition,
  onEditPrice,
}: {
  spec: SymbolSpec;
  tf: Timeframe;
  indicators: IndicatorConfig;
  lines: ChartLines;
  /** A stop line to drag, or null. Sent again only when the position or the line changes. */
  edit?: ChartEdit | null;
  onTapPosition?: (id: string, line: 'open' | 'sl' | 'tp') => void;
  onEditPrice?: (price: string) => void;
}) {
  const web = useRef<WebView>(null);
  // Bumped on every page load (first load, renderer restart) so the chart is re-initialized.
  const [ready, setReady] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const data = useQuery(api.market.candles, { symbol: spec.symbol, tf, limit });
  const m1 = useApp((s) => s.m1[spec.symbol]);
  const quote = useQuote(spec.symbol);
  const live = quote?.state === 'live';
  // Account bid minus market bid: candles are stored on the market bid, the Bid/Ask lines are the account's.
  const shift = quote?.rawBid ? dec(quote.bid).minus(quote.rawBid).toFixed(spec.digits) : '0';
  const syncedFor = useRef('');

  const post = useCallback((msg: ToChart) => {
    web.current?.injectJavaScript(`window.__recv && window.__recv(${JSON.stringify(msg)}); true;`);
  }, []);

  // New symbol / timeframe: reset the page size and make sure history is current (again once live).
  useEffect(() => {
    setLimit(PAGE);
  }, [spec.symbol, tf]);

  // The first draw for a symbol/timeframe waits until history is current. Stored bars can be stale;
  // drawn early, the live bar lands right after an old one and the chart shows a jump until the
  // backfill arrives a moment later. `fetching` means the query reports `pending` until it lands.
  const viewKey = `${spec.symbol}|${tf}`;
  const [checked, setChecked] = useState<{ key: string; fetching: boolean } | null>(null);
  const [timedOut, setTimedOut] = useState('');
  useEffect(() => {
    let alive = true;
    void convex
      .mutation(api.market.ensureHistory, { symbol: spec.symbol, tf })
      .then((res) => res === 'fetching')
      .catch(() => false)
      .then((fetching) => {
        if (alive) setChecked((c) => (c?.key === viewKey && !c.fetching ? c : { key: viewKey, fetching }));
      });
    return () => {
      alive = false;
    };
  }, [spec.symbol, tf, live, viewKey]);
  // Never hold the chart back for long: a slow or failed fetch shows the stored bars after 6s.
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(viewKey), 6000);
    return () => clearTimeout(t);
  }, [viewKey]);
  const current =
    timedOut === viewKey || (checked?.key === viewKey && (!checked.fetching || (!!data && !data.pending)));

  useEffect(() => {
    if (!ready) return;
    syncedFor.current = '';
    post({ type: 'init', symbol: spec.symbol, tf: tf.toUpperCase(), digits: spec.digits });
  }, [ready, spec.symbol, spec.digits, tf, post]);

  // Sent again after every init: the page keeps it across data loads, but a new symbol may differ.
  useEffect(() => {
    if (ready) post({ type: 'shift', value: shift });
  }, [ready, shift, spec.symbol, tf, post]);

  // History from the reactive query: the first load fits the view, later changes keep the user's position.
  useEffect(() => {
    if (!ready || !data || data.candles.length === 0) return;
    const key = `${spec.symbol}|${tf}|${ready}`;
    if (syncedFor.current !== key && !current) return;
    post({ type: 'sync', candles: data.candles, fit: syncedFor.current !== key });
    syncedFor.current = key;
  }, [ready, data, spec.symbol, tf, post, current]);

  // Live bar from the board's forming 1-minute candle.
  useEffect(() => {
    if (!ready || !data || !m1 || syncedFor.current === '') return;
    const bar = liveBar(tf, data.offset, m1, data.candles.at(-1));
    if (bar) post({ type: 'update', candle: bar });
  }, [ready, data, m1, tf, post]);

  useEffect(() => {
    if (ready) post({ type: 'indicators', config: indicators });
  }, [ready, indicators, post]);

  const linesKey = JSON.stringify([
    lines.bid,
    lines.ask,
    lines.positions.map((p) => [p.id, p.sl, p.tp]),
    lines.orders.map((o) => [o.id, o.price]),
    data?.candles.length ?? 0,
  ]);
  useEffect(() => {
    if (!ready) return;
    post({
      type: 'lines',
      lines: {
        bid: lines.bid,
        ask: lines.ask,
        positions: lines.positions.map((p) => ({ id: p.id, side: p.side, lots: p.lots, openPrice: p.openPrice, sl: p.sl, tp: p.tp, openedAt: p.openedAt })),
        orders: lines.orders.map((o) => ({ price: o.price, label: `${ORDER_LABEL[o.type]} ${o.lots}` })),
      },
    });
    // linesKey captures every field the chart draws
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, linesKey, post]);

  // Drag mode: re-sent after the chart is (re)initialised, otherwise only when it starts or stops.
  const editKey = edit ? `${edit.id}|${edit.kind}` : '';
  const editRef = useRef(edit);
  editRef.current = edit;
  useEffect(() => {
    if (!ready) return;
    post({ type: 'edit', edit: editRef.current });
  }, [ready, editKey, spec.symbol, tf, post]);
  const handlers = useRef({ onTapPosition, onEditPrice });
  handlers.current = { onTapPosition, onEditPrice };

  const loadOlder = useCallback(
    async (before: number) => {
      if (limit >= MAX_BARS) {
        post({ type: 'moreDone', exhausted: true });
        return;
      }
      setLimit((l) => Math.min(l + PAGE, MAX_BARS));
      const res = await convex
        .mutation(api.market.ensureHistory, { symbol: spec.symbol, tf, olderThan: before })
        .catch(() => 'cooldown' as const);
      if (res === 'exhausted') post({ type: 'moreDone', exhausted: true });
    },
    [limit, post, spec.symbol, tf],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let msg: FromChart;
      try {
        msg = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === 'ready') setReady((n) => n + 1);
      else if (msg.type === 'needMore') void loadOlder(msg.before);
      else if (msg.type === 'tapPosition') handlers.current.onTapPosition?.(msg.id, msg.line);
      else if (msg.type === 'editPrice') handlers.current.onEditPrice?.(msg.price);
      else if (msg.type === 'error') console.warn('[chart]', msg.message);
    },
    [loadOlder],
  );

  const empty = !!data && data.candles.length === 0;
  const status = !data
    ? 'loading'
    : empty
      ? data.pending
        ? 'syncing'
        : 'empty'
      : !current
        ? data.pending
          ? 'syncing'
          : 'loading'
        : 'ready';

  return (
    <View style={styles.wrap}>
      <WebView
        ref={web}
        source={{ html: CHART_HTML }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        scrollEnabled={false}
        overScrollMode="never"
        setBuiltInZoomControls={false}
        androidLayerType="hardware"
        style={styles.web}
        containerStyle={{ backgroundColor: colors.bg }}
        onRenderProcessGone={() => web.current?.reload()}
        onContentProcessDidTerminate={() => web.current?.reload()}
      />
      {status !== 'ready' ? (
        <View style={styles.overlay} pointerEvents="none">
          {status === 'empty' ? (
            <Txt v="small">No candles yet for this timeframe.</Txt>
          ) : (
            <>
              <ActivityIndicator color={colors.accent} />
              <Txt style={{ fontFamily: font.medium, fontSize: 12, color: colors.textDim, marginTop: 10 }}>
                {status === 'syncing' ? 'Fetching real candles from the market feed…' : 'Loading chart…'}
              </Txt>
              {status === 'syncing' ? (
                <Txt v="small" style={{ marginTop: 4, fontSize: 11 }}>
                  Rate-limited plan: this can take a few seconds.
                </Txt>
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  web: { flex: 1, backgroundColor: colors.bg },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(6,8,11,0.6)',
  },
});
