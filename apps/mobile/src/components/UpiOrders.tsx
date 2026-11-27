import { Ionicons } from '@expo/vector-icons';
import type { FunctionReturnType } from 'convex/server';
import { useState } from 'react';
import { Linking, StyleSheet, TextInput, View } from 'react-native';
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

/**
 * Direct UPI orders on the Pro screen: pay again in a UPI app, enter the UTR afterwards, and see
 * whether it's under review or was rejected. State comes from the server, so it survives app restarts.
 */
export function UpiOrders({ accountId, orders, vpa }: { accountId: string; orders: UpiOrder[]; vpa: string | null }) {
  if (!orders.length) return null;
  return (
    <View style={{ gap: space.sm, marginTop: space.lg }}>
      {orders.map((o) => (
        <UpiOrderCard key={o.orderId} accountId={accountId} order={o} vpa={vpa} />
      ))}
    </View>
  );
}

function UpiOrderCard({ accountId, order, vpa }: { accountId: string; order: UpiOrder; vpa: string | null }) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const canEnter = order.state === 'awaiting_utr' || editing;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr });
      if (!res.ok) throw new Error(res.message);
      setEditing(false);
      setUtr('');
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
        : `Paid ${inr(order.amount)}${vpa ? ` to ${vpa}` : ''}? Enter the 12-digit UTR from your UPI app’s success screen.`;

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
                onPress={() => void openUpi(order.link!).then((ok) => !ok && setError('Couldn’t open a UPI app. Open PhonePe, Google Pay, Paytm or BHIM once and finish setup, then try again. Or pay the amount to the UPI ID below from any UPI app and enter the UTR.'))}
              />
            ) : null}
            <Button title="Submit UTR" style={{ flex: 1 }} loading={busy} disabled={utr.length !== 12} onPress={() => void submit()} />
          </View>
        </>
      ) : order.state === 'rejected' ? (
        <Button title="Enter UTR again" tone="secondary" style={{ marginTop: space.md }} onPress={() => setEditing(true)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1 },
  code: { fontFamily: font.mono, fontSize: 12, color: colors.text },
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
