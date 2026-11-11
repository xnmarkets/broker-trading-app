import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCOUNT_TYPE_INFO, dec, type LivePosition } from '@protrade/shared';
import { AnnouncementBanner } from '@/components/AnnouncementBanner';
import { ConnectionBanner, LogoMark, SymbolRow } from '@/components/chrome';
import { ManagePositionSheet, PositionCard } from '@/components/positions';
import { EmptyState, IconButton, SectionHeader, Txt } from '@/components/ui';
import { usd } from '@/lib/format';
import { useKyc } from '@/lib/kyc';
import { usePro } from '@/lib/pro';
import { useApp } from '@/lib/store';
import { colors, font, pnlColor, radius, space } from '@/theme';

const NO_POSITIONS: LivePosition[] = [];
/** Ask once per app session; the user can still change it later from Settings. */
let askedForType = false;
/** The KYC prompt after sign-in, also once per app session (it can be skipped). */
let askedForKyc = false;

function AccountHero() {
  const a = useApp((s) => s.account);
  if (!a) return null;
  const usedPct = dec(a.equity).gt(0) ? Math.min(100, dec(a.usedMargin).div(a.equity).mul(100).toNumber()) : 0;
  const level = a.marginLevel ? Number(a.marginLevel) : null;
  const levelColor = level === null ? colors.textDim : level < 100 ? colors.down : level < 200 ? colors.warn : colors.up;
  const pnlPct = dec(a.balance).gt(0) ? dec(a.floatingPnl).div(a.balance).mul(100).toFixed(2) : '0.00';

  return (
    <LinearGradient colors={['#2B2370', '#17133A', '#0F0E1E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={[styles.glow, { top: -80, right: -60 }]} />
      <View style={[styles.glow, { bottom: -120, left: -80, opacity: 0.35 }]} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt v="caption" color="rgba(237,240,245,0.6)">
          Equity
        </Txt>
        <Pressable onPress={() => router.push('/account-type')} style={styles.acctChip}>
          <Txt style={{ fontFamily: font.mono, fontSize: 11, color: 'rgba(237,240,245,0.75)' }}>
            {ACCOUNT_TYPE_INFO[a.accountType ?? 'standard'].name} · #{a.number} · 1:{a.leverage}
          </Txt>
        </Pressable>
      </View>

      <Txt style={styles.equity} numberOfLines={1} adjustsFontSizeToFit>
        {usd(a.equity)}
      </Txt>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
        <View style={[styles.pnlChip, { backgroundColor: dec(a.floatingPnl).gte(0) ? 'rgba(34,211,154,0.16)' : 'rgba(255,84,112,0.16)' }]}>
          <Ionicons
            name={dec(a.floatingPnl).gte(0) ? 'trending-up' : 'trending-down'}
            size={13}
            color={pnlColor(a.floatingPnl)}
          />
          <Txt style={{ fontFamily: font.mono, fontSize: 12.5, color: pnlColor(a.floatingPnl) }}>
            {usd(a.floatingPnl, { sign: true })} ({Number(pnlPct) > 0 ? '+' : ''}
            {pnlPct}%)
          </Txt>
        </View>
        <Txt v="small" color="rgba(237,240,245,0.5)">
          floating P/L
        </Txt>
      </View>

      <View style={styles.heroStats}>
        <HeroStat label="Balance" value={usd(a.balance)} />
        <HeroStat label="Free margin" value={usd(a.freeMargin)} />
        <HeroStat label="Margin level" value={level === null ? '—' : `${level.toFixed(0)}%`} color={levelColor} align="right" />
      </View>

      <View style={styles.meter}>
        <View style={[styles.meterFill, { width: `${Math.max(usedPct, usedPct > 0 ? 2 : 0)}%`, backgroundColor: usedPct > 50 ? colors.warn : colors.accent }]} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Txt v="small" color="rgba(237,240,245,0.5)" style={{ fontSize: 11 }}>
          Margin used {usd(a.usedMargin)}
        </Txt>
        <Txt v="small" color="rgba(237,240,245,0.5)" style={{ fontSize: 11 }}>
          {usedPct.toFixed(1)}%
        </Txt>
      </View>
    </LinearGradient>
  );
}

function HeroStat({ label, value, color, align = 'left' }: { label: string; value: string; color?: string; align?: 'left' | 'right' }) {
  return (
    <View style={{ flex: 1, alignItems: align === 'right' ? 'flex-end' : 'flex-start' }}>
      <Txt style={{ fontFamily: font.medium, fontSize: 11, color: 'rgba(237,240,245,0.55)' }}>{label}</Txt>
      <Txt numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.mono, fontSize: 14, color: color ?? colors.text, marginTop: 4 }}>
        {value}
      </Txt>
    </View>
  );
}

