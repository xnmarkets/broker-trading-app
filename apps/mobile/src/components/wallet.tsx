import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { D, dec, minDepositFor, type LedgerEntry, type WalletSummary } from '@protrade/shared';
import { api, convex } from '@/lib/convex';
import { dateTime, usd } from '@/lib/format';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { fiatOf, walletLabel } from '@/lib/wallets';
import { colors, font, pnlColor, radius, space } from '@/theme';
import { Sheet } from './Sheet';
import { Button, EmptyState, Txt } from './ui';

// Shared pieces of the wallet: how a ledger entry looks, how an amount is entered, and the sheets
// for picking a wallet and moving money between two of them.

export const LEDGER_META: Record<LedgerEntry['type'], { icon: keyof typeof Ionicons.glyphMap; label: string; tint: string }> = {
  DEPOSIT: { icon: 'arrow-down', label: 'Deposit', tint: colors.up },
  WITHDRAWAL: { icon: 'arrow-up', label: 'Withdrawal', tint: colors.down },
  TRADE_PNL: { icon: 'swap-vertical', label: 'Trade P/L', tint: colors.accent },
  COMMISSION: { icon: 'receipt-outline', label: 'Commission', tint: colors.textDim },
  RESET: { icon: 'refresh', label: 'Account reset', tint: colors.warn },
  ADMIN_ADJUSTMENT: { icon: 'person-circle-outline', label: 'Support adjustment', tint: colors.accent },
  TRANSFER_IN: { icon: 'enter-outline', label: 'Transfer in', tint: colors.up },
  TRANSFER_OUT: { icon: 'exit-outline', label: 'Transfer out', tint: colors.accent },
};

