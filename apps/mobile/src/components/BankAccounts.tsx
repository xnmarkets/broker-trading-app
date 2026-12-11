import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import { Button, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { colors, font, radius, space } from '@/theme';

// The bank accounts a user withdraws to: a form to add one (the account number is typed twice) and
// a list to pick one from. Both live inside the Withdraw sheet.

export type PayoutAccount = {
  id: Id<'payoutAccounts'>;
  holder: string;
  accountNumber: string;
  ifsc: string;
  createdAt: number;
};

/** Same rules as the server (lib/upi.ts cleanPayoutAccount), so mistakes show before saving. */
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_NO_RE = /^\d{9,18}$/;

/** "SBIN ••9012": enough to recognise the account without showing the whole number. */
export const payoutShort = (a: Pick<PayoutAccount, 'ifsc' | 'accountNumber'>) => `${a.ifsc.slice(0, 4)} ••${a.accountNumber.slice(-4)}`;

export function Field({ label, error, ...rest }: TextInputProps & { label: string; error?: string | null }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: space.md }}>
      <Txt style={styles.label}>{label}</Txt>
      <TextInput
        placeholderTextColor={colors.textMute}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.input, focused && { borderColor: colors.accent }, error ? { borderColor: colors.down } : null]}
        {...rest}
      />
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginTop: 6 }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

/** Asks for the holder's name, the account number twice, and the IFSC, then saves the account. */
export function AddBankAccountForm({ onSaved, onCancel }: { onSaved: (id: Id<'payoutAccounts'>) => void; onCancel?: () => void }) {
  const [holder, setHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const holderOk = holder.trim().length >= 2 && holder.trim().length <= 80;
  const numberOk = ACCOUNT_NO_RE.test(accountNumber);
  const matches = confirm === accountNumber;
  const ifscOk = IFSC_RE.test(ifsc);
  const valid = holderOk && numberOk && matches && ifscOk;

  // Errors show once there's enough typed to judge, not while the user is still on the first digit.
  const numberError = confirm.length > 0 && !numberOk ? 'Account number: 9–18 digits.' : null;
  // A mismatch shows as soon as the confirmation stops being a start of the number, or is as long.
  const confirmError =
    confirm.length > 0 && !matches && (!accountNumber.startsWith(confirm) || confirm.length >= accountNumber.length)
      ? 'The account numbers don’t match.'
      : null;
  const ifscError = ifsc.length === 11 && !ifscOk ? 'IFSC looks like SBIN0001234 (11 characters).' : null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.payouts.add, {
        holder,
        accountNumber,
        confirmAccountNumber: confirm,
        ifsc,
      });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved(res.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Field
        label="Account holder name"
        value={holder}
        onChangeText={setHolder}
        placeholder="As on your bank account"
        autoCapitalize="words"
        autoComplete="name"
        maxLength={80}
      />
      <Field
        label="Account number"
        value={accountNumber}
        onChangeText={(t) => setAccountNumber(t.replace(/\D/g, ''))}
        placeholder="9–18 digits"
        keyboardType="number-pad"
        secureTextEntry
        maxLength={18}
        error={numberError}
      />
      <Field
        label="Confirm account number"
        value={confirm}
        onChangeText={(t) => setConfirm(t.replace(/\D/g, ''))}
        placeholder="Type the account number again"
        keyboardType="number-pad"
        maxLength={18}
        contextMenuHidden
        error={confirmError}
      />
      <Field
        label="IFSC code"
        value={ifsc}
        onChangeText={(t) => setIfsc(t.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
        placeholder="e.g. SBIN0001234"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={11}
        error={ifscError}
      />
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginBottom: space.md }}>
          {error}
        </Txt>
      ) : null}
      <Button title="Save bank account" size="lg" disabled={!valid} loading={busy} onPress={() => void save()} />
      {onCancel ? <Button title="Cancel" tone="ghost" onPress={onCancel} style={{ marginTop: space.sm }} /> : null}
    </View>
  );
}

/** The saved accounts as a radio list, with a way to add another or remove one. */
export function BankAccountPicker({
  accounts,
  selectedId,
  onSelect,
  onAdd,
  canAdd,
}: {
  accounts: PayoutAccount[];
  selectedId: Id<'payoutAccounts'> | null;
  onSelect: (id: Id<'payoutAccounts'>) => void;
  onAdd: () => void;
  canAdd: boolean;
}) {
  const remove = (a: PayoutAccount) =>
    Alert.alert('Remove bank account?', `${payoutShort(a)} · ${a.holder}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void convex.mutation(api.payouts.remove, { id: a.id }),
      },
    ]);

  return (
    <View>
      <Txt style={styles.label}>Withdraw to</Txt>
      {accounts.map((a) => {
        const on = a.id === selectedId;
        return (
          <Pressable
            key={a.id}
            onPress={() => {
              void Haptics.selectionAsync();
              onSelect(a.id);
            }}
            style={[
              styles.row,
              on && {
                borderColor: colors.accent,
                backgroundColor: colors.accentDim,
              },
            ]}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.accent : colors.textMute} />
            <View style={{ flex: 1 }}>
              <Txt
                style={{
                  fontFamily: font.mono,
                  fontSize: 14,
                  color: colors.text,
                }}>
                A/c ••{a.accountNumber.slice(-4)} · {a.ifsc}
              </Txt>
              <Txt v="small" style={{ marginTop: 2 }}>
                {a.holder}
              </Txt>
            </View>
            <Pressable hitSlop={10} onPress={() => remove(a)}>
              <Ionicons name="trash-outline" size={18} color={colors.textMute} />
            </Pressable>
          </Pressable>
        );
      })}
      {canAdd ? (
        <Pressable onPress={onAdd} style={[styles.row, { borderStyle: 'dashed' }]}>
          <Ionicons name="add-circle-outline" size={20} color={colors.accent} />
          <Txt
            style={{
              fontFamily: font.medium,
              fontSize: 14,
              color: colors.text,
            }}>
            Add bank account
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontFamily: font.semibold,
    fontSize: 13.5,
    color: colors.text,
    marginBottom: space.sm,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: font.regular,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    marginBottom: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
});
