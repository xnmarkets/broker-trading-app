import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '@/lib/nav';
import {
  TIMEFRAMES,
  TF_LABEL,
  spreadLabel,
  spreadPrice,
  type LivePosition,
  type PendingOrder,
  type Side,
  type SymbolSpec,
  type Timeframe,
} from '@protrade/shared';
import { DEFAULT_INDICATORS, PriceChart, type IndicatorConfig } from '@/chart/PriceChart';
import { ConnectionBanner } from '@/components/chrome';
import { ChangePill, FeedBadge, FlashPrice, PriceText, SymbolIcon, useTickDirection } from '@/components/market';
import { OrderTicket } from '@/components/OrderTicket';
import { chartEditFor, PositionChartBar } from '@/components/PositionChartBar';
import { ManageOrderSheet, ManagePositionSheet } from '@/components/positions';
import { Sheet } from '@/components/Sheet';
import { NewsBanner, SymbolInfoSheet } from '@/components/SymbolInfo';
import { EmptyState, IconButton, Txt } from '@/components/ui';
import { clock, lotsLabel, timeAgo, usd } from '@/lib/format';
import { load, save } from '@/lib/storage';
import { useAccountType, useApp, useQuote, useSpec } from '@/lib/store';
import { colors, font, pnlColor, radius, space } from '@/theme';

const NO_POSITIONS: LivePosition[] = [];
const NO_ORDERS: PendingOrder[] = [];

const STATE_BANNER = {
  stale: { icon: 'pause-circle' as const, color: colors.warn, bg: colors.warnDim, title: 'Prices delayed, trading paused' },
  idle: { icon: 'radio-outline' as const, color: colors.accent, bg: colors.accentDim, title: 'Starting live stream…' },
  closed: { icon: 'moon-outline' as const, color: colors.textDim, bg: colors.surface2, title: 'Market closed' },
  connecting: { icon: 'sync-outline' as const, color: colors.accent, bg: colors.accentDim, title: 'Connecting to live prices…' },
};

function IndicatorRow({
  label,
  hint,
  on,
  period,
  onToggle,
  onPeriod,
  color,
}: {
  label: string;
  hint: string;
  on: boolean;
  period: number;
  onToggle: (v: boolean) => void;
  onPeriod: (p: number) => void;
  color: string;
}) {
  return (
    <View style={styles.indRow}>
      <View style={[styles.indSwatch, { backgroundColor: color }]} />
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text }}>{label}</Txt>
        <Txt v="small" style={{ fontSize: 11.5, marginTop: 1 }}>
          {hint}
        </Txt>
      </View>
      <View style={styles.periodBox}>
        <Pressable hitSlop={6} onPress={() => onPeriod(Math.max(2, period - 1))}>
          <Ionicons name="remove" size={16} color={colors.textDim} />
        </Pressable>
        <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.text, minWidth: 26, textAlign: 'center' }}>{period}</Txt>
        <Pressable hitSlop={6} onPress={() => onPeriod(Math.min(200, period + 1))}>
          <Ionicons name="add" size={16} color={colors.textDim} />
        </Pressable>
      </View>
      <Switch
        value={on}
        onValueChange={(v) => {
          void Haptics.selectionAsync();
          onToggle(v);
        }}
        trackColor={{ false: colors.surface3, true: colors.accentStrong }}
        thumbColor={on ? '#fff' : colors.textDim}
        style={{ marginLeft: space.sm }}
      />
    </View>
  );
}

