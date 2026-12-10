import { Ionicons } from '@expo/vector-icons';
import { useConvexAuth, useQuery } from 'convex/react';
import { useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FundingItem, FundingStatus, LedgerEntry } from '@protrade/shared';
import { LedgerRow } from '@/components/wallet';
import { Chip, EmptyState, IconButton, Segmented, Tag, Txt } from '@/components/ui';
import { useBoot } from '@/lib/bootstrap';
import { api } from '@/lib/convex';
import { dateTime, usd } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { useApp } from '@/lib/store';
import { useWallets, walletLabel } from '@/lib/wallets';
import { colors, font, radius, space } from '@/theme';

// Wallet → History. Two views: the money in and out of the account (what the user means by "wallet
// history": deposits and withdrawals, with their status and what they add up to), and the full
// ledger of one wallet, which also carries trade results. This used to sit on the wallet page
// itself, which buried the balance and the actions under a long list.

type View_ = 'funding' | 'ledger';
type FundFilter = 'all' | 'deposit' | 'withdrawal';
type Filter = 'all' | 'funding' | 'trading';

/** Which entry types each ledger filter keeps. Funding is money in and out, trading is the market. */
const KEEPS: Record<Filter, (t: LedgerEntry['type']) => boolean> = {
  all: () => true,
  funding: (t) => t === 'DEPOSIT' || t === 'WITHDRAWAL' || t === 'TRANSFER_IN' || t === 'TRANSFER_OUT',
  trading: (t) => t === 'TRADE_PNL' || t === 'COMMISSION',
};

const STATUS: Record<FundingStatus, { label: string; tone: 'up' | 'warn' | 'down' }> = {
  successful: { label: 'Successful', tone: 'up' },
  pending: { label: 'Pending', tone: 'warn' },
  failed: { label: 'Failed', tone: 'down' },
};

/** What the account has taken in and paid out, side by side above the list. */
function Totals({ deposits, withdrawals }: { deposits: string; withdrawals: string }) {
  return (
    <View style={styles.totals}>
      <Total icon="arrow-down" label="Total deposits" value={deposits} tint={colors.up} />
      <View style={styles.totalLine} />
      <Total icon="arrow-up" label="Total withdrawals" value={withdrawals} tint={colors.down} />
    </View>
  );
}

function Total({ icon, label, value, tint }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; tint: string }) {
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={[styles.totalIcon, { backgroundColor: `${tint}1F` }]}>
          <Ionicons name={icon} size={12} color={tint} />
        </View>
        <Txt v="caption">{label}</Txt>
      </View>
      <Txt numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.monoBold, fontSize: 19, color: colors.text, marginTop: 6 }}>
        {usd(value)}
      </Txt>
    </View>
  );
}

