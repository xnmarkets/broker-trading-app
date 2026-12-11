import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import { Field } from '@/components/BankAccounts';
import { Button, Segmented, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { colors, font, radius, space } from '@/theme';

// The USDT addresses a user withdraws to: a form to add one (the address is typed twice) and a list
// to pick one from. Both live inside the Withdraw sheet, for users who deposited by crypto.

export type CryptoPayout = {
  id: Id<'cryptoPayouts'>;
  network: string;
  address: string;
  createdAt: number;
};

const NETWORKS = ['TRC20', 'BEP20', 'ERC20'] as const;
type Network = (typeof NETWORKS)[number];

/** Same rules as the server (lib/upi.ts cleanCryptoAddress), so mistakes show before saving. */
const addressOk = (network: Network, a: string) => (network === 'TRC20' ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) : /^0x[0-9a-fA-F]{40}$/.test(a));

/** "TRC20 TLsV…uhUzy": enough to recognise the address. */
export const cryptoShort = (w: Pick<CryptoPayout, 'network' | 'address'>) => `${w.network} ${w.address.slice(0, 4)}…${w.address.slice(-5)}`;

/** Asks for the network and the address twice, then saves it. */
export function AddCryptoAddressForm({ onSaved, onCancel }: { onSaved: (id: Id<'cryptoPayouts'>) => void; onCancel?: () => void }) {
  const [network, setNetwork] = useState<Network>('TRC20');
  const [address, setAddress] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ok = addressOk(network, address);
  const matches = confirm === address;
  const addressError =
    address.length > 0 && !ok && (address.length >= (network === 'TRC20' ? 34 : 42) || confirm.length > 0)
      ? network === 'TRC20'
        ? 'A TRC20 address starts with T and is 34 characters.'
        : `A ${network} address starts with 0x and is 42 characters.`
      : null;
  const confirmError =
    confirm.length > 0 && !matches && (!address.startsWith(confirm) || confirm.length >= address.length) ? 'The addresses don’t match.' : null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.payouts.addCrypto, { network, address, confirmAddress: confirm });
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
      <Txt style={styles.label}>Network</Txt>
      <Segmented
        options={NETWORKS.map((n) => ({ value: n, label: n }))}
        value={network}
        onChange={(n) => setNetwork(n)}
        style={{ marginBottom: space.md }}
      />
      <Field
        label="USDT address"
        value={address}
        onChangeText={(t) => setAddress(t.trim())}
        placeholder={network === 'TRC20' ? 'Starts with T' : 'Starts with 0x'}
        autoCapitalize="none"
        autoCorrect={false}
        error={addressError}
      />
      <Field
        label="Confirm USDT address"
        value={confirm}
        onChangeText={(t) => setConfirm(t.trim())}
        placeholder="Paste the address again"
        autoCapitalize="none"
        autoCorrect={false}
        error={confirmError}
      />
      <Txt v="small" style={{ marginBottom: space.md, fontSize: 12, lineHeight: 17 }}>
        Make sure the address is for USDT on {network}. USDT sent to a wrong address or network can’t be recovered.
      </Txt>
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginBottom: space.md }}>
          {error}
        </Txt>
      ) : null}
      <Button title="Save USDT address" size="lg" disabled={!ok || !matches} loading={busy} onPress={() => void save()} />
      {onCancel ? <Button title="Cancel" tone="ghost" onPress={onCancel} style={{ marginTop: space.sm }} /> : null}
    </View>
  );
}

/** The saved USDT addresses as a radio list, with a way to add another or remove one. */
export function CryptoAddressPicker({
  wallets,
  selectedId,
  onSelect,
  onAdd,
  canAdd,
}: {
  wallets: CryptoPayout[];
  selectedId: Id<'cryptoPayouts'> | null;
  onSelect: (id: Id<'cryptoPayouts'>) => void;
  onAdd: () => void;
  canAdd: boolean;
}) {
  const remove = (w: CryptoPayout) =>
    Alert.alert('Remove USDT address?', cryptoShort(w), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void convex.mutation(api.payouts.removeCrypto, { id: w.id }) },
    ]);

  return (
    <View>
      <Txt style={styles.label}>Withdraw to</Txt>
      {wallets.map((w) => {
        const on = w.id === selectedId;
        return (
          <Pressable
            key={w.id}
            onPress={() => {
              void Haptics.selectionAsync();
              onSelect(w.id);
            }}
            style={[styles.row, on && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.accent : colors.textMute} />
            <View style={{ flex: 1 }}>
              <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.text }}>{cryptoShort(w)}</Txt>
              <Txt v="small" style={{ marginTop: 2 }}>
                USDT · {w.network}
              </Txt>
            </View>
            <Pressable hitSlop={10} onPress={() => remove(w)}>
              <Ionicons name="trash-outline" size={18} color={colors.textMute} />
            </Pressable>
          </Pressable>
        );
      })}
      {canAdd ? (
        <Pressable onPress={onAdd} style={[styles.row, { borderStyle: 'dashed' }]}>
          <Ionicons name="add-circle-outline" size={20} color={colors.accent} />
          <Txt style={{ fontFamily: font.medium, fontSize: 14, color: colors.text }}>Add USDT address</Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: font.semibold, fontSize: 13.5, color: colors.text, marginBottom: space.sm },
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
