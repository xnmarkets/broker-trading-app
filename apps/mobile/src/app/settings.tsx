import { useClerk, useUser } from '@clerk/expo';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { useQuery } from 'convex/react';
import { useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '@/lib/nav';
import { LWC_VERSION } from '@/chart/lwc.generated';
import { Chip, IconButton, Txt } from '@/components/ui';
import { CONVEX_URL, api, convex } from '@/lib/convex';
import { dateTime, dayLabel } from '@/lib/format';
import { SIMULATOR_NOTICE, SIMULATOR_NOTICE_TITLE } from '@/lib/legal';
import { usePro } from '@/lib/pro';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** Shown until the account loads; the admin sets the real options in App settings. */
const LEVERAGES = [10, 30, 50, 100, 200, 500];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.xxl }}>
      <Txt v="caption" style={{ marginBottom: space.sm, marginLeft: 4 }}>
        {title}
      </Txt>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

function Item({ label, value, right, onPress, last }: { label: string; value?: string; right?: ReactNode; onPress?: () => void; last?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.item, !last && styles.itemBorder, pressed && onPress && { backgroundColor: colors.surface2 }]}>
      <Txt v="bodyMed" style={{ flex: 1, fontSize: 14.5 }}>
        {label}
      </Txt>
      {value ? (
        <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.textDim }} numberOfLines={1}>
          {value}
        </Txt>
      ) : null}
      {right}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.textMute} style={{ marginLeft: 6 }} /> : null}
    </Pressable>
  );
}