/** One deposit or withdrawal: how much, which wallet, when, and whether it went through. */
function FundingRow({ e }: { e: FundingItem }) {
  const inbound = e.kind === 'deposit';
  const tint = e.status === 'failed' ? colors.textMute : inbound ? colors.up : colors.down;
  // A failed withdrawal is one an admin rejected; the money went back to the wallet.
  const rejected = !inbound && e.status === 'failed';
  const status = rejected ? { label: 'Rejected', tone: 'down' as const } : STATUS[e.status];
  return (
    <View style={styles.row}>
      <View style={[styles.icon, { backgroundColor: `${tint}1F` }]}>
        <Ionicons name={inbound ? 'arrow-down' : 'arrow-up'} size={16} color={tint} />
      </View>
      <View style={{ flex: 1, marginHorizontal: space.md }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{inbound ? (e.note === 'Starting balance' ? 'Starting balance' : e.note === 'Funds added' ? 'Funds added' : 'Deposit') : 'Withdrawal'}</Txt>
        <Txt v="small" numberOfLines={1} style={{ marginTop: 2, fontSize: 11.5 }}>
          #{e.walletNumber} · {dateTime(e.createdAt)}
          {e.method ? ` · ${e.method}` : ''}
        </Txt>
        {rejected && e.note ? (
          <Txt v="small" numberOfLines={2} style={{ marginTop: 2, fontSize: 11.5, color: colors.down }}>
            {e.note}
          </Txt>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Txt
          style={{
            fontFamily: font.monoBold,
            fontSize: 14,
            color: e.status === 'successful' ? tint : colors.textDim,
            textDecorationLine: e.status === 'failed' ? 'line-through' : 'none',
          }}>
          {inbound ? '+' : '−'}
          {usd(e.amount)}
        </Txt>
        <Tag label={status.label} tone={status.tone} />
      </View>
    </View>
  );
}

export default function History() {
  const insets = useSafeAreaInsets();
  const { isAuthenticated } = useConvexAuth();
  const phase = useBoot((s) => s.phase);
  const activeId = useApp((s) => s.accountId);
  const wallets = useWallets();
  // Opened from a wallet ("History" on an archived wallet): start on that wallet's activity.
  const params = useLocalSearchParams<{ wallet?: string }>();
  const [view, setView] = useState<View_>(params.wallet ? 'ledger' : 'funding');
  const [fundFilter, setFundFilter] = useState<FundFilter>('all');
  const [walletId, setWalletId] = useState<string | null>(params.wallet ?? null);
  const [filter, setFilter] = useState<Filter>('all');

  // Deposits and withdrawals are account-wide: they belong to the person, not to one wallet.
  const funding = useQuery(api.accounts.funding, isAuthenticated && phase === 'ready' ? {} : 'skip');
  const fundRows = useMemo(
    () => (funding?.items ?? []).filter((e) => fundFilter === 'all' || e.kind === fundFilter),
    [funding, fundFilter],
  );

  // The ledger view is per wallet, defaulting to the one being traded; the chips switch between them.
  const shownId = walletId ?? activeId;
  const shown = wallets.find((w) => w.id === shownId) ?? null;
  const ledger = useQuery(api.accounts.ledger, shownId ? { accountId: shownId } : 'skip');
  const rows = useMemo(() => (ledger ?? []).filter((e) => KEEPS[filter](e.type)), [ledger, filter]);

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ flex: 1 }}>
          History
        </Txt>
      </View>

      <View style={{ paddingHorizontal: space.lg }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'funding', label: 'Transactions' },
            { value: 'ledger', label: 'Wallet activity' },
          ]}
        />
      </View>

      {view === 'funding' ? (
        <FlatList
          data={fundRows}
          keyExtractor={(e) => e.id}
          renderItem={({ item }) => <FundingRow e={item} />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          ListHeaderComponent={
            <>
              <Totals deposits={funding?.totals.deposits ?? '0.00'} withdrawals={funding?.totals.withdrawals ?? '0.00'} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { marginBottom: space.md }]}>
                {(
                  [
                    ['all', 'All'],
                    ['deposit', 'Deposits'],
                    ['withdrawal', 'Withdrawals'],
                  ] as const
                ).map(([v, l]) => (
                  <Chip key={v} label={l} active={fundFilter === v} onPress={() => setFundFilter(v)} />
                ))}
              </ScrollView>
            </>
          }
          ListEmptyComponent={
            funding === undefined ? null : (
              <EmptyState
                icon="receipt-outline"
                title={fundFilter === 'all' ? 'No transactions yet' : `No ${fundFilter === 'deposit' ? 'deposits' : 'withdrawals'} yet`}
                body="Every deposit and withdrawal on your account shows up here with its amount, date and status."
              />
            )
          }
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(e) => String(e.id)}
          renderItem={({ item }) => <LedgerRow e={item} />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          ListHeaderComponent={
            <>
              {wallets.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { marginTop: space.lg }]}>
                  {wallets.map((w) => (
                    <Chip key={w.id} label={walletLabel(w)} active={w.id === shownId} onPress={() => setWalletId(w.id)} />
                  ))}
                </ScrollView>
              ) : null}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.chips, { marginTop: space.sm, marginBottom: space.md }]}>
                {(
                  [
                    ['all', 'All'],
                    ['funding', 'Deposits & transfers'],
                    ['trading', 'Trading'],
                  ] as const
                ).map(([v, l]) => (
                  <Chip key={v} label={l} active={filter === v} onPress={() => setFilter(v)} />
                ))}
              </ScrollView>
            </>
          }
          ListEmptyComponent={
            ledger === undefined ? null : (
              <EmptyState
                icon="receipt-outline"
                title={filter === 'all' ? 'Nothing on this wallet yet' : 'Nothing under this filter'}
                body={
                  filter === 'all'
                    ? `Deposits, withdrawals, transfers and trade results on ${shown ? walletLabel(shown) : 'this wallet'} show up here.`
                    : undefined
                }
              />
            )
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  chips: { gap: space.sm, paddingHorizontal: space.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 68 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 12 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  totals: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.lg,
    marginTop: space.lg,
    marginBottom: space.lg,
    padding: space.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  totalLine: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
  totalIcon: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
