import { Ionicons } from '@expo/vector-icons';
import type { FunctionReturnType } from 'convex/server';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Button, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { inr } from '@/lib/pro';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

export type UpiOrder = FunctionReturnType<typeof api.billing.status>['upiOrders'][number];

/** Opens the phone's UPI app chooser for a upi://pay link. False when no UPI app handles it. */
export async function openUpi(link: string): Promise<boolean> {
  try {
    await Linking.openURL(link);
    return true;
  } catch {
    return false;
  }
}

export const NO_APP =
  'Couldn’t open a UPI app. Open PhonePe, Google Pay, Paytm or BHIM once and finish setting up UPI (link your bank), then try again. Or pay the amount to the UPI ID shown here from any UPI app and enter the UTR.';

type Shot = { uri: string; mimeType: string };

/** Lets the user pick the payment's success screenshot from their gallery. */
async function pickScreenshot(): Promise<Shot | null> {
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
async function uploadScreenshot(accountId: string, shot: Shot): Promise<Id<'_storage'>> {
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
 * Direct UPI orders on the Pro screen: pay again in a UPI app, enter the UTR afterwards, and see
 * whether it's under review or was rejected. State comes from the server, so it survives app restarts.
 */
export function UpiOrders({ accountId, orders, vpa, qrUrl = null }: { accountId: string; orders: UpiOrder[]; vpa: string | null; qrUrl?: string | null }) {
  if (!orders.length) return null;
  return (
    <View style={{ gap: space.sm, marginTop: space.lg }}>
      {orders.map((o) => (
        <UpiOrderCard key={o.orderId} accountId={accountId} order={o} vpa={vpa} qrUrl={qrUrl} />
      ))}
    </View>
  );
}

function UpiOrderCard({ accountId, order, vpa, qrUrl }: { accountId: string; order: UpiOrder; vpa: string | null; qrUrl: string | null }) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const canEnter = order.state === 'awaiting_utr' || editing;

  const choose = async () => {
    setError(null);
    try {
      const s = await pickScreenshot();
      if (s) setShot(s);
    } catch {
      setError('Couldn’t open your photos. Allow access in Settings and try again.');
    }
  };

  const submit = async () => {
    if (!shot) return;
    setBusy(true);
    setError(null);
    try {
      const proof = await uploadScreenshot(accountId, shot);
      const res = await convex.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr, proof });
      if (!res.ok) throw new Error(res.message);
      setEditing(false);
      setUtr('');
      setShot(null);
      toast({
        tone: 'success',
        title: 'Payment submitted',
        body: `${order.plan === 'funds' ? 'Funds are credited' : 'Pro activates'} once we confirm it, usually within a few hours.`,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tone = order.state === 'rejected' ? colors.down : order.state === 'review' ? colors.warn : colors.accent;
  const title =
    order.state === 'review'
      ? 'Payment under review'
      : order.state === 'rejected'
        ? 'Payment not confirmed'
        : order.plan === 'funds'
          ? 'Finish your UPI deposit'
          : 'Finish your UPI payment';
  const body =
    order.state === 'review'
      ? `UTR ${order.utr}. ${order.plan === 'funds' ? 'Your funds are credited' : 'Pro activates'} as soon as we confirm it.`
      : order.state === 'rejected'
        ? `${order.reason ?? 'We couldn’t find this payment.'} Check the UTR and send it again, or contact support.`
        : `After paying ${inr(order.amount)}, enter the 12-digit UTR and add a screenshot of your UPI app’s success screen.`;

  return (
    <View style={[styles.card, { borderColor: tone }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={order.state === 'review' ? 'time-outline' : order.state === 'rejected' ? 'alert-circle-outline' : 'phone-portrait-outline'} size={17} color={tone} />
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text, flex: 1 }}>{title}</Txt>
        <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.text }}>{inr(order.amount)}</Txt>
      </View>
      <Txt v="small" color={colors.textDim} style={{ marginTop: 6, lineHeight: 18 }}>
        {body}
      </Txt>
      {qrUrl && order.state === 'awaiting_utr' ? (
        <View style={styles.qrWrap}>
          <Image source={{ uri: qrUrl }} style={styles.qr} contentFit="contain" />
          <Txt v="small" color={colors.textDim} style={{ marginTop: 6, textAlign: 'center', fontSize: 11.5 }}>
            Scan from another phone, or screenshot it and use “Scan from gallery” in your UPI app. Pay exactly {inr(order.amount)}.
          </Txt>
        </View>
      ) : null}
      {vpa && canEnter ? (
        <Txt v="small" selectable style={{ marginTop: 6, fontSize: 12 }}>
          UPI ID <Txt style={styles.code}>{vpa}</Txt>
        </Txt>
      ) : null}
      <Txt v="small" selectable style={{ marginTop: 4, fontSize: 11.5 }}>
        Reference <Txt style={styles.code}>{order.orderId}</Txt>
      </Txt>

      {canEnter ? (
        <>
          <TextInput
            value={utr}
            onChangeText={(x) => setUtr(x.replace(/\D/g, '').slice(0, 12))}
            keyboardType="number-pad"
            maxLength={12}
            placeholder="12-digit UTR"
            placeholderTextColor={colors.textMute}
            style={styles.input}
          />
          <Pressable onPress={() => void choose()} style={({ pressed }) => [styles.shot, pressed && { opacity: 0.75 }]}>
            {shot ? (
              <>
                <Image source={{ uri: shot.uri }} style={styles.thumb} contentFit="cover" />
                <Txt v="small" style={{ flex: 1, color: colors.text }}>
                  Screenshot added
                </Txt>
                <Txt v="label" color={colors.accent}>
                  Change
                </Txt>
              </>
            ) : (
              <>
                <Ionicons name="image-outline" size={18} color={colors.accent} />
                <Txt v="small" style={{ flex: 1, color: colors.text }}>
                  Add payment screenshot
                </Txt>
                <Ionicons name="add" size={18} color={colors.accent} />
              </>
            )}
          </Pressable>
          {error ? (
            <Txt v="small" color={colors.down} style={{ marginTop: 6, lineHeight: 17 }}>
              {error}
            </Txt>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            {order.link ? (
              <Button
                title="Open UPI app"
                tone="secondary"
                style={{ flex: 1 }}
                onPress={() => void openUpi(order.link!).then((ok) => !ok && setError(NO_APP))}
              />
            ) : null}
            <Button title="Submit" style={{ flex: 1 }} loading={busy} disabled={utr.length !== 12 || !shot} onPress={() => void submit()} />
          </View>
        </>
      ) : order.state === 'rejected' ? (
        <Button title="Send UTR and screenshot again" tone="secondary" style={{ marginTop: space.md }} onPress={() => setEditing(true)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1 },
  code: { fontFamily: font.mono, fontSize: 12, color: colors.text },
  shot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
  qrWrap: { alignItems: 'center', marginTop: space.md },
  qr: { width: 200, height: 200, borderRadius: radius.md, backgroundColor: '#fff' },
  thumb: { width: 34, height: 48, borderRadius: 6, backgroundColor: colors.surface2 },
  input: {
    height: 46,
    marginTop: space.md,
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
});