/** Until KYC is approved: why deposits and trading are locked, and the way to fix it. */
function KycCard() {
  const kyc = useKyc();
  if (!kyc?.blocked) return null;
  const pending = kyc.status === 'pending';
  const rejected = kyc.status === 'rejected';
  const tone = pending ? colors.warn : rejected ? colors.down : colors.accent;
  return (
    <Pressable onPress={() => router.push('/kyc')} style={({ pressed }) => [styles.proCard, { borderColor: tone }, pressed && { opacity: 0.8 }]}>
      <View style={[styles.proIcon, { backgroundColor: `${tone}26` }]}>
        <Ionicons name={pending ? 'hourglass-outline' : rejected ? 'alert-circle-outline' : 'shield-checkmark-outline'} size={18} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text }}>
          {pending ? 'Verification under review' : rejected ? 'Verification not approved' : 'Verify your identity'}
        </Txt>
        <Txt v="small" style={{ marginTop: 2, fontSize: 12 }}>
          {pending ? 'Deposits and trading unlock once approved' : rejected ? 'Tap to see why and resubmit' : 'Required to deposit and trade · takes 3 minutes'}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={17} color={colors.textMute} />
    </Pressable>
  );
}

/** Home entry to Pro: a pitch before purchase, a shortcut to the analytics after. */
function ProCard() {
  const pro = usePro();
  if (pro.loading) return null;
  return (
    <Pressable onPress={() => router.push(pro.active ? '/performance' : '/pro')} style={({ pressed }) => [styles.proCard, pressed && { opacity: 0.8 }]}>
      <View style={styles.proIcon}>
        <Ionicons name={pro.active ? 'analytics' : 'sparkles'} size={18} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text }}>{pro.active ? 'Your performance' : 'Go Pro'}</Txt>
        <Txt v="small" style={{ marginTop: 2, fontSize: 12 }}>
          {pro.active ? 'Win rate, profit factor and equity curve' : 'Performance analytics for your trades'}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={17} color={colors.textMute} />
    </Pressable>
  );
}

