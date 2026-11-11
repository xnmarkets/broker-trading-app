import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { D, dec, type LedgerEntry } from '@protrade/shared';
import { ConnectionBanner } from '@/components/chrome';
import { KycNotice } from '@/components/KycNotice';
import { RazorpayCheckout, type CheckoutOrder, type CheckoutResult } from '@/components/RazorpayCheckout';
import { Sheet } from '@/components/Sheet';
import { Button, EmptyState, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dateTime, usd } from '@/lib/format';
import { useKyc } from '@/lib/kyc';
import { inr } from '@/lib/pro';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, pnlColor, radius, space } from '@/theme';

const LEDGER_META: Record<LedgerEntry['type'], { icon: keyof typeof Ionicons.glyphMap; label: string; tint: string }> = {
  DEPOSIT: { icon: 'arrow-down', label: 'Deposit', tint: colors.up },
  WITHDRAWAL: { icon: 'arrow-up', label: 'Withdrawal', tint: colors.down },
  TRADE_PNL: { icon: 'swap-vertical', label: 'Trade P/L', tint: colors.accent },
  COMMISSION: { icon: 'receipt-outline', label: 'Commission', tint: colors.textDim },
  RESET: { icon: 'refresh', label: 'Account reset', tint: colors.warn },
  ADMIN_ADJUSTMENT: { icon: 'person-circle-outline', label: 'Support adjustment', tint: colors.accent },
};

const FUND_PRESETS = ['1000', '5000', '10000', '25000'];
const WITHDRAW_PRESETS = ['100', '500', '1000', '5000'];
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

