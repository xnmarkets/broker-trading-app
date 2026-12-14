import { Ionicons } from '@expo/vector-icons';
import type { FunctionReturnType } from 'convex/server';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import QRCode from 'react-native-qrcode-svg';
import * as ImagePicker from 'expo-image-picker';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { CopyField, CopyPill, useCopy } from '@/components/CopyField';
import { Button, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { inr } from '@/lib/pro';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

export type UpiOrder = FunctionReturnType<typeof api.billing.status>['upiOrders'][number];
/** Bank account users can pay into by NEFT / IMPS / RTGS, set in the admin panel. */
export type BankAccount = NonNullable<FunctionReturnType<typeof api.billing.depositInfo>['bank']>;

/** Opens the phone's UPI app chooser for a upi://pay link. False when no UPI app handles it. */
export async function openUpi(link: string): Promise<boolean> {
  try {
    await Linking.openURL(link);
    return true;
  } catch {
    return false;
  }
}

/**
 * The upi://pay link for a payment, the same shape the server builds (lib/upi.ts). Used for the QR
 * before an order exists; once it does, the order's own link (with its reference) is used.
 */
export function upiPayLink(vpa: string, payee: string, paise: number, ref?: string): string {
  const q = new URLSearchParams({ pa: vpa, pn: payee, am: (paise / 100).toFixed(2), cu: 'INR', ...(ref ? { tr: ref, tn: `XN ${ref}` } : {}) });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

export const NO_APP = 'Couldn’t open a UPI app. Scan the QR or pay the UPI ID shown, then enter the reference number.';

export type Shot = { uri: string; mimeType: string };

/** Lets the user pick the payment's success screenshot from their gallery. */
export async function pickScreenshot(): Promise<Shot | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.7,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  const mime = a.mimeType === 'image/png' || a.mimeType === 'image/webp' ? a.mimeType : 'image/jpeg';
  return { uri: a.uri, mimeType: mime };
}

/** Uploads the screenshot to Convex storage and returns its id. */
export async function uploadScreenshot(accountId: string, shot: Shot): Promise<Id<'_storage'>> {
  const res = await convex.mutation(api.billing.generateProofUploadUrl, { accountId });
  if (!res.ok) throw new Error(res.message);
  // Native binary upload: a Blob from fetch(file://) posts an empty body on Android.
  const file = new File(shot.uri);
  if (!file.exists) throw new Error('Couldn’t read that screenshot. Pick it again.');
  if (file.size > 10 * 1024 * 1024) throw new Error('That screenshot is over 10 MB. Pick a smaller one.');
  let up: { status: number; body: string };
  try {
    up = await file.upload(res.url, { httpMethod: 'POST', headers: { 'Content-Type': shot.mimeType } });
  } catch {
    throw new Error('Upload failed. Check your connection and try again.');
  }
  if (up.status < 200 || up.status >= 300) throw new Error(`Upload failed (error ${up.status}). Try again.`);
  return (JSON.parse(up.body) as { storageId: Id<'_storage'> }).storageId;
}

/**
 * Open UPI orders (Pro or deposit): pay by QR / UPI ID, then send the UTR and a screenshot; or see
 * that it's under review or was declined. State comes from the server, so it survives app restarts.
 */
export function UpiOrders({ accountId, orders, vpa, qrUrl = null, bank = null }: { accountId: string; orders: UpiOrder[]; vpa: string | null; qrUrl?: string | null; bank?: BankAccount | null }) {
  if (!orders.length) return null;
  return (
    <View style={{ gap: space.sm, marginTop: space.lg }}>
      {orders.map((o) => (
        <UpiPayCard key={o.orderId} accountId={accountId} order={o} amount={o.amount} vpa={vpa} qrUrl={qrUrl} bank={bank} />
      ))}
    </View>
  );
}

type PayCardProps = {
  accountId: string;
  /** The open order, or null before one exists (the Pro screen creates it on Pay / Submit). */
  order: UpiOrder | null;
  amount: number;
  vpa: string | null;
  /** Payee name for a QR built before an order exists. */
  payee?: string | null;
  /** Uploaded QR image, used only when there's no UPI ID to build one from. */
  qrUrl: string | null;
  /** Bank account to show behind "Show bank account details", if an admin set one. */
  bank?: BankAccount | null;
  /** Creates (or reuses) the order for this amount and returns its id. Needed when `order` is null. */
  ensureOrder?: () => Promise<string>;
  /** "Pay with UPI app": shown when given. */
  onPayApp?: () => void;
  payBusy?: boolean;
  /** Called after the UTR and screenshot were accepted. */
  onSubmitted?: () => void;
  style?: StyleProp<ViewStyle>;
};

/** One payment: pay in a UPI app or by QR / UPI ID, then submit the UTR and a screenshot. */
export function UpiPayCard({ accountId, order, amount, vpa, payee, qrUrl, bank = null, ensureOrder, onPayApp, payBusy, onSubmitted, style }: PayCardProps) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [closing, setClosing] = useState(false);
  const [showBank, setShowBank] = useState(false);
  const state = order?.state ?? 'awaiting_utr';
  const canEnter = state === 'awaiting_utr' || editing;
  // QR with the UPI ID and this exact amount filled in, so scanning it needs no typing.
  const qrLink = order?.link ?? (vpa ? upiPayLink(vpa, payee || 'XN Markets', amount) : null);

  const choose = async () => {
    setError(null);
    try {
      const s = await pickScreenshot();
      if (s) setShot(s);
    } catch {
      setError('Couldn’t open your photos. Allow access in Settings and try again.');
    }
  };

  const close = async () => {
    if (!order) return;
    setClosing(true);
    try {
      const res = await convex.mutation(api.billing.dismissUpiOrder, { accountId, orderId: order.orderId });
      if (!res.ok) throw new Error(res.message);
    } catch (e) {
      setError((e as Error).message);
      setClosing(false);
    }
  };

  const submit = async () => {
    if (!shot) return;
    setBusy(true);
    setError(null);
    try {
      const orderId = order?.orderId ?? (ensureOrder ? await ensureOrder() : null);
      if (!orderId) throw new Error('Couldn’t start the payment. Try again.');
      const proof = await uploadScreenshot(accountId, shot);
      const res = await convex.mutation(api.billing.submitUtr, { accountId, orderId, utr, proof });
      if (!res.ok) throw new Error(res.message);
      setEditing(false);
      setUtr('');
      setShot(null);
      toast({ tone: 'success', title: 'Payment submitted', body: 'We’ll confirm it shortly.' });
      onSubmitted?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isCrypto = order?.method === 'crypto';
  const shownAmount = isCrypto && order?.credit ? `${order.credit} USDT` : inr(amount);

  if (state === 'review') {
    return (
      <View style={[styles.card, style]}>
        <View style={styles.head}>
          <View style={[styles.dot, { backgroundColor: colors.warn }]} />
          <Txt style={styles.title}>{isCrypto ? 'Crypto deposit under review' : 'Payment under review'}</Txt>
          <Txt style={styles.amount}>{shownAmount}</Txt>
        </View>
        <Txt v="small" color={colors.textDim} style={styles.line} numberOfLines={1} ellipsizeMode="middle">
          {isCrypto ? 'Tx' : 'Ref.'} {order?.utr} · usually confirmed within a few hours
        </Txt>
      </View>
    );
  }

  if (state === 'rejected' && !editing) {
    return (
      <View style={[styles.card, style]}>
        <View style={styles.head}>
          <View style={[styles.dot, { backgroundColor: colors.down }]} />
          <Txt style={styles.title}>{isCrypto ? 'Crypto deposit declined' : 'Payment declined'}</Txt>
          <Txt style={styles.amount}>{shownAmount}</Txt>
          <CloseButton onPress={() => void close()} disabled={closing} />
        </View>
        <Txt v="small" color={colors.textDim} style={styles.line}>
          {order?.reason ?? 'We couldn’t find this payment.'}
        </Txt>
        {/* A crypto deposit is resubmitted from the Deposit sheet with a new transaction. */}
        {isCrypto ? null : <Button title="Try again" tone="secondary" style={{ marginTop: space.md }} onPress={() => setEditing(true)} />}
      </View>
    );
  }

  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <Txt style={styles.title}>Payment</Txt>
        <Txt style={styles.amount}>{inr(amount)}</Txt>
        {order ? <CloseButton onPress={() => void close()} disabled={closing} /> : null}
      </View>

      {onPayApp ? <Button title="Pay with UPI app" icon="phone-portrait-outline" loading={payBusy} style={{ marginTop: space.lg }} onPress={onPayApp} /> : null}

      {state === 'awaiting_utr' && (qrLink || qrUrl || vpa) ? (
        <>
          {onPayApp ? <OrRule label="or scan to pay" /> : null}
          <View style={[styles.qrWrap, !onPayApp && { marginTop: space.lg }]}>
            {qrLink ? (
              <View style={styles.qrBox}>
                <QRCode value={qrLink} size={176} backgroundColor="#fff" color="#000" ecl="M" />
              </View>
            ) : qrUrl ? (
              <Image source={{ uri: qrUrl }} style={styles.qr} contentFit="contain" />
            ) : null}
            {vpa ? (
              <CopyField value={vpa} label="UPI ID" />
            ) : null}
          </View>
        </>
      ) : null}

      {state === 'awaiting_utr' && bank ? (
        <>
          <Pressable
            onPress={() => setShowBank((x) => !x)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showBank }}
            style={({ pressed }) => [styles.bankToggle, pressed && { opacity: 0.75 }]}
          >
            <Ionicons name="business-outline" size={16} color={colors.accent} />
            <Txt v="label" color={colors.accent} style={{ flex: 1 }}>
              {showBank ? 'Hide bank account details' : 'Show bank account details'}
            </Txt>
            <Ionicons name={showBank ? 'chevron-up' : 'chevron-down'} size={16} color={colors.accent} />
          </Pressable>
          {showBank ? (
            <View style={styles.bankBox}>
              <BankRow label="Account holder" value={bank.holder} />
              <BankRow label="Account number" value={bank.accountNumber} mono />
              <BankRow label="IFSC code" value={bank.ifsc} mono />
              <BankRow label="Bank" value={bank.bankName} />
              <BankRow label="Branch" value={bank.branch} last />
              <Txt v="small" color={colors.textDim} style={styles.line}>
                Transfer exactly {inr(amount)} by NEFT, IMPS or RTGS, then enter the transfer’s reference number (UTR) below. Tap a detail to copy it.
              </Txt>
            </View>
          ) : null}
        </>
      ) : null}

      {canEnter ? (
        <>
          <View style={styles.rule} />
          <TextInput
            value={utr}
            // 12 digits for UPI / IMPS; 16–22 letters and digits for a NEFT / RTGS bank transfer.
            onChangeText={(x) => setUtr(x.replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, 22))}
            keyboardType={bank ? 'default' : 'number-pad'}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={22}
            placeholder="Reference number (UTR)"
            placeholderTextColor={colors.textMute}
            style={[styles.input, utr === '' && styles.inputEmpty]}
          />
          <Pressable onPress={() => void choose()} style={({ pressed }) => [styles.shot, pressed && { opacity: 0.75 }]}>
            {shot ? <Image source={{ uri: shot.uri }} style={styles.thumb} contentFit="cover" /> : <Ionicons name="image-outline" size={18} color={colors.textDim} />}
            <Txt v="small" style={{ flex: 1, color: shot ? colors.text : colors.textDim }}>
              {shot ? 'Screenshot added' : 'Payment screenshot'}
            </Txt>
            <Txt v="label" color={colors.accent}>
              {shot ? 'Change' : 'Upload'}
            </Txt>
          </Pressable>
          {error ? (
            <Txt v="small" color={colors.down} style={styles.line}>
              {error}
            </Txt>
          ) : null}
          <Button
            title="Submit payment"
            tone={onPayApp ? 'secondary' : 'primary'}
            style={{ marginTop: space.md }}
            loading={busy}
            disabled={!UTR_RE.test(utr) || !shot}
            onPress={() => void submit()}
          />
        </>
      ) : null}
    </View>
  );
}

