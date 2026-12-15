import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from 'convex/react';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO, dec, minDepositFor, pointsToPrice, priceToPips, type AccountType } from '@protrade/shared';
import { Button, IconButton, Tag, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { goBack } from '@/lib/nav';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** The reference symbol for "spread from" and "commission from" on the cards. */
const REF = 'EURUSD';

/**
 * Choose Account Type: Standard, Zero Spread or Raw Spread. Shown once after sign-up (`?first=1`)
 * and from Settings. Switching needs no open positions or pending orders.
 */
export default function AccountTypeScreen() {
  const insets = useSafeAreaInsets();
  const { first } = useLocalSearchParams<{ first?: string }>();
  const accountId = useApp((s) => s.accountId);
  const account = useApp((s) => s.account);
  const ref = useApp((s) => s.specs[REF]);
  const current = account?.accountType ?? null;
  const [picked, setPicked] = useState<AccountType>(current ?? 'zero');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (account?.positions.length ?? 0) + (account?.orders.length ?? 0);
  // An admin can set this client's own minimums; until they load, show the defaults.
  const limits = useQuery(api.billing.depositInfo, accountId ? { accountId } : {});
  const minFor = (t: AccountType) => String(limits?.tradingMinUsd?.[t] ?? minDepositFor(t));

  const choose = async (type: AccountType) => {
    if (!accountId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.accounts.setAccountType, { accountId, type });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: `${ACCOUNT_TYPE_INFO[type].name} account selected` });
      goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const spreadFrom = (t: AccountType) => (ref ? `${priceToPips(pointsToPrice(Math.max(0, ref.pricing[t].spreadPoints), ref), ref)} pips` : ACCOUNT_TYPE_INFO[t].spreadFrom);
  const commission = (t: AccountType) => {
    const c = ref ? Number(ref.pricing[t].commissionPerSide) : 0;
    return c > 0 ? `$${c.toFixed(2)} / lot per side` : 'No commission';
  };

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        {first ? <View style={{ width: 8 }} /> : <IconButton name="chevron-back" onPress={goBack} />}
        <Txt v="title" style={{ fontSize: 20 }}>
          Choose account type
        </Txt>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }}>
        <Txt v="body" color={colors.textDim} style={{ lineHeight: 21 }}>
          Each type prices trades differently. All three use market execution with no requotes.
        </Txt>

        {ACCOUNT_TYPES.map((t) => {
          const info = ACCOUNT_TYPE_INFO[t];
          const active = picked === t;
          return (
            <Pressable
              key={t}
              onPress={() => {
                void Haptics.selectionAsync();
                setPicked(t);
              }}
              style={[styles.card, active && styles.cardActive]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Txt style={{ fontFamily: font.bold, fontSize: 17, color: colors.text, flex: 1 }}>{info.name}</Txt>
                {t === current ? <Tag label="Current" tone="up" /> : t === 'zero' ? <Tag label="Popular" tone="accent" /> : null}
                <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? colors.accent : colors.textMute} />
              </View>
              <View style={styles.stats}>
                <Stat label="Spread from" value={spreadFrom(t)} />
                <Stat label="Commission" value={commission(t)} />
              </View>
              <View style={styles.stats}>
                <Stat label="Execution" value={info.execution} />
                <Stat label="Suitable for" value={info.suitableFor} />
              </View>
              {dec(minFor(t)).gt(0) ? (
                <View style={styles.stats}>
                  <Stat label="Min. deposit" value={`$${Number(minFor(t)).toLocaleString('en-US')}`} />
                  <View style={{ flex: 1 }} />
                </View>
              ) : null}
            </Pressable>
          );
        })}

        <Txt v="small" style={{ marginTop: space.lg, fontSize: 11.5, lineHeight: 16 }}>
          Spreads float with the market and widen around high-impact news and the daily rollover. Commission is charged per lot when a trade opens and again
          when it closes. Pricing for {REF} shown; gold, oil and other symbols have their own rates (tap ⓘ on any symbol). Zero Spread and Raw Spread are funded
          accounts: each deposit must be at least ${Number(minFor('zero')).toLocaleString('en-US')} into Zero and{' '}
          ${Number(minFor('raw')).toLocaleString('en-US')} into Raw.
        </Txt>
        {open > 0 && picked !== current ? (
          <Txt v="small" color={colors.warn} style={{ marginTop: space.md }}>
            Close your {open} open position{open === 1 ? '' : 's'} and pending order{open === 1 ? '' : 's'} before switching account type.
          </Txt>
        ) : null}
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}

        <Button
          title={picked === current ? `Keep ${ACCOUNT_TYPE_INFO[picked].name}` : `Select ${ACCOUNT_TYPE_INFO[picked].name}`}
          size="lg"
          style={{ marginTop: space.xl }}
          loading={busy}
          disabled={open > 0 && picked !== current}
          onPress={() => (picked === current ? goBack() : void choose(picked))}
        />
        {first && current === null && picked !== 'standard' ? (
          <Button title="Continue with Standard" tone="ghost" style={{ marginTop: space.sm }} onPress={() => void choose('standard')} />
        ) : null}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Txt v="caption" style={{ fontSize: 10.5 }}>
        {label}
      </Txt>
      <Txt style={{ fontFamily: font.semibold, fontSize: 13.5, color: colors.text, marginTop: 3 }}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  card: {
    marginTop: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  stats: { flexDirection: 'row', gap: space.md, marginTop: space.md },
});
