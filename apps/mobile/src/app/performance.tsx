import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { dec, type Dec, type Trade } from '@protrade/shared';
import { SymbolIcon } from '@/components/market';
import { Button, EmptyState, IconButton, Segmented, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/convex';
import { usd } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { usePro } from '@/lib/pro';
import { useNow } from '@/lib/useNow';
import { useApp, useSpec } from '@/lib/store';
import { colors, font, pnlColor, radius, space } from '@/theme';

type Range = '7d' | '30d' | 'all';
const RANGE_DAYS: Record<Range, number | null> = { '7d': 7, '30d': 30, all: null };

interface Bucket {
  key: string;
  net: Dec;
  count: number;
  wins: number;
}

/** Everything on this screen, from closed trades (net of commission). */
function analyse(trades: Trade[]) {
  const rows = [...trades].sort((a, b) => a.closedAt - b.closedAt).map((t) => ({ t, net: dec(t.profit).minus(t.commission) }));
  const zero = dec(0);
  const wins = rows.filter((r) => r.net.gt(0));
  const losses = rows.filter((r) => r.net.lt(0));
  const grossWin = wins.reduce((s, r) => s.plus(r.net), zero);
  const grossLoss = losses.reduce((s, r) => s.plus(r.net), zero);
  const curve: number[] = [];
  let run = zero;
  for (const r of rows) {
    run = run.plus(r.net);
    curve.push(run.toNumber());
  }
  const group = (key: (t: Trade) => string) => {
    const m = new Map<string, Bucket>();
    for (const r of rows) {
      const k = key(r.t);
      const b = m.get(k) ?? { key: k, net: zero, count: 0, wins: 0 };
      m.set(k, { key: k, net: b.net.plus(r.net), count: b.count + 1, wins: b.wins + (r.net.gt(0) ? 1 : 0) });
    }
    return [...m.values()].sort((a, b) => b.net.comparedTo(a.net));
  };
  const nets = rows.map((r) => r.net);
  return {
    count: rows.length,
    net: run,
    winRate: rows.length ? (wins.length / rows.length) * 100 : 0,
    profitFactor: grossLoss.isZero() ? null : grossWin.div(grossLoss.abs()),
    avgWin: wins.length ? grossWin.div(wins.length) : null,
    avgLoss: losses.length ? grossLoss.div(losses.length) : null,
    best: nets.length ? nets.reduce((a, b) => (b.gt(a) ? b : a)) : null,
    worst: nets.length ? nets.reduce((a, b) => (b.lt(a) ? b : a)) : null,
    curve,
    bySymbol: group((t) => t.symbol),
    bySide: group((t) => t.side),
  };
}

export default function Performance() {
  const insets = useSafeAreaInsets();
  const pro = usePro();

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 20, flex: 1 }}>
          Performance
        </Txt>
        <Tag label="Pro" tone="accent" />
      </View>
      {pro.loading ? null : pro.active ? <Analytics /> : <Locked />}
    </View>
  );
}

function Locked() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.xl }}>
      <EmptyState
        icon="lock-closed-outline"
        title="Part of XN Markets Pro"
        body="Win rate, profit factor, equity curve and results by market, built from every trade you close."
        action={<Button title="See plans" icon="sparkles" onPress={() => router.replace('/pro')} />}
      />
    </View>
  );
}

