import { useClerk, useUser } from '@clerk/expo';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useQuery } from 'convex/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCOUNT_TYPE_INFO, KYC_STATUS_LABEL } from '@protrade/shared';
import { goBack } from '@/lib/nav';
import { LeveragePicker } from '@/components/LeveragePicker';
import { IconButton, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dateTime, dayLabel } from '@/lib/format';
import { SIMULATOR_NOTICE, SIMULATOR_NOTICE_TITLE } from '@/lib/legal';
import { usePro } from '@/lib/pro';
import { useKyc } from '@/lib/kyc';
import { useApp } from '@/lib/store';
import { requireLive, switchMode, useIsDemo, useWallets } from '@/lib/wallets';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** Shown until the account loads; the admin sets the real options in App settings. */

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
  const status = useApp((s) => s.status);
  const conn = useApp((s) => s.conn);
  const { signOut } = useClerk();
  const { user } = useUser();
  const phone = user?.primaryPhoneNumber?.phoneNumber ?? null;
  const [signingOut, setSigningOut] = useState(false);
  const pro = usePro();
  const kyc = useKyc();
  const wallets = useWallets();
  const isDemo = useIsDemo();
  const [switching, setSwitching] = useState(false);
  const setMode = (demo: boolean) => {
    if (demo === isDemo || switching) return;
    setSwitching(true);
    switchMode(demo ? 'demo' : 'live', wallets)
      .then(() => toast({ tone: 'info', title: demo ? 'Switched to demo' : 'Switched to live', body: demo ? 'Practice with virtual funds. Deposits and withdrawals are off.' : undefined }))
      .catch((e: Error) => toast({ tone: 'error', title: 'Couldn’t switch account', body: e.message }))
      .finally(() => setSwitching(false));
  };
  const live = (feature: string, go: () => void) => () => {
    if (requireLive(isDemo, wallets, feature)) go();
  };
  // Home's Leverage shortcut opens Settings with focus=leverage: scroll there once it has laid out.
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const scroller = useRef<ScrollView>(null);
  const [leverageY, setLeverageY] = useState<number | null>(null);
  useEffect(() => {
    if (focus !== 'leverage' || leverageY === null) return;
    const t = setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, leverageY - space.md), animated: true }), 250);
    return () => clearTimeout(t);
  }, [focus, leverageY]);
  const cfg = useQuery(api.config.public);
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
      <ScrollView ref={scroller} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }} keyboardShouldPersistTaps="handled">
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

        <Section title="Trading mode">
          <Item
            label="Demo account"
            value={switching ? 'Switching…' : isDemo ? 'Demo' : 'Live'}
            right={
              <Switch
                value={isDemo}
                disabled={switching || wallets.length === 0}
                onValueChange={setMode}
                trackColor={{ false: colors.surface3, true: colors.warn }}
                thumbColor="#fff"
              />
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
          <Item label="Performance analytics" onPress={pro.active ? () => router.push('/performance') : live('XN Markets Pro', () => router.push('/pro'))} />
          <Item label={pro.active ? 'Extend Pro & receipts' : 'See plans'} onPress={live('XN Markets Pro', () => router.push('/pro'))} last />
        </Section>

        <Section title="Help">
          <Item label="Help & feedback" onPress={() => router.push('/support')} last />
        </Section>

        <Section title="Account">
          <Item label="Account type" value={ACCOUNT_TYPE_INFO[account?.accountType ?? 'standard'].name} onPress={() => router.push('/account-type')} />
          <Item label="Identity verification" value={kyc ? KYC_STATUS_LABEL[kyc.status] : '…'} onPress={live('Identity verification', () => router.push('/kyc'))} />
          <Item label="Account number" value={account ? `#${account.number}` : '—'} />
          <Item label="Currency" value="USD" />
          <Item label="Margin call / stop out" value={account ? `${account.marginCallLevel}% / ${account.stopOutLevel}%` : '—'} />
          <Item label="Opened" value={account ? dateTime(account.createdAt) : '—'} last />
        </Section>

        <View style={{ marginTop: space.xl }} onLayout={(e) => setLeverageY(e.nativeEvent.layout.y)}>
          <Txt v="caption" style={{ marginBottom: space.sm, marginLeft: 4 }}>
            Leverage
          </Txt>
          <LeveragePicker />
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

        {__DEV__ && status?.provider === 'mock' ? (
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

        <Section title="About">
          <Item label="Version" value={version} last />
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