function QuickAction({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.qa, pressed && { opacity: 0.7 }]}>
      <View style={styles.qaIcon}>
        <Ionicons name={icon} size={20} color={colors.text} />
      </View>
      <Txt numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12, color: colors.textDim, marginTop: 7 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export default function Home() {
  const insets = useSafeAreaInsets();
  const unread = useApp((s) => s.unread);
  const order = useApp((s) => s.symbolOrder);
  const allFavorites = useApp((s) => s.favorites);
  const favorites = useMemo(() => allFavorites.filter((s) => order.includes(s)), [allFavorites, order]);
  const positions = useApp((s) => s.account?.positions ?? NO_POSITIONS);
  const status = useApp((s) => s.status);
  const [managing, setManaging] = useState<string | null>(null);
  const account = useApp((s) => s.account);
  const kyc = useKyc();
  const focused = useIsFocused();

  // After sign-in: a new account picks its type once, before its first trade; then, if KYC isn't
  // done, the KYC screen (skippable). Only while Home is on top, so one prompt never covers another.
  useEffect(() => {
    if (!account || !focused) return;
    if (account.accountType === null) {
      if (askedForType || account.positions.length || account.orders.length) return;
      askedForType = true;
      router.push({ pathname: '/account-type', params: { first: '1' } });
      return;
    }
    if (!kyc?.blocked || kyc.status === 'pending' || askedForKyc) return;
    askedForKyc = true;
    router.push({ pathname: '/kyc', params: { first: '1' } });
  }, [account, focused, kyc]);

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <LogoMark size={30} />
        <Txt style={{ fontFamily: font.bold, fontSize: 19, color: colors.text, letterSpacing: -0.4, marginLeft: 10 }}>XN Markets</Txt>
        <View style={{ flex: 1 }} />
        <IconButton name="notifications-outline" badge={unread} onPress={() => router.push('/notifications')} />
        <IconButton name="settings-outline" onPress={() => router.push('/settings')} style={{ marginLeft: space.sm }} />
      </View>
      <ConnectionBanner />

      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxxl }}>
        <AccountHero />
        <AnnouncementBanner />

        <View style={styles.qaRow}>
          <QuickAction icon="arrow-down-circle-outline" label="Deposit" onPress={() => router.push({ pathname: '/wallet', params: { sheet: 'deposit' } })} />
          <QuickAction icon="arrow-up-circle-outline" label="Withdraw" onPress={() => router.push({ pathname: '/wallet', params: { sheet: 'withdraw' } })} />
          <QuickAction icon="time-outline" label="History" onPress={() => router.push({ pathname: '/positions', params: { tab: 'history' } })} />
          <QuickAction icon="options-outline" label="Leverage" onPress={() => router.push({ pathname: '/settings', params: { focus: 'leverage' } })} />
        </View>

        <KycCard />
        <ProCard />

        {positions.length ? (
          <>
            <SectionHeader title={`Open positions · ${positions.length}`} action="See all" onAction={() => router.push('/positions')} />
            {positions.slice(0, 3).map((p) => (
              <PositionCard key={p.id} p={p} onPress={() => setManaging(p.id)} />
            ))}
          </>
        ) : null}

        <SectionHeader title="Watchlist" action="All markets" onAction={() => router.push('/markets')} />
        <View style={styles.listCard}>
          {favorites.length ? (
            favorites.map((s, i) => (
              <View key={s}>
                {i > 0 ? <View style={styles.sep} /> : null}
                <SymbolRow symbol={s} showAsk={false} />
              </View>
            ))
          ) : (
            <EmptyState icon="star-outline" title="No favorites yet" body="Tap the star on any market to pin it here." />
          )}
        </View>

        <Txt v="small" style={{ textAlign: 'center', marginTop: space.xl, fontSize: 11, lineHeight: 16 }}>
          {status?.provider === 'alltick'
            ? `Market data by AllTick · ${status.plan} plan · ${status.liveSymbols.length} symbols streaming`
            : 'Simulated market data · set ALLTICK_TOKEN on Convex for real prices'}
        </Txt>
      </ScrollView>

      <ManagePositionSheet positionId={managing} onClose={() => setManaging(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.md },
  hero: {
    borderRadius: radius.xl,
    padding: space.xl,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(138,123,255,0.35)',
    marginTop: space.xs,
  },
  glow: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(138,123,255,0.22)',
  },
  acctChip: { paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  equity: { fontFamily: font.monoBold, fontSize: 38, letterSpacing: -1.6, color: colors.text, marginTop: 8 },
  pnlChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: 13 },
  heroStats: {
    flexDirection: 'row',
    marginTop: space.xl,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: space.md,
  },
  meter: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: space.lg, overflow: 'hidden' },
  meterFill: { height: 5, borderRadius: 3 },
  qaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xl, paddingHorizontal: space.sm },
  qa: { alignItems: 'center', minWidth: 72 },
  qaIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  proCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.xl,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(138,123,255,0.35)',
  },
  proIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.accentStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 66 },
});