/** A UPI UTR (12 digits) or a NEFT / RTGS reference (16–22 letters and digits), as the server accepts. */
const UTR_RE = /^(\d{12}|[A-Z0-9]{16,22})$/;

function BankRow({ label, value, mono, last }: { label: string; value: string; mono?: boolean; last?: boolean }) {
  const { copied, copy } = useCopy(label);
  return (
    <Pressable
      onPress={() => void copy(value)}
      accessibilityRole="button"
      accessibilityLabel={`Copy ${label.toLowerCase()}`}
      style={({ pressed }) => [styles.bankRow, last && { borderBottomWidth: 0 }, pressed && { opacity: 0.75 }]}
    >
      <Txt v="small" color={colors.textDim}>
        {label}
      </Txt>
      <Txt style={[styles.bankValue, mono && { fontFamily: font.mono }]}>{value}</Txt>
      <CopyPill copied={copied} compact />
    </Pressable>
  );
}

function CloseButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityLabel="Close" style={{ marginLeft: space.md, opacity: disabled ? 0.4 : 1 }}>
      <Ionicons name="close" size={20} color={colors.textDim} />
    </Pressable>
  );
}

function OrRule({ label }: { label: string }) {
  return (
    <View style={styles.or}>
      <View style={styles.orLine} />
      <Txt v="small" color={colors.textMute} style={{ fontSize: 11.5 }}>
        {label}
      </Txt>
      <View style={styles.orLine} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  title: { flex: 1, fontFamily: font.semibold, fontSize: 15, color: colors.text },
  amount: { fontFamily: font.monoBold, fontSize: 15, color: colors.text },
  line: { marginTop: 6, lineHeight: 18 },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  qrWrap: { alignItems: 'center', marginTop: space.md },
  qr: { width: 196, height: 196, borderRadius: radius.md, backgroundColor: '#fff' },
  qrBox: { padding: 10, borderRadius: radius.md, backgroundColor: '#fff' },
  bankToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    marginTop: space.lg,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  bankBox: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.surface2 },
  bankRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  bankValue: { flex: 1, textAlign: 'right', fontFamily: font.semibold, fontSize: 13.5, color: colors.text },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginTop: space.lg },
  input: {
    height: 48,
    marginTop: space.lg,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: font.mono,
    fontSize: 16,
    letterSpacing: 1.5,
  },
  inputEmpty: { fontFamily: font.regular, fontSize: 14, letterSpacing: 0 },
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