export function LedgerRow({ e }: { e: LedgerEntry }) {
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

/** "$5k" for round thousands, otherwise the exact amount with grouping ("$2,499.96", "₹1,500"). */
function chipLabel(p: string, currency: '$' | '₹'): string {
  const n = Number(p);
  if (n >= 1000 && n % 1000 === 0) return `${currency}${n / 1000}k`;
  const dp = Number.isInteger(n) ? 0 : 2;
  return `${currency}${n.toLocaleString(currency === '₹' ? 'en-IN' : 'en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

export function AmountPicker({
  presets,
  value,
  onChange,
  max,
  maxLabel = 'Max',
  label,
  hint,
  currency = '$',
}: {
  presets: string[];
  value: string;
  onChange: (v: string) => void;
  /** Adds a chip that fills this amount. */
  max?: string;
  maxLabel?: string;
  /** Shown above the box, e.g. "Enter amount". */
  label?: string;
  /** Shown under the chips, e.g. the allowed range. */
  hint?: string;
  /** Symbol in the box and on the chips. */
  currency?: '$' | '₹';
}) {
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  return (
    <View>
      {label ? (
        <Txt v="small" color={colors.textDim} style={{ marginBottom: space.sm, marginLeft: 2 }}>
          {label}
        </Txt>
      ) : null}
      <Pressable onPress={() => input.current?.focus()} style={[styles.amountBox, focused && { borderColor: colors.accent }]}>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 30, color: colors.textDim }}>{currency}</Txt>
        <TextInput
          ref={input}
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^\d.]/g, ''))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType="decimal-pad"
          style={styles.amountInput}
          selectTextOnFocus
          placeholder="0"
          placeholderTextColor={colors.textMute}
          accessibilityLabel={label ?? 'Amount'}
        />
        <Ionicons name="pencil" size={16} color={focused ? colors.accent : colors.textMute} style={styles.amountEdit} />
      </Pressable>
      {presets.length > 0 || max !== undefined ? (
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
              {chipLabel(p, currency)}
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
            <Txt style={{ fontFamily: font.semibold, fontSize: 12.5, color: value === max ? colors.text : colors.textDim }}>{maxLabel}</Txt>
          </Pressable>
        ) : null}
      </View>
      ) : null}
      {hint ? (
        <Txt v="small" color={colors.textMute} style={{ marginTop: space.sm, marginLeft: 2, fontSize: 11.5 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

/** One wallet in a picker list, showing what it holds and whether it is the current choice. */
function WalletOption({ w, selected, onPress }: { w: WalletSummary; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={[styles.option, selected && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text }}>{walletLabel(w)}</Txt>
        <Txt v="small" style={{ marginTop: 3, fontSize: 12 }}>
          {w.kind === 'fiat' ? 'Balance' : 'Available'} {usd(w.kind === 'fiat' ? w.balance : w.available)} · #{w.number}
        </Txt>
      </View>
      <Ionicons
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={22}
        color={selected ? colors.accent : colors.textMute}
      />
    </Pressable>
  );
}

/** The "pick a wallet" sheet used for both sides of a transfer. */
export function WalletPickerSheet({
  visible,
  title,
  wallets,
  selectedId,
  onPick,
  onClose,
  onCreate,
  createLabel = 'Open another wallet',
  createDisabled = false,
}: {
  visible: boolean;
  title: string;
  wallets: WalletSummary[];
  selectedId: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
  /** Shown as a footer action when the user may open a further wallet. */
  onCreate?: () => void;
  createLabel?: string;
  createDisabled?: boolean;
}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      footer={onCreate ? <Button title={createLabel} icon="add" tone="secondary" size="lg" disabled={createDisabled} onPress={onCreate} /> : undefined}>
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }}>
        {wallets.map((w) => (
          <WalletOption
            key={w.id}
            w={w}
            selected={w.id === selectedId}
            onPress={() => {
              onPick(w.id);
              onClose();
            }}
          />
        ))}
        {wallets.length === 0 ? <EmptyState icon="wallet-outline" title="No other wallet" body="Open another wallet to move funds between them." /> : null}
      </ScrollView>
    </Sheet>
  );
}

/**
 * Moves funds between two of the user's own wallets. Defaults to fiat → the wallet being traded,
 * which is the common direction: money comes in through the cash hub and goes out to trade.
 */
export function TransferSheet({
  visible,
  onClose,
  wallets,
  tradingMinUsd = null,
}: {
  visible: boolean;
  onClose: () => void;
  wallets: WalletSummary[];
  /** This client's minimum per transfer into each trading wallet type (an admin can change them); null = the defaults. */
  tradingMinUsd?: { standard: number; zero: number; raw: number } | null;
}) {
  const activeId = useApp((s) => s.accountId);
  // Null means "whatever the default is": the legs are derived below, so the sheet still shows the
  // right wallets while they are loading, and an explicit pick simply overrides the default.
  const [fromPick, setFromPick] = useState<string | null>(null);
  const [toPick, setToPick] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);

  // Each time the sheet opens it starts fresh, adjusted during render rather than in an effect.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setFromPick(null);
      setToPick(null);
      setAmount('');
      setError(null);
    }
  }

  const fiat = fiatOf(wallets);
  const active = wallets.find((w) => w.id === activeId) ?? wallets.find((w) => w.kind !== 'fiat') ?? null;
  // Money usually flows cash hub → the wallet being traded, so that's what both legs default to.
  const defaultFrom = fiat ?? active;
  const defaultTo = active && active.id !== defaultFrom?.id ? active : (wallets.find((w) => w.id !== defaultFrom?.id) ?? null);
  const from = (fromPick ? wallets.find((w) => w.id === fromPick) : null) ?? defaultFrom;
  const to = (toPick ? wallets.find((w) => w.id === toPick) : null) ?? defaultTo;
  const fromId = from?.id ?? null;
  const toId = to?.id ?? null;
  const max = from?.available ?? '0.00';
  const isAmount = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
  const over = isAmount && dec(amount).gt(max);
  // Funding a Zero Spread wallet is a deposit into it, so it carries that type's minimum.
  const minIn = dec(
    to?.kind === 'fiat'
      ? 0
      : tradingMinUsd
        ? tradingMinUsd[to?.accountType ?? 'standard']
        : minDepositFor(to?.accountType ?? null),
  );
  const under = isAmount && minIn.gt(0) && dec(amount).lt(minIn);
  const valid = isAmount && !over && !under && from !== null && to !== null && from.id !== to.id;

  const presets = useMemo(() => {
    const avail = dec(max);
    // Quarter, half and all of what's there, so the chips mean something whatever the balance is.
    const parts = [avail.div(4), avail.div(2)].map((d) => d.toDecimalPlaces(2, D.ROUND_DOWN));
    // A chip below the destination's minimum could never be sent, so don't offer it.
    return parts.filter((d) => d.gt(0) && d.gte(minIn)).map((d) => d.toFixed(2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [max, minIn.toString()]);
  const belowMin = minIn.gt(0) && dec(max).lt(minIn);

  const swap = () => {
    void Haptics.selectionAsync();
    setFromPick(toId);
    setToPick(fromId);
    setError(null);
  };

  const submit = async () => {
    if (!valid || !from || !to) return;
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.accounts.transfer, { fromAccountId: from.id, toAccountId: to.id, amount });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: `${usd(amount)} transferred`, body: `${walletLabel(from)} → ${walletLabel(to)}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title="Transfer"
        subtitle="Move funds between your own wallets"
        footer={
          <Button
            title={
              valid ? `Transfer ${usd(amount)}` : over ? 'Amount exceeds available' : under ? `Minimum ${usd(minIn.toFixed(2))}` : 'Enter an amount'
            }
            size="lg"
            disabled={!valid}
            loading={busy}
            onPress={submit}
          />
        }>
        <View style={styles.legs}>
          <Pressable style={styles.leg} onPress={() => setPicking('from')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={[styles.dot, { backgroundColor: colors.accent }]} />
              <Txt v="caption">From</Txt>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{from ? walletLabel(from) : 'Select'}</Txt>
              {from ? (
                <Txt v="small" style={{ fontSize: 11.5, marginTop: 2 }}>
                  Available {usd(from.available)}
                </Txt>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMute} />
          </Pressable>

          <View style={styles.legLine} />

          <Pressable style={styles.leg} onPress={() => setPicking('to')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={[styles.dot, { backgroundColor: colors.up }]} />
              <Txt v="caption">To</Txt>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{to ? walletLabel(to) : 'Select'}</Txt>
              {to ? (
                <Txt v="small" style={{ fontSize: 11.5, marginTop: 2 }}>
                  Balance {usd(to.balance)}
                </Txt>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMute} />
          </Pressable>

          <Pressable onPress={swap} hitSlop={10} style={styles.swap}>
            <Ionicons name="swap-vertical" size={18} color={colors.text} />
          </Pressable>
        </View>

        <Txt v="caption" style={{ marginTop: space.lg, marginBottom: space.sm }}>
          Amount
        </Txt>
        <AmountPicker
          presets={presets}
          value={amount}
          onChange={setAmount}
          max={dec(max).gt(0) && !belowMin ? max : undefined}
          maxLabel="Transfer all"
          hint={
            to && minIn.gt(0)
              ? belowMin
                ? `${walletLabel(to)} takes at least ${usd(minIn.toFixed(2))} per transfer. ${from ? walletLabel(from) : 'This wallet'} has ${usd(max)}: deposit more first.`
                : `Minimum ${usd(minIn.toFixed(2))} per transfer into ${walletLabel(to)}.`
              : undefined
          }
        />

        {from && from.kind !== 'fiat' && dec(from.balance).gt(from.available) ? (
          <Txt v="small" style={{ marginTop: space.md, fontSize: 12, lineHeight: 17 }}>
            Margin held by open positions on {walletLabel(from)} can’t be moved. Close positions to free it up.
          </Txt>
        ) : null}
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>

      <WalletPickerSheet
        visible={picking !== null}
        title={picking === 'to' ? 'Transfer to' : 'Transfer from'}
        // Money can leave an archived wallet but not go into one.
        wallets={picking === 'to' ? wallets.filter((w) => w.id !== fromId && !w.archived) : wallets.filter((w) => w.id !== toId)}
        selectedId={picking === 'to' ? toId : fromId}
        onPick={(id) => (picking === 'to' ? setToPick(id) : setFromPick(id))}
        onClose={() => setPicking(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 12 },
  ledgerIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 76,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  amountInput: { fontFamily: font.monoBold, fontSize: 34, color: colors.text, minWidth: 120, textAlign: 'center', paddingVertical: 0 },
  amountEdit: { position: 'absolute', right: space.lg },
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
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  legs: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: space.md,
  },
  leg: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 58 },
  legLine: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 52 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  swap: {
    position: 'absolute',
    right: space.md,
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
});
