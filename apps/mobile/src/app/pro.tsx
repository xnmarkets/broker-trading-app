import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RazorpayCheckout, type CheckoutOrder, type CheckoutResult } from '@/components/RazorpayCheckout';
import { openUpi, UpiOrders } from '@/components/UpiOrders';
import { Button, IconButton, Tag, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dayLabel } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { inr, usePro } from '@/lib/pro';
import { useApp } from '@/lib/store';
import { useDebounced } from '@/lib/useDebounced';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

type PlanId = string;

const BENEFITS: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  { icon: 'analytics-outline', title: 'Performance analytics', body: 'Win rate, profit factor, average win and loss, best and worst trades.' },
  { icon: 'trending-up-outline', title: 'Equity curve', body: 'Your closed-trade results over time, for any period.' },
  { icon: 'pie-chart-outline', title: 'Results by market', body: 'Net P/L and win rate per symbol and per direction, so you see where your edge is.' },
];

const PAY_ERROR = 'Couldn’t start the payment';

export default function Pro() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const billing = useQuery(api.billing.plans);
  const pro = usePro();
  const [picked, setPicked] = useState<PlanId | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const [coupon, setCoupon] = useState('');
  const code = useDebounced(coupon.trim().toUpperCase(), 400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [upiBusy, setUpiBusy] = useState(false);

  // Pick up payments that went through while the app was closed or the checkout was interrupted.
  const sync = () => {
    if (accountId) void convex.action(api.billing.sync, { accountId }).catch(() => {});
  };
  useEffect(sync, [accountId]);

  // Default to the yearly plan when it exists (best value), else the first one listed.
  const plan = picked ?? billing?.plans.find((p) => p.id === 'year')?.id ?? billing?.plans[0]?.id ?? null;
  const selected = billing?.plans.find((p) => p.id === plan);
  const preview = useQuery(api.billing.previewCoupon, accountId && plan && code.length >= 3 && billing?.couponsEnabled ? { accountId, plan, code } : 'skip');
  const applied = preview?.ok ? preview : null;
  const payAmount = applied?.amount ?? selected?.amount;

  const pay = async () => {
    if (!accountId || !selected || !plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await convex.action(api.billing.createOrder, { accountId, plan, ...(applied ? { couponCode: applied.code } : {}) });
      if (!res.ok) throw new Error(res.message);
      setOrder(res);
    } catch (e) {
      setError((e as Error).message || PAY_ERROR);
    } finally {
      setBusy(false);
    }
  };

  // Direct UPI: create the order, then hand off to the phone's UPI app. The user comes back and
  // enters the UTR in the card that appears below (it's driven by billing.status).
  const payUpi = async () => {
    if (!accountId || !selected || !plan) return;
    setUpiBusy(true);
    setError(null);
    try {
      const res = await convex.action(api.billing.createUpiOrder, { accountId, plan, ...(applied ? { couponCode: applied.code } : {}) });
      if (!res.ok) throw new Error(res.message);
      if (!(await openUpi(res.link))) setError('No UPI app found on this phone. Install PhonePe, Google Pay, Paytm or BHIM and try again.');
    } catch (e) {
      setError((e as Error).message || PAY_ERROR);
    } finally {
      setUpiBusy(false);
    }
  };

  const onResult = (r: CheckoutResult) => {
    setOrder(null);
    if (r.status === 'paid') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: 'XN Markets Pro is active', body: 'Performance analytics are unlocked.' });
    } else if (r.status === 'pending') {
      toast({ tone: 'warn', title: 'Payment processing', body: r.message });
      sync();
    } else if (r.status === 'dismissed') {
      sync();
    } else {
      setError(r.message);
    }
  };

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 20 }}>
          XN Markets Pro
        </Txt>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }}>
        <LinearGradient colors={['#2B2370', '#17133A', '#0F0E1E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.glow} />
          <View style={styles.badge}>
            <Ionicons name="sparkles" size={20} color="#fff" />
          </View>
          <Txt style={styles.heroTitle}>Train like a pro.</Txt>
          <Txt v="body" color="rgba(237,240,245,0.72)" style={{ marginTop: space.sm, lineHeight: 21 }}>
            See what works in your trading with analytics built from every trade you close.
          </Txt>
          {pro.active && pro.proUntil ? (
            <View style={styles.activePill}>
              <Ionicons name="checkmark-circle" size={15} color={colors.up} />
              <Txt style={{ fontFamily: font.semibold, fontSize: 12.5, color: colors.up }}>Active until {dayLabel(pro.proUntil)}</Txt>
            </View>
          ) : null}
        </LinearGradient>

        <View style={{ gap: space.lg, marginTop: space.xl }}>
          {BENEFITS.map((b) => (
            <View key={b.title} style={{ flexDirection: 'row', gap: space.md }}>
              <View style={styles.benefitIcon}>
                <Ionicons name={b.icon} size={18} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }}>{b.title}</Txt>
                <Txt v="small" color={colors.textDim} style={{ marginTop: 3, lineHeight: 18, fontSize: 13 }}>
                  {b.body}
                </Txt>
              </View>
            </View>
          ))}
        </View>

        {pro.active ? (
          <Button title="Open performance" icon="analytics" size="lg" style={{ marginTop: space.xxl }} onPress={() => router.push('/performance')} />
        ) : null}

        <Txt v="caption" style={{ marginTop: space.xxl, marginBottom: space.sm, marginLeft: 4 }}>
          {pro.active ? 'Extend Pro' : 'Choose a plan'}
        </Txt>
        {billing === undefined ? null : !billing.enabled ? (
          <View style={styles.note}>
            <Ionicons name="construct-outline" size={16} color={colors.textDim} />
            <Txt v="small" color={colors.textDim} style={{ flex: 1, lineHeight: 17 }}>
              Payments aren’t available right now. Please try again later.
            </Txt>
          </View>
        ) : (
          <>
            <View style={{ gap: space.sm }}>
              {billing.plans.map((p) => {
                const on = p.id === plan;
                const months = Math.round(p.days / 30.4);
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPicked(p.id);
                    }}
                    style={[styles.plan, on && styles.planOn]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                      <View style={[styles.radio, on && { borderColor: colors.accent }]}>{on ? <View style={styles.radioDot} /> : null}</View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                          <Txt style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }}>{p.label}</Txt>
                          {p.badge ? <Tag label={p.badge} tone="up" /> : null}
                        </View>
                        <Txt v="small" style={{ marginTop: 3 }}>
                          {months >= 2 ? `${inr(Math.round(p.amount / months / 100) * 100)} a month, billed once` : 'Billed once, no auto-renewal'}
                        </Txt>
                      </View>
                      <Txt style={{ fontFamily: font.monoBold, fontSize: 17, color: colors.text }}>{inr(p.amount)}</Txt>
                    </View>
                    {on && p.featureBullets.length ? (
                      <View style={{ marginTop: space.md, marginLeft: 32, gap: 6 }}>
                        {p.featureBullets.map((b) => (
                          <View key={b} style={{ flexDirection: 'row', gap: 8 }}>
                            <Ionicons name="checkmark" size={14} color={colors.up} style={{ marginTop: 2 }} />
                            <Txt v="small" color={colors.textDim} style={{ flex: 1, lineHeight: 18 }}>
                              {b}
                            </Txt>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {billing.couponsEnabled ? (
              couponOpen ? (
                <View style={{ marginTop: space.md }}>
                  <TextInput
                    value={coupon}
                    onChangeText={setCoupon}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={20}
                    placeholder="Coupon code"
                    placeholderTextColor={colors.textMute}
                    style={styles.coupon}
                  />
                  {code.length >= 3 && preview ? (
                    <Txt v="small" color={preview.ok ? colors.up : colors.down} style={{ marginTop: 6, marginLeft: 4 }}>
                      {preview.ok ? `${preview.code} applied: ${inr(preview.discount)} off` : preview.message}
                    </Txt>
                  ) : null}
                </View>
              ) : (
                <Pressable onPress={() => setCouponOpen(true)} hitSlop={8} style={{ marginTop: space.md, alignSelf: 'flex-start', marginLeft: 4 }}>
                  <Txt v="label" color={colors.accent}>
                    Have a coupon?
                  </Txt>
                </Pressable>
              )
            ) : null}

            {accountId ? <UpiOrders accountId={accountId} orders={pro.upiOrders} vpa={billing.upi?.vpa ?? null} /> : null}

            {billing.testMode && billing.razorpay ? (
              <View style={[styles.note, { backgroundColor: colors.warnDim, marginTop: space.md }]}>
                <Ionicons name="flask-outline" size={16} color={colors.warn} />
                <Txt v="small" color={colors.text} style={{ flex: 1, lineHeight: 17, fontSize: 12 }}>
                  Test mode: no real money moves. Pay with UPI ID <Txt style={styles.code}>success@razorpay</Txt> or card{' '}
                  <Txt style={styles.code}>{'4111\u00A01111\u00A01111\u00A01111'}</Txt> (any future expiry, any CVV).
                </Txt>
              </View>
            ) : null}

            {error ? (
              <Txt v="small" color={colors.down} style={{ marginTop: space.md, lineHeight: 17 }}>
                {error}
              </Txt>
            ) : null}

            {billing.upi ? (
              <Button
                title={selected && payAmount !== undefined ? `${pro.active ? 'Extend' : 'Pay'} ${inr(payAmount)} with UPI` : 'Pay with UPI'}
                icon="phone-portrait"
                size="lg"
                loading={upiBusy}
                disabled={!selected || !accountId || busy}
                style={{ marginTop: space.lg }}
                onPress={() => void payUpi()}
              />
            ) : null}
            {billing.razorpay ? (
              <Button
                title={billing.upi ? 'Pay with card or other method' : selected && payAmount !== undefined ? `${pro.active ? 'Extend' : 'Pay'} ${inr(payAmount)} with Razorpay` : 'Pay with Razorpay'}
                icon="lock-closed"
                size="lg"
                tone={billing.upi ? 'secondary' : 'primary'}
                loading={busy}
                disabled={!selected || !accountId || upiBusy}
                style={{ marginTop: billing.upi ? space.sm : space.lg }}
                onPress={() => void pay()}
              />
            ) : null}
            {billing.upi ? (
              <Txt v="small" style={{ marginTop: space.sm, fontSize: 11.5, lineHeight: 16, textAlign: 'center' }}>
                Opens PhonePe, Google Pay, Paytm or any UPI app. Pay to {billing.upi.vpa}, then come back and enter the UTR.
              </Txt>
            ) : null}
          </>
        )}

        <Txt v="small" style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16, textAlign: 'center' }}>
          Pro unlocks app features only and doesn’t add funds to your balance.{billing?.razorpay ? ' Card payments are processed by Razorpay.' : ''}
        </Txt>

        {pro.receipts.length ? (
          <>
            <Txt v="caption" style={{ marginTop: space.xxl, marginBottom: space.sm, marginLeft: 4 }}>
              Receipts
            </Txt>
            <View style={styles.group}>
              {pro.receipts.map((r, i) => (
                <View key={r.id} style={[styles.receipt, i > 0 && styles.receiptBorder]}>
                  <View style={{ flex: 1 }}>
                    <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>Pro · {billing?.plans.find((p) => p.id === r.plan)?.label ?? (r.plan === 'year' ? '12 months' : r.plan === 'month' ? '1 month' : r.plan)}</Txt>
                    <Txt v="small" numberOfLines={1} style={{ marginTop: 2, fontSize: 11.5 }}>
                      {dayLabel(r.paidAt)}
                      {r.method ? ` · ${r.method.toUpperCase()}` : ''}
                      {r.paymentId ? ` · ${r.paymentId}` : ''}
                    </Txt>
                  </View>
                  <Txt style={{ fontFamily: font.mono, fontSize: 14, color: colors.text }}>{inr(r.amount)}</Txt>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <RazorpayCheckout order={order} onResult={onResult} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  hero: {
    borderRadius: radius.xl,
    padding: space.xl,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(138,123,255,0.35)',
    marginTop: space.xs,
  },
  glow: { position: 'absolute', top: -90, right: -70, width: 240, height: 240, borderRadius: 120, backgroundColor: 'rgba(138,123,255,0.22)' },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.accentStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontFamily: font.bold, fontSize: 28, lineHeight: 33, letterSpacing: -0.9, color: colors.text, marginTop: space.lg },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: space.lg,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(34,211,154,0.14)',
  },
  benefitIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: colors.accentDim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plan: {
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  planOn: { borderColor: colors.accent, backgroundColor: 'rgba(138,123,255,0.08)' },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
  },
  code: { fontFamily: font.mono, fontSize: 12, color: colors.text },
  coupon: {
    height: 46,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: font.mono,
    fontSize: 15,
    letterSpacing: 1,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12 },
  receiptBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
