import { useQuery } from 'convex/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dec, type LivePosition, type PendingOrder, type Trade } from '@protrade/shared';
import { ConnectionBanner } from '@/components/chrome';
import { ManageOrderSheet, ManagePositionSheet, OrderCard, PositionCard, TradeDetailSheet, TradeRow, tradeNet } from '@/components/positions';
import { Button, Chip, EmptyState, Segmented, Txt } from '@/components/ui';
import { api } from '@/lib/convex';
import { dayLabel, usd } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, font, pnlColor, radius, space } from '@/theme';

type Tab = 'open' | 'pending' | 'history';
type Range = 'today' | '7d' | '30d' | 'all';

const NO_POSITIONS: LivePosition[] = [];
const NO_ORDERS: PendingOrder[] = [];

const rangeStart = (r: Range): number | undefined => {
  const now = new Date();
  if (r === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (r === '7d') return Date.now() - 7 * 86_400_000;
  if (r === '30d') return Date.now() - 30 * 86_400_000;
  return undefined;
};

function Summary() {
  const a = useApp((s) => s.account);
  if (!a) return null;
  return (
    <View style={styles.summary}>
      <View style={{ flex: 1.3 }}>
        <Txt v="caption">Floating P/L</Txt>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 22, letterSpacing: -0.8, color: pnlColor(a.floatingPnl), marginTop: 4 }}>
          {usd(a.floatingPnl, { sign: true })}
        </Txt>
      </View>
      <View style={styles.vr} />
      <View style={{ flex: 1 }}>
        <Txt v="caption">Free margin</Txt>
        <Txt numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.mono, fontSize: 14, color: colors.text, marginTop: 6 }}>
          {usd(a.freeMargin)}
        </Txt>
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Txt v="caption">Level</Txt>
        <Txt style={{ fontFamily: font.mono, fontSize: 14, color: colors.text, marginTop: 6 }}>
          {a.marginLevel ? `${Number(a.marginLevel).toFixed(0)}%` : '—'}
        </Txt>
      </View>
    </View>
  );
}

function History() {
  const accountId = useApp((s) => s.accountId);
  const [range, setRange] = useState<Range>('7d');
  const [symbol, setSymbol] = useState<string | null>(null);
  const [detail, setDetail] = useState<Trade | null>(null);
  const from = useMemo(() => rangeStart(range), [range]);
  const data = useQuery(api.accounts.trades, accountId ? { accountId, ...(from ? { from } : {}) } : 'skip');
  const trades = useMemo(() => (data ?? []).filter((t) => !symbol || t.symbol === symbol), [data, symbol]);
  const symbols = useMemo(() => [...new Set((data ?? []).map((t) => t.symbol))], [data]);

  const stats = useMemo(() => {
    let net = dec(0);
    let wins = 0;
    for (const t of trades) {
      const n = tradeNet(t);
      net = net.plus(n);
      if (n.gt(0)) wins += 1;
    }
    return { net: net.toFixed(2), wins, rate: trades.length ? Math.round((wins / trades.length) * 100) : null };
  }, [trades]);

  const sections = useMemo(() => {
    const map = new Map<string, Trade[]>();
    for (const t of trades) {
      const k = dayLabel(t.closedAt);
      map.set(k, [...(map.get(k) ?? []), t]);
    }
    return [...map.entries()].map(([title, data]) => ({ title, data }));
  }, [trades]);

  return (
    <>
      <SectionList
        sections={sections}
        keyExtractor={(t) => t.id}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}>
              {(
                [
                  ['today', 'Today'],
                  ['7d', '7 days'],
                  ['30d', '30 days'],
                  ['all', 'All time'],
                ] as const
              ).map(([v, l]) => (
                <Chip key={v} label={l} active={range === v} onPress={() => setRange(v)} />
              ))}
            </ScrollView>
            {symbols.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, marginTop: space.sm }}>
                <Chip label="All symbols" active={!symbol} onPress={() => setSymbol(null)} />
                {symbols.map((s) => (
                  <Chip key={s} label={s} active={symbol === s} onPress={() => setSymbol(s)} />
                ))}
              </ScrollView>
            ) : null}
            <View style={[styles.summary, { marginTop: space.md, marginHorizontal: space.lg }]}>
              <View style={{ flex: 1.3 }}>
                <Txt v="caption">Net P/L</Txt>
                <Txt style={{ fontFamily: font.monoBold, fontSize: 20, letterSpacing: -0.6, color: pnlColor(stats.net), marginTop: 4 }}>
                  {usd(stats.net, { sign: true })}
                </Txt>
              </View>
              <View style={styles.vr} />
              <View style={{ flex: 1 }}>
                <Txt v="caption">Trades</Txt>
                <Txt style={{ fontFamily: font.mono, fontSize: 14, color: colors.text, marginTop: 6 }}>{trades.length}</Txt>
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt v="caption">Win rate</Txt>
                <Txt style={{ fontFamily: font.mono, fontSize: 14, color: colors.text, marginTop: 6 }}>
                  {stats.rate === null ? '—' : `${stats.rate}%`}
                </Txt>
              </View>
            </View>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Txt v="caption" style={{ paddingHorizontal: space.lg, marginTop: space.lg, marginBottom: 4 }}>
            {section.title}
          </Txt>
        )}
        renderItem={({ item }) => <TradeRow t={item} onPress={() => setDetail(item)} />}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingBottom: space.xxxl }}
        ListEmptyComponent={
          data === undefined ? null : (
            <EmptyState icon="receipt-outline" title="No closed trades" body="Trades you close show up here with their realized P/L." />
          )
        }
      />
      <TradeDetailSheet trade={detail} onClose={() => setDetail(null)} />
    </>
  );
}

export default function Positions() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(params.tab ?? 'open');
  const positions = useApp((s) => s.account?.positions ?? NO_POSITIONS);
  const orders = useApp((s) => s.account?.orders ?? NO_ORDERS);
  const [managePos, setManagePos] = useState<string | null>(null);
  const [manageOrder, setManageOrder] = useState<string | null>(null);

  useEffect(() => {
    if (params.tab) setTab(params.tab);
  }, [params.tab]);

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Txt v="title">Positions</Txt>
      </View>
      <ConnectionBanner />
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'open', label: 'Open', count: positions.length },
            { value: 'pending', label: 'Pending', count: orders.length },
            { value: 'history', label: 'History' },
          ]}
        />
      </View>

      {tab === 'history' ? (
        <History />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxxl }}>
          {tab === 'open' ? (
            positions.length ? (
              <>
                <Summary />
                <View style={{ height: space.md }} />
                {positions.map((p) => (
                  <PositionCard key={p.id} p={p} onPress={() => setManagePos(p.id)} />
                ))}
              </>
            ) : (
              <EmptyState
                icon="layers-outline"
                title="No open positions"
                body="Pick a market and place a buy or sell. Your live P/L shows up here."
                action={<Button title="Browse markets" icon="stats-chart" onPress={() => router.push('/markets')} />}
              />
            )
          ) : orders.length ? (
            orders.map((o) => <OrderCard key={o.id} o={o} onPress={() => setManageOrder(o.id)} />)
          ) : (
            <EmptyState
              icon="hourglass-outline"
              title="No pending orders"
              body="Limit and stop orders wait here until the market reaches your price."
            />
          )}
        </ScrollView>
      )}

      <ManagePositionSheet positionId={managePos} onClose={() => setManagePos(null)} />
      <ManageOrderSheet orderId={manageOrder} onClose={() => setManageOrder(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: space.lg,
    marginHorizontal: 0,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: space.md,
  },
  vr: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 62 },
});