export default function Settings() {
  const insets = useSafeAreaInsets();
  const account = useApp((s) => s.account);
  const accountId = useApp((s) => s.accountId);
  const status = useApp((s) => s.status);
  const conn = useApp((s) => s.conn);
  const { signOut } = useClerk();
  const { user } = useUser();
  const phone = user?.primaryPhoneNumber?.phoneNumber ?? null;
  const [signingOut, setSigningOut] = useState(false);
  const pro = usePro();
  const cfg = useQuery(api.config.public);
  const acct = useQuery(api.accounts.get, accountId ? { accountId } : 'skip');
  const leverages = acct?.leverageOptions ?? LEVERAGES;
  const [lev, setLev] = useState<number | null>(null);

  const changeLeverage = async (l: number) => {
    if (!accountId || l === account?.leverage) return;
    setLev(l);
    try {
      const res = await convex.mutation(api.accounts.setLeverage, { accountId, leverage: l });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: `Leverage set to 1:${l}`, body: 'Applies to new positions.' });
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t change leverage', body: (e as Error).message });
    } finally {
      setLev(null);
    }
  };

  const isAllTick = status?.provider === 'alltick';
  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 20 }}>
          Settings
        </Txt>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }} keyboardShouldPersistTaps="handled">
        <Section title="Signed in">
          <Item label="Phone number" value={phone ?? '—'} />
          <Item
            label={signingOut ? 'Signing out…' : 'Sign out'}
            onPress={
              signingOut
                ? undefined
                : () => {
                    setSigningOut(true);
                    void signOut().catch((e: unknown) => {
                      setSigningOut(false);
                      toast({ tone: 'error', title: 'Couldn’t sign out', body: (e as Error).message });
                    });
                  }
            }
            last
          />
        </Section>

        <Section title="XN Markets Pro">
          <Item
            label="Status"
            right={
              <Txt style={{ fontFamily: font.mono, fontSize: 13, color: pro.active ? colors.up : colors.textDim }}>
                {pro.loading ? '…' : pro.active && pro.proUntil ? `Active · until ${dayLabel(pro.proUntil)}` : 'Not active'}
              </Txt>
            }
          />
          <Item label="Performance analytics" onPress={() => router.push(pro.active ? '/performance' : '/pro')} />
          <Item label={pro.active ? 'Extend Pro & receipts' : 'See plans'} onPress={() => router.push('/pro')} last />
        </Section>

        <Section title="Help">
          <Item label="Help & feedback" onPress={() => router.push('/support')} last />
        </Section>

        <Section title="Demo account">
          <Item label="Account number" value={account ? `#${account.number}` : '—'} />
          <Item label="Currency" value="USD" />
          <Item label="Margin call / stop out" value={account ? `${account.marginCallLevel}% / ${account.stopOutLevel}%` : '—'} />
          <Item label="Opened" value={account ? dateTime(account.createdAt) : '—'} last />
        </Section>

        <View style={{ marginTop: space.xl }}>
          <Txt v="caption" style={{ marginBottom: space.sm, marginLeft: 4 }}>
            Leverage
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {leverages.map((l) => (
              <Chip key={l} label={lev === l ? '…' : `1:${l}`} active={account?.leverage === l} onPress={() => void changeLeverage(l)} />
            ))}
          </View>
          <Txt v="small" style={{ marginTop: space.sm, marginLeft: 4, fontSize: 11.5, lineHeight: 16 }}>
            Symbols cap leverage (metals 1:200, silver 1:100, crypto 1:20). Higher leverage means less margin — and faster
            stop-outs.
          </Txt>
        </View>

        <Section title="Market data">
          <Item label="Source" value={isAllTick ? 'AllTick' : 'Simulated feed'} />
          <Item
            label="Live stream"
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: conn === 'online' && status?.connected ? colors.up : colors.down }} />
                <Txt style={{ fontFamily: font.mono, fontSize: 13, color: colors.textDim }}>
                  {conn === 'online' ? (status?.connected ? 'Connected' : 'Provider down') : 'Offline'}
                </Txt>
              </View>
            }
          />
          {isAllTick ? (
            <>
              <Item label="Plan" value={status!.plan} />
              <Item label="Streaming" value={`${status!.liveSymbols.length} / ${status!.maxLiveSymbols ?? '∞'} symbols`} />
              <Item label="API calls today" value={`${status!.restCallsToday ?? 0} / ${status!.restDailyLimit ?? '∞'}`} />
            </>
          ) : null}
          <Item
            label={isAllTick ? 'Data sourced by AllTick' : 'Get real prices from AllTick'}
            onPress={() => void Linking.openURL('https://alltick.co')}
            last
          />
        </Section>
        {status?.liveSymbols.length ? (
          <Txt v="small" style={{ marginTop: space.sm, marginLeft: 4, fontSize: 11.5 }}>
            Streaming now: {status.liveSymbols.join(', ')}
          </Txt>
        ) : null}

        {status?.provider === 'mock' ? (
          <Section title="Testing">
            <Item
              label="Simulate price-feed outage"
              right={
                <Switch
                  value={status.outage}
                  onValueChange={(on) => {
                    void convex.mutation(api.market.setOutage, { on }).then(() =>
                      toast({ tone: on ? 'warn' : 'info', title: on ? 'Feed outage on' : 'Feed restored', body: on ? 'Symbols go stale after ~20 s.' : undefined }),
                    );
                  }}
                  trackColor={{ false: colors.surface3, true: colors.warn }}
                  thumbColor="#fff"
                />
              }
              last
            />
          </Section>
        ) : null}

        <Section title="Backend">
          <Item label="Convex" value={CONVEX_URL.replace(/^https:\/\//, '').replace('.convex.cloud', '')} />
          <Item label="Realtime connection" value={conn === 'online' ? 'Connected' : 'Reconnecting…'} last />
        </Section>

        <Section title="About">
          <Item label="Version" value={version} />
          <Item
            label="Charts"
            value={`Lightweight Charts ${LWC_VERSION}`}
            onPress={() => void Linking.openURL('https://www.tradingview.com/lightweight-charts/')}
            last
          />
        </Section>

        <Section title="Legal">
          <Item label="Terms of use" onPress={() => router.push('/legal/terms')} />
          <Item label="Privacy policy" onPress={() => router.push('/legal/privacy')} />
          <Item label="Refund policy" onPress={() => router.push('/legal/refund')} last />
        </Section>

        <View style={styles.notice}>
          <Txt v="caption" color={colors.textDim}>
            {cfg?.simulatorNotice.title ?? SIMULATOR_NOTICE_TITLE}
          </Txt>
          <Txt v="small" style={{ marginTop: space.sm, lineHeight: 17, fontSize: 12 }}>
            {cfg?.simulatorNotice.body ?? SIMULATOR_NOTICE}
          </Txt>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: space.lg, gap: space.sm },
  itemBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  notice: {
    marginTop: space.xxl,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
});