function TradeButton({
  spec,
  side,
  price,
  disabled,
  onPress,
}: {
  spec: SymbolSpec;
  side: Side;
  price: string | undefined;
  disabled: boolean;
  onPress: () => void;
}) {
  const buy = side === 'buy';
  const dir = useTickDirection(price);
  return (
    <Pressable
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onPress();
      }}
      style={({ pressed }) => [
        styles.tradeBtn,
        { backgroundColor: buy ? colors.upStrong : colors.downStrong, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
        buy ? { alignItems: 'flex-end' } : { alignItems: 'flex-start' },
      ]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {!buy ? <Ionicons name="arrow-down" size={13} color="rgba(255,255,255,0.85)" /> : null}
        <Txt style={{ fontFamily: font.bold, fontSize: 12, letterSpacing: 1.2, color: buy ? 'rgba(4,20,14,0.8)' : 'rgba(255,255,255,0.85)' }}>
          {disabled ? 'PAUSED' : buy ? 'BUY' : 'SELL'}
        </Txt>
        {buy ? <Ionicons name="arrow-up" size={13} color="rgba(4,20,14,0.8)" /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
        <PriceText price={price} spec={spec} size={19} color={buy ? '#04140E' : '#fff'} />
        {dir !== 0 ? (
          <Ionicons name={dir > 0 ? 'caret-up' : 'caret-down'} size={10} color={buy ? 'rgba(4,20,14,0.6)' : 'rgba(255,255,255,0.7)'} />
        ) : null}
      </View>
    </Pressable>
  );
}

export default function SymbolScreen() {
  const { symbol } = useLocalSearchParams<{ symbol: string }>();
  const insets = useSafeAreaInsets();
  const spec = useSpec(symbol);
  const q = useQuote(symbol);
  const fav = useApp((s) => s.favorites.includes(symbol));
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const allPositions = useApp((s) => s.account?.positions ?? NO_POSITIONS);
  const allOrders = useApp((s) => s.account?.orders ?? NO_ORDERS);
  const positions = useMemo(() => allPositions.filter((p) => p.symbol === symbol), [allPositions, symbol]);
  const orders = useMemo(() => allOrders.filter((o) => o.symbol === symbol), [allOrders, symbol]);

  const [tf, setTf] = useState<Timeframe>('15m');
  const [indicators, setIndicators] = useState<IndicatorConfig>(DEFAULT_INDICATORS);
  const [ticket, setTicket] = useState<Side | null>(null);
  const [lastSide, setLastSide] = useState<Side>('buy');
  const [indSheet, setIndSheet] = useState(false);
  const [infoSheet, setInfoSheet] = useState(false);
  const accountType = useAccountType();
  const [managePos, setManagePos] = useState<string | null>(null);
  const [manageOrder, setManageOrder] = useState<string | null>(null);
  const [, setNow] = useState(Date.now());
  // The position picked on the chart or in the strip, and which of its stop lines is being dragged.
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<'sl' | 'tp' | null>(null);
  const [editPrice, setEditPrice] = useState<string | null>(null);
  const selectedPos = positions.find((p) => p.id === selected) ?? null;

  // The position closed (or the symbol changed): drop the selection.
  useEffect(() => {
    if (selected && !selectedPos) {
      setSelected(null);
      setEditing(null);
    }
  }, [selected, selectedPos]);

  const startEdit = (kind: 'sl' | 'tp' | null) => {
    setEditing(kind);
    setEditPrice(kind && selectedPos ? (kind === 'sl' ? selectedPos.sl : selectedPos.tp) : null);
  };
  const pickPosition = (id: string, line: 'open' | 'sl' | 'tp' = 'open') => {
    void Haptics.selectionAsync();
    const p = positions.find((x) => x.id === id);
    setSelected(id);
    // Tapping an SL or TP line goes straight to dragging it.
    const kind = line === 'open' ? null : line;
    setEditing(kind);
    setEditPrice(kind && p ? (kind === 'sl' ? p.sl : p.tp) : null);
  };

  useEffect(() => {
    void load<Timeframe>('timeframe', '15m').then(setTf);
    void load<IndicatorConfig>('indicators', DEFAULT_INDICATORS).then((c) => setIndicators({ ...DEFAULT_INDICATORS, ...c }));
  }, []);

  // Ask the backend to stream this symbol while it's on screen (matters on capped data plans).
  useEffect(() => {
    useApp.getState().setFocus([symbol]);
    return () => useApp.getState().setFocus([]);
  }, [symbol]);

  // Keep "last tick" age fresh while delayed.
  useEffect(() => {
    if (q?.state === 'live') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [q?.state]);

  const pickTf = (t: Timeframe) => {
    void Haptics.selectionAsync();
    setTf(t);
    void save('timeframe', t);
  };
  const updateInd = (patch: Partial<IndicatorConfig>) => {
    const next = { ...indicators, ...patch };
    setIndicators(next);
    void save('indicators', next);
  };

  if (!spec) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <View style={styles.header}>
          <IconButton name="chevron-back" onPress={goBack} />
        </View>
        <EmptyState icon="help-circle-outline" title="Unknown symbol" body={`${symbol} isn’t available.`} />
      </View>
    );
  }

  const tradable = q?.state === 'live';
  const banner = q && q.state !== 'live' ? STATE_BANNER[q.state] : null;
  const activeInd = [indicators.sma.on, indicators.ema.on, indicators.bb.on, indicators.rsi.on].filter(Boolean).length;
  const floating = positions.reduce((a, p) => a + Number(p.pnl), 0);

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <SymbolIcon spec={spec} size={34} />
        <View style={{ flex: 1 }}>
          <Txt style={{ fontFamily: font.bold, fontSize: 17, color: colors.text, letterSpacing: -0.2 }}>{spec.symbol}</Txt>
          <Txt v="small" numberOfLines={1} style={{ fontSize: 11.5 }}>
            {spec.name}
          </Txt>
        </View>
        <IconButton name="information-circle-outline" onPress={() => setInfoSheet(true)} />
        <IconButton
          name={fav ? 'star' : 'star-outline'}
          color={fav ? colors.warn : colors.textDim}
          onPress={() => {
            void Haptics.selectionAsync();
            toggleFavorite(spec.symbol);
          }}
        />
      </View>
      <ConnectionBanner />

      <View style={styles.priceBlock}>
        <View style={{ flex: 1 }}>
          <FlashPrice price={q?.bid} spec={spec} size={30} align="left" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 }}>
            <ChangePill value={q?.changePct} style={{ height: 22, minWidth: 0 }} />
            <Txt v="monoSmall" style={{ fontSize: 11 }}>
              H {q?.dayHigh ?? '—'} L {q?.dayLow ?? '—'}
            </Txt>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <FeedBadge state={q?.state} />
          <Txt v="monoSmall" style={{ fontSize: 10.5 }}>
            {q ? (q.state === 'live' ? clock(q.ts) : `last ${timeAgo(q.ts)}`) : '—'}
          </Txt>
        </View>
      </View>

      <NewsBanner spec={spec} />

      {banner ? (
        <View style={[styles.banner, { backgroundColor: banner.bg }]}>
          <Ionicons name={banner.icon} size={16} color={banner.color} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: banner.color }}>{banner.title}</Txt>
            {q?.state === 'stale' ? (
              <Txt v="small" style={{ fontSize: 11.5, marginTop: 1 }}>
                Last valid price {q.bid} at {clock(q.ts)}. Orders resume automatically when quotes return.
              </Txt>
            ) : q?.state === 'idle' ? (
              <Txt v="small" style={{ fontSize: 11.5, marginTop: 1 }}>
                The data plan limits live symbols. Positions in other symbols keep their slots.
              </Txt>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.tfRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 2, paddingRight: space.sm }}>
          {TIMEFRAMES.map((t) => (
            <Pressable key={t} onPress={() => pickTf(t)} style={[styles.tf, tf === t && styles.tfActive]}>
              <Txt style={{ fontFamily: font.semibold, fontSize: 12, color: tf === t ? colors.text : colors.textMute }}>{TF_LABEL[t]}</Txt>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable onPress={() => setIndSheet(true)} style={[styles.indBtn, activeInd > 0 && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
          <Ionicons name="analytics-outline" size={16} color={activeInd ? colors.accent : colors.textDim} />
          {activeInd ? <Txt style={{ fontFamily: font.bold, fontSize: 12, color: colors.text }}>{activeInd}</Txt> : null}
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        <PriceChart
          spec={spec}
          tf={tf}
          indicators={indicators}
          lines={{ bid: q?.bid, ask: q?.ask, positions, orders }}
          edit={selectedPos && editing ? chartEditFor(spec, selectedPos, editing, editPrice) : null}
          onTapPosition={pickPosition}
          onEditPrice={setEditPrice}
        />
      </View>

      {selectedPos ? (
        <PositionChartBar
          spec={spec}
          pos={selectedPos}
          editing={editing}
          editPrice={editPrice}
          onEdit={startEdit}
          onModify={() => setManagePos(selectedPos.id)}
          onDismiss={() => {
            setSelected(null);
            setEditing(null);
          }}
        />
      ) : positions.length || orders.length ? (
        <View style={styles.strip}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}>
            {positions.length > 1 ? (
              <View style={[styles.stripChip, { backgroundColor: colors.surface3 }]}>
                <Txt v="caption" style={{ fontSize: 9.5 }}>
                  Net
                </Txt>
                <Txt style={{ fontFamily: font.monoBold, fontSize: 13, color: pnlColor(floating) }}>{usd(floating.toFixed(2), { sign: true })}</Txt>
              </View>
            ) : null}
            {positions.map((p) => (
              <Pressable key={p.id} onPress={() => pickPosition(p.id)} style={styles.stripChip}>
                <Txt style={{ fontFamily: font.bold, fontSize: 10.5, color: p.side === 'buy' ? colors.up : colors.down }}>
                  {p.side.toUpperCase()} {lotsLabel(p.lots)}
                </Txt>
                <Txt style={{ fontFamily: font.monoBold, fontSize: 13, color: pnlColor(p.pnl) }}>{usd(p.pnl, { sign: true })}</Txt>
              </Pressable>
            ))}
            {orders.map((o) => (
              <Pressable key={o.id} onPress={() => setManageOrder(o.id)} style={[styles.stripChip, { borderStyle: 'dashed' }]}>
                <Txt style={{ fontFamily: font.bold, fontSize: 10.5, color: colors.accent }}>
                  {o.type.replace('_', ' ').toUpperCase()} {lotsLabel(o.lots)}
                </Txt>
                <Txt style={{ fontFamily: font.mono, fontSize: 12.5, color: colors.textDim }}>@ {o.price}</Txt>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={[styles.tradeBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TradeButton
          spec={spec}
          side="sell"
          price={q?.bid}
          disabled={!tradable}
          onPress={() => {
            setLastSide('sell');
            setTicket('sell');
          }}
        />
        <View style={styles.spreadWrap} pointerEvents="none">
          <View style={styles.spread}>
            <Txt style={{ fontFamily: font.mono, fontSize: 11, color: colors.textDim }}>{q ? spreadLabel(spreadPrice(q, spec), spec) : '—'}</Txt>
          </View>
        </View>
        <TradeButton
          spec={spec}
          side="buy"
          price={q?.ask}
          disabled={!tradable}
          onPress={() => {
            setLastSide('buy');
            setTicket('buy');
          }}
        />
      </View>

      <OrderTicket spec={spec} visible={ticket !== null} initialSide={ticket ?? lastSide} onClose={() => setTicket(null)} />
      <ManagePositionSheet positionId={managePos} onClose={() => setManagePos(null)} />
      <ManageOrderSheet orderId={manageOrder} onClose={() => setManageOrder(null)} />
      <SymbolInfoSheet spec={spec} quote={q} accountType={accountType} visible={infoSheet} onClose={() => setInfoSheet(false)} />

      <Sheet visible={indSheet} onClose={() => setIndSheet(false)} title="Indicators" subtitle="Calculated on the chart from candle closes">
        <IndicatorRow
          label="SMA"
          hint="Simple moving average"
          color={colors.info}
          on={indicators.sma.on}
          period={indicators.sma.period}
          onToggle={(on) => updateInd({ sma: { ...indicators.sma, on } })}
          onPeriod={(period) => updateInd({ sma: { ...indicators.sma, period } })}
        />
        <IndicatorRow
          label="EMA"
          hint="Exponential moving average"
          color={colors.warn}
          on={indicators.ema.on}
          period={indicators.ema.period}
          onToggle={(on) => updateInd({ ema: { ...indicators.ema, on } })}
          onPeriod={(period) => updateInd({ ema: { ...indicators.ema, period } })}
        />
        <IndicatorRow
          label="Bollinger Bands"
          hint={`SMA ± ${indicators.bb.mult}σ`}
          color={colors.accent}
          on={indicators.bb.on}
          period={indicators.bb.period}
          onToggle={(on) => updateInd({ bb: { ...indicators.bb, on } })}
          onPeriod={(period) => updateInd({ bb: { ...indicators.bb, period } })}
        />
        <IndicatorRow
          label="RSI"
          hint="Relative strength, separate pane"
          color="#C084FC"
          on={indicators.rsi.on}
          period={indicators.rsi.period}
          onToggle={(on) => updateInd({ rsi: { ...indicators.rsi, on } })}
          onPeriod={(period) => updateInd({ rsi: { ...indicators.rsi, period } })}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  priceBlock: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  tfRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.lg,
    paddingRight: space.md,
    paddingBottom: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  tf: { height: 30, paddingHorizontal: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tfActive: { backgroundColor: colors.surface3 },
  indBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    marginLeft: space.sm,
  },
  indRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  indSwatch: { width: 4, height: 30, borderRadius: 2, marginRight: space.md },
  periodBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: colors.surface2,
  },
  strip: {
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  stripChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  tradeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tradeBtn: { flex: 1, height: 64, borderRadius: radius.md, paddingHorizontal: space.lg, justifyContent: 'center' },
  spreadWrap: { position: 'absolute', left: 0, right: 0, top: space.md + 20, alignItems: 'center', zIndex: 2 },
  spread: {
    minWidth: 40,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
