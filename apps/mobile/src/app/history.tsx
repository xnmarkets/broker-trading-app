import { useQuery } from 'convex/react';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LedgerEntry } from '@protrade/shared';
import { LedgerRow } from '@/components/wallet';
import { Chip, EmptyState, IconButton, Txt } from '@/components/ui';
import { api } from '@/lib/convex';
import { goBack } from '@/lib/nav';
import { useApp } from '@/lib/store';
import { useWallets, walletLabel } from '@/lib/wallets';
import { colors, space } from '@/theme';

// Every movement of money on one wallet. This used to sit on the wallet page itself, which buried
// the balance and the actions under a long list; it lives behind the History button instead.

type Filter = 'all' | 'funding' | 'trading';

/** Which entry types each filter keeps. Funding is money in and out, trading is what the market did. */
const KEEPS: Record<Filter, (t: LedgerEntry['type']) => boolean> = {
  all: () => true,
  funding: (t) => t === 'DEPOSIT' || t === 'WITHDRAWAL' || t === 'TRANSFER_IN' || t === 'TRANSFER_OUT',
  trading: (t) => t === 'TRADE_PNL' || t === 'COMMISSION',
};

export default function History() {
  const insets = useSafeAreaInsets();
  const activeId = useApp((s) => s.accountId);
  const wallets = useWallets();
  const [walletId, setWalletId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  // Defaults to the wallet being traded; the chips switch between them.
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

      {wallets.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {wallets.map((w) => (
            <Chip key={w.id} label={walletLabel(w)} active={w.id === shownId} onPress={() => setWalletId(w.id)} />
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { marginTop: space.sm }]}>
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

      <FlatList
        data={rows}
        keyExtractor={(e) => String(e.id)}
        renderItem={({ item }) => <LedgerRow e={item} />}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingTop: space.md, paddingBottom: space.xxxl }}
        ListEmptyComponent={
          ledger === undefined ? null : (
            <EmptyState
              icon="receipt-outline"
              title={filter === 'all' ? 'No transactions yet' : 'Nothing under this filter'}
              body={
                filter === 'all'
                  ? `Deposits, withdrawals, transfers and trade results on ${shown ? walletLabel(shown) : 'this wallet'} show up here.`
                  : undefined
              }
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  chips: { gap: space.sm, paddingHorizontal: space.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 68 },
});