function AmountPicker({
  presets,
  value,
  onChange,
  max,
}: {
  presets: string[];
  value: string;
  onChange: (v: string) => void;
  /** Adds a "Max" chip that fills this amount. */
  max?: string;
}) {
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
        {max !== undefined ? (
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(max);
            }}
            style={[styles.preset, value === max && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
            <Txt style={{ fontFamily: font.semibold, fontSize: 12.5, color: value === max ? colors.text : colors.textDim }}>Max</Txt>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export default function Wallet() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ sheet?: string }>();
  const accountId = useApp((s) => s.accountId);
  const account = useApp((s) => s.account);
  const [sheet, setSheet] = useState<'deposit' | 'withdraw' | 'reset' | null>(null);
  const [amount, setAmount] = useState('5000');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [resetTo, setResetTo] = useState('10000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const depositInfo = useQuery(api.billing.depositInfo);
  const kyc = useKyc();
  const kycBlocked = kyc?.blocked === true;

  // Credit deposits that went through while the app was closed or the checkout was interrupted.
  const sync = () => {
    if (accountId) void convex.action(api.billing.sync, { accountId }).catch(() => {});
  };
  useEffect(sync, [accountId]);

  const open = (s: 'deposit' | 'withdraw' | 'reset') => {
    setError(null);
    if (s === 'withdraw') setWithdrawAmount('');
    setSheet(s);
  };

  useEffect(() => {
    if (params.sheet === 'deposit' || params.sheet === 'withdraw') {
      open(params.sheet);
      router.setParams({ sheet: undefined });
    }
  }, [params.sheet]);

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

  const isAmount = (v: string) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0;
  const depositUsd = /^\d+$/.test(amount) ? Number(amount) : null;
  const depositError =
    !depositInfo || depositUsd === null
      ? null
      : depositUsd < depositInfo.minUsd
        ? `Minimum deposit is ${usd(String(depositInfo.minUsd))}`
        : depositUsd > depositInfo.maxUsd
          ? `Maximum deposit is ${usd(String(depositInfo.maxUsd))}`
          : null;
  const validAmount = depositInfo?.enabled === true && depositUsd !== null && depositError === null;
  const depositPaise = depositInfo && depositUsd !== null ? depositUsd * depositInfo.paisePerUsd : null;

  const deposit = async () => {
    if (!accountId || !validAmount) return;
    setBusy(true);
    setError(null);
    try {
      const res = await convex.action(api.billing.createDepositOrder, { accountId, amount });
      if (!res.ok) throw new Error(res.message);
      setSheet(null);
      setOrder(res);
    } catch (e) {
      setError((e as Error).message || 'Couldn’t start the payment');
    } finally {
      setBusy(false);
    }
  };

  const onCheckout = (r: CheckoutResult) => {
    setOrder(null);
    if (r.status === 'paid') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: `${usd(amount)} deposited`, body: 'Payment received. Funds are in your balance.' });
    } else if (r.status === 'pending') {
      toast({ tone: 'warn', title: 'Payment processing', body: r.message });
      sync();
    } else if (r.status === 'dismissed') {
      sync();
    } else {
      setError(r.message);
      setSheet('deposit');
    }
  };
  // Open positions hold margin, so only free margin (never more than the balance) can leave.
  const withdrawable = account ? (dec(account.freeMargin).lt(account.balance) ? dec(account.freeMargin) : dec(account.balance)) : dec(0);
  const maxWithdraw = withdrawable.gt(0) ? withdrawable.toDecimalPlaces(2, D.ROUND_DOWN).toFixed(2) : '0.00';
  const overWithdraw = isAmount(withdrawAmount) && dec(withdrawAmount).gt(maxWithdraw);
  const validWithdraw = isAmount(withdrawAmount) && !overWithdraw;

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
              <Txt v="caption">Balance</Txt>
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
                <Button title="Deposit" icon="arrow-down" style={{ flex: 1 }} onPress={() => open('deposit')} />
                <Button title="Withdraw" icon="arrow-up" tone="secondary" style={{ flex: 1 }} onPress={() => open('withdraw')} />
              </View>
              <Pressable onPress={() => open('reset')} hitSlop={8} style={styles.resetLink}>
                <Ionicons name="refresh" size={14} color={colors.textMute} />
                <Txt v="small" color={colors.textMute} style={{ fontSize: 12.5 }}>
                  Reset account
                </Txt>
              </Pressable>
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
        visible={sheet === 'deposit'}
        onClose={() => setSheet(null)}
        title="Deposit"
        subtitle="Pay with UPI, card or netbanking via Razorpay"
        footer={
          kycBlocked ? (
            <Button
              title={kyc?.status === 'pending' ? 'OK' : kyc?.status === 'rejected' ? 'Resubmit documents' : 'Verify identity'}
              icon={kyc?.status === 'pending' ? undefined : 'shield-checkmark-outline'}
              size="lg"
              onPress={() => {
                setSheet(null);
                if (kyc?.status !== 'pending') router.push('/kyc');
              }}
            />
          ) : (
          <Button
            title={
              depositInfo && !depositInfo.enabled
                ? 'Deposits unavailable'
                : validAmount && depositPaise !== null
                  ? `Pay ${inr(depositPaise)}`
                  : 'Enter an amount'
            }
            size="lg"
            disabled={!validAmount}
            loading={busy}
            onPress={deposit}
          />
          )
        }>
        {kycBlocked ? (
          <KycNotice action="deposit" status={kyc!.status} />
        ) : (
        <>
        <AmountPicker presets={FUND_PRESETS} value={amount} onChange={(v) => setAmount(v.replace(/\..*/, ''))} />
        {depositInfo && !depositInfo.enabled ? (
          <Txt v="small" color={colors.warn} style={{ marginTop: space.md }}>
            Payments aren’t set up on this server yet.
          </Txt>
        ) : depositError ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {depositError}
          </Txt>
        ) : validAmount && depositPaise !== null ? (
          <View style={[styles.availRow, { marginTop: space.lg, marginBottom: 0 }]}>
            <Txt v="small">
              You get {usd(amount)}{depositInfo?.testMode ? ' · test mode' : ''}
            </Txt>
            <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.text }}>{inr(depositPaise)}</Txt>
          </View>
        ) : null}
        <Txt v="small" style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16 }}>
          Funds can be used for trading in XN Markets only. They have no cash value and can’t be paid out to your bank.
        </Txt>
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
        </>
        )}
      </Sheet>

      <Sheet
        visible={sheet === 'withdraw'}
        onClose={() => setSheet(null)}
        title="Withdraw"
        subtitle="Taken instantly from your balance"
        footer={
          <Button
            title={validWithdraw ? `Withdraw ${usd(withdrawAmount)}` : overWithdraw ? 'Amount exceeds available' : 'Enter an amount'}
            size="lg"
            disabled={!validWithdraw}
            loading={busy}
            onPress={() =>
              run(() => convex.mutation(api.accounts.withdraw, { accountId: accountId!, amount: withdrawAmount }), `${usd(withdrawAmount)} withdrawn`)
            }
          />
        }>
        <View style={styles.availRow}>
          <Txt v="small">Available to withdraw</Txt>
          <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.text }}>{usd(maxWithdraw)}</Txt>
        </View>
        <AmountPicker presets={WITHDRAW_PRESETS} value={withdrawAmount} onChange={setWithdrawAmount} max={maxWithdraw} />
        {account && account.positions.length > 0 ? (
          <Txt v="small" style={{ marginTop: space.md, fontSize: 12, lineHeight: 17 }}>
            Margin held by your open positions cannot be withdrawn. Close positions to free it up.
          </Txt>
        ) : null}
        <Txt v="small" style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16 }}>
          Withdrawals remove funds from your XN Markets balance. Nothing is paid out to your bank.
        </Txt>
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

      <RazorpayCheckout order={order} onResult={onCheckout} />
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
  resetLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: space.md },
  availRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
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
