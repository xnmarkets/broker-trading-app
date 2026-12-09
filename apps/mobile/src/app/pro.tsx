import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NO_APP, openUpi, UpiPayCard } from '@/components/UpiOrders';
import { Button, IconButton, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dayLabel } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { inr, usePro } from '@/lib/pro';
import { useApp } from '@/lib/store';
import { useDebounced } from '@/lib/useDebounced';
import { colors, font, radius, space } from '@/theme';

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  { icon: 'analytics-outline', title: 'Performance analytics', body: 'Win rate, profit factor, average win and loss' },
  { icon: 'trending-up-outline', title: 'Equity curve', body: 'Closed-trade results over any period' },
  { icon: 'pie-chart-outline', title: 'Results by market', body: 'P/L and win rate per symbol and direction' },
];

/** "Pro · 12 months" → "12 months". */
const planName = (label: string) => label.replace(/^pro\s*·\s*/i, '');

export default function Pro() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const billing = useQuery(api.billing.plans);
  const pro = usePro();
  const [picked, setPicked] = useState<string | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const [coupon, setCoupon] = useState('');
  const code = useDebounced(coupon.trim().toUpperCase(), 400);
  const [error, setError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  // Default to the yearly plan when it exists (best value), else the first one listed.
  const plan = picked ?? billing?.plans.find((p) => p.id === 'year')?.id ?? billing?.plans[0]?.id ?? null;
  const selected = billing?.plans.find((p) => p.id === plan);
  const preview = useQuery(api.billing.previewCoupon, accountId && plan && code.length >= 3 && billing?.couponsEnabled ? { accountId, plan, code } : 'skip');
  const applied = preview?.ok ? preview : null;
  const payAmount = applied?.amount ?? selected?.amount;

  const proOrders = pro.upiOrders.filter((o) => o.plan !== 'funds');
  // Payments already sent (under review) or declined stay visible whatever plan is picked.
  const pending = proOrders.filter((o) => o.state !== 'awaiting_utr');
  // The unpaid order for exactly what's picked now, if there is one; otherwise the card creates it.
  const current = proOrders.find((o) => o.state === 'awaiting_utr' && o.plan === plan && o.amount === payAmount) ?? null;

  /** Creates (or reuses) the order for the picked plan; returns it, or throws with a message. */
  const ensureOrder = async () => {
    if (!accountId || !plan) throw new Error('Pick a plan first.');
    const res = await convex.action(api.billing.createUpiOrder, { accountId, plan, ...(applied ? { couponCode: applied.code } : {}) });
    if (!res.ok) throw new Error(res.message);
    return res;
  };

  const payInApp = async () => {
    setPayBusy(true);
    setError(null);
    try {
      const res = await ensureOrder();
      if (!(await openUpi(res.link))) setError(NO_APP);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 18 }}>
          XN Markets Pro
        </Txt>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }}>
        {/* Intro */}
        <View style={styles.intro}>
          <View style={styles.proMark}>
            <Txt style={styles.proMarkText}>PRO</Txt>
          </View>
          <Txt style={styles.h1}>Know what works in your trading</Txt>
          <Txt v="body" color={colors.textDim} style={{ marginTop: space.sm, lineHeight: 21 }}>
            Detailed analytics built from every trade you close.
          </Txt>
          {pro.active && pro.proUntil ? (
            <View style={styles.activeRow}>
              <Ionicons name="checkmark-circle" size={16} color={colors.up} />
              <Txt style={{ flex: 1, fontFamily: font.medium, fontSize: 13, color: colors.text }}>Active until {dayLabel(pro.proUntil)}</Txt>
              <Pressable onPress={() => router.push('/performance')} hitSlop={8}>
                <Txt v="label" color={colors.accent}>
                  Open analytics
                </Txt>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* What's included */}
        <View style={styles.group}>
          {FEATURES.map((f, i) => (
            <View key={f.title} style={[styles.feature, i > 0 && styles.divider]}>
              <Ionicons name={f.icon} size={18} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Txt style={styles.featureTitle}>{f.title}</Txt>
                <Txt v="small" color={colors.textDim} style={{ marginTop: 2 }}>
                  {f.body}
                </Txt>
              </View>
            </View>
          ))}
        </View>

        {billing === undefined ? null : !billing.enabled || !billing.upi ? (
          <View style={[styles.group, styles.notice]}>
            <Txt v="small" color={colors.textDim}>
              Payments aren’t available right now. Please try again later.
            </Txt>
          </View>
        ) : (
          <>
            {/* Plans */}
            <Txt style={styles.section}>{pro.active ? 'Extend your plan' : 'Choose a plan'}</Txt>
            <View style={styles.plans}>
              {billing.plans.map((p) => {
                const on = p.id === plan;
                const months = Math.round(p.days / 30.4);
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPicked(p.id);
                      setError(null);
                    }}
                    style={[styles.plan, on && styles.planOn]}>
                    <View style={styles.planTop}>
                      <Txt style={styles.planName}>{planName(p.label)}</Txt>
                      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? colors.accent : colors.textFaint} />
                    </View>
                    <Txt style={styles.planPrice}>{inr(p.amount)}</Txt>
                    <Txt v="small" color={colors.textDim} style={{ marginTop: 2 }}>
                      {months >= 2 ? `${inr(Math.round(p.amount / months / 100) * 100)} / month` : 'One-time'}
                    </Txt>
                    {p.badge ? (
                      <View style={styles.badge}>
                        <Txt style={styles.badgeText}>{p.badge}</Txt>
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
                      {preview.ok ? `${preview.code} applied · ${inr(preview.discount)} off` : preview.message}
                    </Txt>
                  ) : null}
                </View>
              ) : (
                <Pressable onPress={() => setCouponOpen(true)} hitSlop={8} style={{ marginTop: space.md, alignSelf: 'flex-start' }}>
                  <Txt v="label" color={colors.accent}>
                    Have a coupon?
                  </Txt>
                </Pressable>
              )
            ) : null}

            {/* Payments already sent, or declined */}
            {accountId && pending.length ? (
              <View style={{ gap: space.sm, marginTop: space.xl }}>
                {pending.map((o) => (
                  <UpiPayCard key={o.orderId} accountId={accountId} order={o} amount={o.amount} vpa={billing.upi?.vpa ?? null} qrUrl={billing.upi?.qrUrl ?? null} bank={billing.upi?.bank ?? null} />
                ))}
              </View>
            ) : null}

            {/* Pay for the picked plan */}
            {accountId && selected && payAmount !== undefined ? (
              <>
                <UpiPayCard
                  style={{ marginTop: space.xl }}
                  // A new card per plan and price, so a half-filled form never carries over.
                  key={`${plan}-${payAmount}`}
                  accountId={accountId}
                  order={current}
                  amount={payAmount}
                  vpa={billing.upi.vpa}
                  payee={billing.upi.payee}
                  qrUrl={billing.upi.qrUrl}
                  bank={billing.upi.bank}
                  ensureOrder={async () => (await ensureOrder()).orderId}
                  onPayApp={() => void payInApp()}
                  payBusy={payBusy}
                />
                {error ? (
                  <Txt v="small" color={colors.down} style={{ marginTop: space.sm, lineHeight: 17 }}>
                    {error}
                  </Txt>
                ) : null}
              </>
            ) : null}
          </>
        )}

        <Txt v="small" color={colors.textMute} style={styles.footnote}>
          One-time payment · No auto-renewal · Unlocks app features only
        </Txt>

        {pro.receipts.length ? (
          <>
            <Txt style={styles.section}>Receipts</Txt>
            <View style={styles.group}>
              {pro.receipts.map((r, i) => (
                <View key={r.id} style={[styles.receipt, i > 0 && styles.divider]}>
                  <View style={{ flex: 1 }}>
                    <Txt style={styles.featureTitle}>
                      {planName(billing?.plans.find((p) => p.id === r.plan)?.label ?? (r.plan === 'year' ? '12 months' : r.plan === 'month' ? '1 month' : r.plan))}
                    </Txt>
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

        {pro.active ? <Button title="Open analytics" tone="secondary" icon="analytics-outline" style={{ marginTop: space.xl }} onPress={() => router.push('/performance')} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  intro: { paddingTop: space.md, paddingBottom: space.xl },
  proMark: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    height: 22,
    justifyContent: 'center',
    borderRadius: 6,
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(138,123,255,0.4)',
  },
  proMarkText: { fontFamily: font.bold, fontSize: 11, letterSpacing: 1.2, color: colors.accent },
  h1: { fontFamily: font.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.6, color: colors.text, marginTop: space.md },
  activeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.lg,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.upDim,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  notice: { padding: space.lg, marginTop: space.xl },
  feature: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14 },
  featureTitle: { fontFamily: font.semibold, fontSize: 14.5, color: colors.text },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  section: { fontFamily: font.semibold, fontSize: 13, letterSpacing: 0.3, color: colors.textDim, marginTop: space.xxl, marginBottom: space.sm },
  plans: { flexDirection: 'row', gap: space.sm },
  plan: {
    flex: 1,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  planOn: { borderColor: colors.accent, backgroundColor: 'rgba(138,123,255,0.07)' },
  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  planName: { fontFamily: font.medium, fontSize: 13.5, color: colors.textDim },
  planPrice: { fontFamily: font.bold, fontSize: 24, letterSpacing: -0.5, color: colors.text, marginTop: space.md },
  badge: { alignSelf: 'flex-start', marginTop: space.md, paddingHorizontal: 8, height: 22, justifyContent: 'center', borderRadius: 6, backgroundColor: colors.upDim },
  badgeText: { fontFamily: font.semibold, fontSize: 11, color: colors.up },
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
  footnote: { marginTop: space.xl, fontSize: 11.5, textAlign: 'center' },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12 },
});
