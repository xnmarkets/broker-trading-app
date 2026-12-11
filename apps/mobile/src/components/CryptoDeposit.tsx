import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Button, Txt } from '@/components/ui';
import { pickScreenshot, uploadScreenshot, type Shot } from '@/components/UpiOrders';
import { api, convex } from '@/lib/convex';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** A transaction hash as the server accepts it: 64 hex characters, with or without 0x. */
const HASH_RE = /^(0x)?[0-9a-fA-F]{64}$/;
const AMOUNT_RE = /^\d{1,6}(\.\d{1,2})?$/;

/**
 * Deposit with USDT: send to the address shown, then enter the amount, the transaction hash and a
 * screenshot. An admin checks the transaction and credits 1 USDT = $1 to the Fiat Wallet.
 */
export function CryptoDeposit({
  accountId,
  network,
  address,
  qrUrl = null,
  minUsd,
  maxUsd = null,
  onSubmitted,
}: {
  accountId: string;
  network: string;
  address: string;
  /** QR image an admin uploaded; without one, a QR is built from the address. */
  qrUrl?: string | null;
  minUsd: number;
  /** Largest deposit for this client, in USDT; null = none shown. */
  maxUsd?: number | null;
  onSubmitted?: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [hash, setHash] = useState('');
  const [shot, setShot] = useState<Shot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountOk = AMOUNT_RE.test(amount) && Number(amount) >= minUsd && (maxUsd === null || Number(amount) <= maxUsd);
  const hashOk = HASH_RE.test(hash.trim());

  const choose = async () => {
    const s = await pickScreenshot();
    if (s) setShot(s);
  };

  const submit = async () => {
    if (!shot) return;
    setBusy(true);
    setError(null);
    try {
      const proof = await uploadScreenshot(accountId, shot);
      const res = await convex.mutation(api.billing.submitCryptoDeposit, { accountId, amount, txHash: hash.trim(), proof });
      if (!res.ok) throw new Error(res.message);
      toast({ tone: 'success', title: 'Deposit submitted', body: 'We’ll credit it once the transaction is confirmed.' });
      setAmount('');
      setHash('');
      setShot(null);
      onSubmitted?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Txt style={styles.title}>Send USDT</Txt>
        <View style={styles.badge}>
          <Txt style={styles.badgeText}>{network}</Txt>
        </View>
      </View>
      <Txt v="small" color={colors.textDim} style={styles.line}>
        Send only USDT on the {network} network to this address. Other coins or networks will be lost.
      </Txt>

      <View style={styles.qrWrap}>
        {qrUrl ? (
          <Image source={{ uri: qrUrl }} style={styles.qrImage} contentFit="contain" />
        ) : (
          <View style={styles.qrBox}>
            <QRCode value={address} size={168} backgroundColor="#fff" color="#000" ecl="M" />
          </View>
        )}
        <Txt selectable style={styles.address}>
          {address}
        </Txt>
        <Txt v="small" color={colors.textMute} style={{ fontSize: 11.5, marginTop: 4 }}>
          Long-press the address to copy it
        </Txt>
      </View>

      <View style={styles.rule} />
      <Txt v="small" color={colors.textDim} style={{ marginTop: space.lg }}>
        After sending, tell us about it · 1 USDT = $1 · Min {minUsd} USDT
        {maxUsd !== null ? ` · Max ${maxUsd.toLocaleString('en-US')} USDT` : ''}
      </Txt>
      <TextInput
        value={amount}
        onChangeText={(x) => setAmount(x.replace(/[^\d.]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="Amount sent (USDT)"
        placeholderTextColor={colors.textMute}
        style={[styles.input, amount === '' && styles.inputEmpty]}
      />
      <TextInput
        value={hash}
        onChangeText={(x) => setHash(x.replace(/\s/g, ''))}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Transaction hash (TxID)"
        placeholderTextColor={colors.textMute}
        style={[styles.input, { marginTop: space.sm, fontSize: 13, letterSpacing: 0 }, hash === '' && styles.inputEmpty]}
      />
      <Pressable onPress={() => void choose()} style={({ pressed }) => [styles.shot, pressed && { opacity: 0.75 }]}>
        {shot ? <Image source={{ uri: shot.uri }} style={styles.thumb} contentFit="cover" /> : <Ionicons name="image-outline" size={18} color={colors.textDim} />}
        <Txt v="small" style={{ flex: 1, color: shot ? colors.text : colors.textDim }}>
          {shot ? 'Screenshot added' : 'Transaction screenshot'}
        </Txt>
        <Txt v="label" color={colors.accent}>
          {shot ? 'Change' : 'Upload'}
        </Txt>
      </Pressable>
      {amount !== '' && !amountOk ? (
        <Txt v="small" color={colors.down} style={styles.line}>
          {maxUsd !== null && Number(amount) > maxUsd
            ? `Enter at most ${maxUsd.toLocaleString('en-US')} USDT.`
            : `Enter at least ${minUsd} USDT, up to 2 decimals.`}
        </Txt>
      ) : null}
      {hash !== '' && !hashOk ? (
        <Txt v="small" color={colors.down} style={styles.line}>
          A transaction hash is 64 letters and numbers. Copy it from your wallet or exchange.
        </Txt>
      ) : null}
      {error ? (
        <Txt v="small" color={colors.down} style={styles.line}>
          {error}
        </Txt>
      ) : null}
      <Button
        title={amountOk ? `Submit ${amount} USDT deposit` : 'Submit deposit'}
        style={{ marginTop: space.md }}
        loading={busy}
        disabled={!amountOk || !hashOk || !shot}
        onPress={() => void submit()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: space.lg,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1, fontFamily: font.semibold, fontSize: 15, color: colors.text },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: colors.accentDim },
  badgeText: { fontFamily: font.semibold, fontSize: 11, color: colors.accent },
  line: { marginTop: 6, lineHeight: 18 },
  qrWrap: { alignItems: 'center', marginTop: space.lg },
  qrBox: { padding: 10, borderRadius: radius.md, backgroundColor: '#fff' },
  qrImage: { width: 220, height: 220, borderRadius: radius.md, backgroundColor: '#fff' },
  address: { marginTop: space.sm, fontFamily: font.mono, fontSize: 12.5, color: colors.text, textAlign: 'center' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginTop: space.lg },
  input: {
    height: 48,
    marginTop: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: font.mono,
    fontSize: 16,
  },
  inputEmpty: { fontFamily: font.regular, fontSize: 14 },
  shot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    marginTop: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  thumb: { width: 30, height: 42, borderRadius: 5, backgroundColor: colors.surface3 },
});
