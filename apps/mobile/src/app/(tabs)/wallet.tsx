import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LedgerEntry } from '@protrade/shared';
import { ConnectionBanner } from '@/components/chrome';
import { Sheet } from '@/components/Sheet';
import { Button, EmptyState, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dateTime, usd } from '@/lib/format';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, pnlColor, radius, space } from '@/theme';

const LEDGER_META: Record<LedgerEntry['type'], { icon: keyof typeof Ionicons.glyphMap; label: string; tint: string }> = {
  DEPOSIT: { icon: 'arrow-down', label: 'Demo funds', tint: colors.up },
  TRADE_PNL: { icon: 'swap-vertical', label: 'Trade P/L', tint: colors.accent },
  COMMISSION: { icon: 'receipt-outline', label: 'Commission', tint: colors.textDim },
  RESET: { icon: 'refresh', label: 'Account reset', tint: colors.warn },
  ADMIN_ADJUSTMENT: { icon: 'person-circle-outline', label: 'Support adjustment (virtual)', tint: colors.accent },
};

const FUND_PRESETS = ['1000', '5000', '10000', '25000'];
const RESET_PRESETS = ['1000', '10000', '50000', '100000'];

function LedgerRow({ e }: { e: LedgerEntry }) {
  const m = LEDGER_META[e.type];
  return (
    <View style={styles.row}>
      <View style={[styles.ledgerIcon, { backgroundColor: `${m.tint}1F` }]}>
        <Ionicons name={m.icon} size={16} color={m.tint} />
      </View>
      <View style={{ flex: 1, marginLeft: space.md, marginRight: space.md }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{m.label}</Txt>
        <Txt v="small" numberOfLines={1} style={{ marginTop: 2, fontSize: 11.5 }}>
          {e.note ?? ''} · {dateTime(e.createdAt)}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 14, color: pnlColor(e.amount) }}>{usd(e.amount, { sign: true })}</Txt>
        <Txt v="monoSmall" style={{ fontSize: 11, marginTop: 2 }}>
          {usd(e.balanceAfter)}
        </Txt>
      </View>
    </View>
  );
}

function AmountPicker({ presets, value, onChange }: { presets: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View>
      <View style={styles.amountBox}>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 30, color: colors.textDim }}>$</Txt>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^\d.]/g, ''))}
          keyboardType="decimal-pad"
          style={styles.amountInput}
          selectTextOnFocus
        />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        {presets.map((p) => (
          <Pressable
            key={p}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(p);
            }}
            style={[styles.preset, value === p && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
            <Txt style={{ fontFamily: font.mono, fontSize: 12.5, color: value === p ? colors.text : colors.textDim }}>
              {Number(p) >= 1000 ? `$${Number(p) / 1000}k` : `$${p}`}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function Wallet() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ add?: string }>();
  const accountId = useApp((s) => s.accountId);
  const account = useApp((s) => s.account);
  const [sheet, setSheet] = useState<'add' | 'reset' | null>(null);
  const [amount, setAmount] = useState('5000');
  const [resetTo, setResetTo] = useState('10000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (params.add) {
      setSheet('add');
      router.setParams({ add: undefined });
    }
  }, [params.add]);

  const ledger = useQuery(api.accounts.ledger, accountId ? { accountId } : 'skip');

  const run = async (fn: () => Promise<{ ok: true } | { ok: false; message: string }>, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: msg });
      setSheet(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const validAmount = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Txt v="title">Wallet</Txt>
      </View>
      <ConnectionBanner />

      <FlatList
        data={ledger ?? []}
        keyExtractor={(e) => String(e.id)}
        renderItem={({ item }) => <LedgerRow e={item} />}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingBottom: space.xxxl }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: space.lg }}>
            <View style={styles.balanceCard}>
              <Txt v="caption">Demo balance</Txt>
              <Txt style={styles.balance} numberOfLines={1} adjustsFontSizeToFit>
                {usd(account?.balance)}
              </Txt>
              <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm }}>
                <Txt v="small">
                  Equity <Txt style={{ fontFamily: font.mono, color: colors.textDim, fontSize: 12.5 }}>{usd(account?.equity)}</Txt>
                </Txt>
                <Txt v="small">
                  Free <Txt style={{ fontFamily: font.mono, color: colors.textDim, fontSize: 12.5 }}>{usd(account?.freeMargin)}</Txt>
                </Txt>
              </View>
              <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xl }}>
                <Button title="Add funds" icon="add" style={{ flex: 1 }} onPress={() => { setError(null); setSheet('add'); }} />
                <Button title="Reset" icon="refresh" tone="secondary" style={{ flex: 1 }} onPress={() => { setError(null); setSheet('reset'); }} />
              </View>
            </View>
            <View style={styles.info}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.accent} />
              <Txt v="small" color={colors.textDim} style={{ flex: 1, lineHeight: 17, fontSize: 12 }}>
                This is a practice account with virtual money. Deposits are instant and free; nothing is charged or paid out.
              </Txt>
            </View>
            <Txt v="heading" style={{ marginTop: space.xxl, marginBottom: space.sm }}>
              Transactions
            </Txt>
          </View>
        }
        ListEmptyComponent={
          ledger === undefined ? null : (
            <EmptyState icon="receipt-outline" title="No transactions yet" />
          )
        }
      />

      <Sheet
        visible={sheet === 'add'}
        onClose={() => setSheet(null)}
        title="Add demo funds"
        subtitle="Credited instantly to your practice balance"
        footer={
          <Button
            title={validAmount ? `Add ${usd(amount)}` : 'Enter an amount'}
            size="lg"
            disabled={!validAmount}
            loading={busy}
            onPress={() => run(() => convex.mutation(api.accounts.addFunds, { accountId: accountId!, amount }), `${usd(amount)} added`)}
          />
        }>
        <AmountPicker presets={FUND_PRESETS} value={amount} onChange={setAmount} />
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>

      <Sheet
        visible={sheet === 'reset'}
        onClose={() => setSheet(null)}
        title="Reset account"
        subtitle="Start over with a clean slate"
        footer={
          <Button
            title={`Reset to ${usd(resetTo)}`}
            tone="sell"
            size="lg"
            loading={busy}
            disabled={!/^\d+$/.test(resetTo) || Number(resetTo) <= 0}
            onPress={() => run(() => convex.mutation(api.accounts.reset, { accountId: accountId!, balance: resetTo }), 'Account reset')}
          />
        }>
        <View style={[styles.info, { marginTop: 0, backgroundColor: colors.downDim }]}>
          <Ionicons name="warning-outline" size={16} color={colors.down} />
          <Txt v="small" color={colors.text} style={{ flex: 1, lineHeight: 17, fontSize: 12 }}>
            All open positions close at the last price and pending orders are cancelled. Your trade history stays.
          </Txt>
        </View>
        <Txt v="caption" style={{ marginTop: space.lg, marginBottom: space.sm }}>
          New balance
        </Txt>
        <AmountPicker presets={RESET_PRESETS} value={resetTo} onChange={setResetTo} />
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  balanceCard: {
    padding: space.xl,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  balance: { fontFamily: font.monoBold, fontSize: 36, letterSpacing: -1.4, color: colors.text, marginTop: 8 },
  info: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentDim,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 12 },
  ledgerIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 68 },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 76,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  amountInput: { fontFamily: font.monoBold, fontSize: 34, color: colors.text, minWidth: 120, textAlign: 'center', paddingVertical: 0 },
  preset: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