function Analytics() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const [range, setRange] = useState<Range>('30d');
  const now = useNow();
  // Day-rounded so the query args stay stable between renders.
  const days = RANGE_DAYS[range];
  const from = days === null ? undefined : Math.floor((now - days * 86_400_000) / 86_400_000) * 86_400_000;
  const trades = useQuery(api.accounts.trades, accountId ? { accountId, ...(from ? { from } : {}) } : 'skip');
  const s = useMemo(() => (trades ? analyse(trades) : null), [trades]);

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }}>
      <Segmented
        value={range}
        onChange={setRange}
        options={[
          { value: '7d', label: '7 days' },
          { value: '30d', label: '30 days' },
          { value: 'all', label: 'All time' },
        ]}
        style={{ marginTop: space.sm }}
      />

      {!s ? null : s.count === 0 ? (
        <EmptyState icon="stats-chart-outline" title="No closed trades yet" body="Close a few trades and your results show up here." />
      ) : (
        <>
          <View style={[styles.card, { marginTop: space.lg }]}>
            <Txt v="caption">Net P/L</Txt>
            <Txt style={[styles.net, { color: pnlColor(s.net.toString()) }]} numberOfLines={1} adjustsFontSizeToFit>
              {usd(s.net.toFixed(2), { sign: true })}
            </Txt>
            <Txt v="small" style={{ marginTop: 2 }}>
              {s.count} closed {s.count === 1 ? 'trade' : 'trades'} · {s.winRate.toFixed(0)}% won
            </Txt>
            <EquityCurve points={s.curve} />
          </View>

          <View style={styles.grid}>
            <Metric label="Win rate" value={`${s.winRate.toFixed(1)}%`} />
            <Metric label="Profit factor" value={s.profitFactor ? s.profitFactor.toFixed(2) : '∞'} hint={s.profitFactor ? undefined : 'no losing trades'} />
            <Metric label="Average win" value={s.avgWin ? usd(s.avgWin.toFixed(2)) : '—'} color={colors.up} />
            <Metric label="Average loss" value={s.avgLoss ? usd(s.avgLoss.toFixed(2)) : '—'} color={colors.down} />
            <Metric label="Best trade" value={s.best ? usd(s.best.toFixed(2), { sign: true }) : '—'} color={pnlColor(s.best?.toString())} />
            <Metric label="Worst trade" value={s.worst ? usd(s.worst.toFixed(2), { sign: true }) : '—'} color={pnlColor(s.worst?.toString())} />
          </View>

          <Txt v="heading" style={{ marginTop: space.xxl, marginBottom: space.sm }}>
            By market
          </Txt>
          <View style={styles.group}>
            {s.bySymbol.map((b, i) => (
              <SymbolBucket key={b.key} b={b} first={i === 0} />
            ))}
          </View>

          <Txt v="heading" style={{ marginTop: space.xxl, marginBottom: space.sm }}>
            By direction
          </Txt>
          <View style={styles.group}>
            {s.bySide.map((b, i) => (
              <View key={b.key} style={[styles.row, i > 0 && styles.rowBorder]}>
                <View style={[styles.sideIcon, { backgroundColor: b.key === 'buy' ? colors.upDim : colors.downDim }]}>
                  <Ionicons name={b.key === 'buy' ? 'arrow-up' : 'arrow-down'} size={15} color={b.key === 'buy' ? colors.up : colors.down} />
                </View>
                <BucketText title={b.key === 'buy' ? 'Long (buy)' : 'Short (sell)'} b={b} />
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function SymbolBucket({ b, first }: { b: Bucket; first: boolean }) {
  const spec = useSpec(b.key);
  return (
    <View style={[styles.row, !first && styles.rowBorder]}>
      {spec ? <SymbolIcon spec={spec} size={32} /> : null}
      <BucketText title={b.key} b={b} />
    </View>
  );
}

function BucketText({ title, b }: { title: string; b: Bucket }) {
  return (
    <>
      <View style={{ flex: 1, marginLeft: space.md }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{title}</Txt>
        <Txt v="small" style={{ marginTop: 2, fontSize: 11.5 }}>
          {b.count} {b.count === 1 ? 'trade' : 'trades'} · {Math.round((b.wins / b.count) * 100)}% won
        </Txt>
      </View>
      <Txt style={{ fontFamily: font.mono, fontSize: 14, color: pnlColor(b.net.toString()) }}>{usd(b.net.toFixed(2), { sign: true })}</Txt>
    </>
  );
}

function Metric({ label, value, color, hint }: { label: string; value: string; color?: string; hint?: string }) {
  return (
    <View style={styles.metric}>
      <Txt v="caption">{label}</Txt>
      <Txt numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.mono, fontSize: 17, color: color ?? colors.text, marginTop: 6 }}>
        {value}
      </Txt>
      {hint ? (
        <Txt v="small" style={{ fontSize: 10.5, marginTop: 2 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

const CURVE_H = 132;

/** Cumulative closed-trade P/L, starting from zero, with the zero line dashed. */
function EquityCurve({ points }: { points: number[] }) {
  const [w, setW] = useState(0);
  const all = [0, ...points];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (i: number) => (i / (all.length - 1)) * w;
  const y = (v: number) => 10 + (1 - (v - min) / span) * (CURVE_H - 20);
  const line = all.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const last = all[all.length - 1]!;
  const tint = last >= 0 ? colors.up : colors.down;
  return (
    <View style={{ height: CURVE_H, marginTop: space.lg }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={CURVE_H}>
          <Defs>
            <LinearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={tint} stopOpacity={0.28} />
              <Stop offset="1" stopColor={tint} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={`${line} L${w} ${CURVE_H} L0 ${CURVE_H} Z`} fill="url(#eq)" />
          <Line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke={colors.borderStrong} strokeWidth={1} strokeDasharray="4 4" />
          <Path d={line} stroke={tint} strokeWidth={2} fill="none" strokeLinejoin="round" />
          <Circle cx={x(all.length - 1)} cy={y(last)} r={4} fill={tint} />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  card: {
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  net: { fontFamily: font.monoBold, fontSize: 32, letterSpacing: -1.2, marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  metric: {
    width: '48.8%',
    flexGrow: 1,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 12 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  sideIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
