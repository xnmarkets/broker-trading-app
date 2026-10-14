import { useClerk } from '@clerk/expo';
import { Ionicons } from '@expo/vector-icons';
import { useConvexAuth, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBoot } from '@/lib/bootstrap';
import { api, convex } from '@/lib/convex';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { APP_VERSION, compareVersions } from '@/lib/version';
import { colors, font, radius, space } from '@/theme';
import { LogoMark } from './chrome';
import { Markdown } from './Markdown';
import { Button, Txt } from './ui';

const STORE_URL = Platform.select({
  android: 'market://details?id=com.protrade.app',
  default: 'https://play.google.com/store/apps/details?id=com.protrade.app',
});

type Support = { email: string; phone: string; whatsApp: string };

/**
 * Full-screen states the admin controls, in priority order: maintenance mode, a minimum app
 * version, a blocked account, and new terms to accept. Rendered above everything else.
 */
export function AppGate() {
  const cfg = useQuery(api.config.public);
  const phase = useBoot((s) => s.phase);
  const accountId = useApp((s) => s.accountId);
  const { isAuthenticated } = useConvexAuth();
  const mine = isAuthenticated && accountId && phase === 'ready' ? { accountId } : 'skip';
  const acct = useQuery(api.accounts.get, mine);
  const pending = useQuery(api.legal.pending, mine);

  if (!cfg) return null;
  if (cfg.maintenance.on) {
    return (
      <Screen icon="construct-outline" tone={colors.warn} title="Back soon" body={cfg.maintenance.message}>
        <SupportLinks support={cfg.support} />
      </Screen>
    );
  }
  if (compareVersions(APP_VERSION, cfg.minAppVersion) < 0) {
    return (
      <Screen icon="cloud-download-outline" tone={colors.accent} title="Update required" body={`This version of XN Markets (${APP_VERSION}) is no longer supported. Update to ${cfg.minAppVersion} or later to keep practising.`}>
        <Button title="Update XN Markets" icon="arrow-forward" size="lg" onPress={() => void Linking.openURL(STORE_URL!)} />
      </Screen>
    );
  }
  if (acct?.status === 'BLOCKED') return <Blocked support={cfg.support} />;
  if (pending) return <AcceptTerms accountId={accountId!} terms={pending} />;
  return null;
}

function Screen({ icon, tone, title, body, children }: { icon: ComponentProps<typeof Ionicons>['name']; tone: string; title: string; body: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[StyleSheet.absoluteFill, styles.screen, { paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.xl }]}>
      <LogoMark size={40} />
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <View style={[styles.icon, { backgroundColor: `${tone}1F` }]}>
          <Ionicons name={icon} size={28} color={tone} />
        </View>
        <Txt style={styles.title}>{title}</Txt>
        <Txt v="body" color={colors.textDim} style={{ marginTop: space.md, lineHeight: 22 }}>
          {body}
        </Txt>
      </View>
      <View style={{ gap: space.sm }}>{children}</View>
    </View>
  );
}

function SupportLinks({ support }: { support: Support }) {
  const links: { icon: ComponentProps<typeof Ionicons>['name']; label: string; url: string }[] = [];
  if (support.email) links.push({ icon: 'mail-outline', label: support.email, url: `mailto:${support.email}` });
  if (support.whatsApp) links.push({ icon: 'logo-whatsapp', label: `WhatsApp ${support.whatsApp}`, url: `https://wa.me/${support.whatsApp.replace(/\D/g, '')}` });
  if (support.phone) links.push({ icon: 'call-outline', label: support.phone, url: `tel:${support.phone.replace(/\s/g, '')}` });
  if (!links.length) return null;
  return (
    <>
      {links.map((l) => (
        <Button key={l.url} title={l.label} icon={l.icon} tone="secondary" onPress={() => void Linking.openURL(l.url)} />
      ))}
    </>
  );
}

function Blocked({ support }: { support: Support }) {
  const { signOut } = useClerk();
  return (
    <Screen
      icon="lock-closed-outline"
      tone={colors.down}
      title="Your account is blocked"
      body="You can’t use XN Markets with this account right now. If you think this is a mistake, contact support and quote your account number.">
      <SupportLinks support={support} />
      <Button title="Sign out" tone="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}

function AcceptTerms({ accountId, terms }: { accountId: string; terms: { version: number; title: string; bodyMarkdown: string } }) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    try {
      const ok = await convex.mutation(api.legal.accept, { accountId, version: terms.version });
      if (!ok) throw new Error('The terms changed while you were reading. Please review the new version.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t save your acceptance', body: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <Txt v="caption">{terms.version > 1 ? 'Updated terms' : 'Before you start'}</Txt>
        <Txt v="title" style={{ marginTop: 4 }}>
          {terms.title}
        </Txt>
      </View>
      <ScrollView style={styles.terms} contentContainerStyle={{ padding: space.lg }}>
        <Markdown>{terms.bodyMarkdown}</Markdown>
      </ScrollView>
      <View style={{ padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.sm }}>
        <Txt v="small" style={{ textAlign: 'center', lineHeight: 17 }}>
          By continuing you accept these terms. XN Markets is a practice simulator: balances are virtual and have no monetary value.
        </Txt>
        <Button title="I accept" size="lg" loading={busy} onPress={() => void accept()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.bg, paddingHorizontal: space.xl },
  icon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
  title: { fontFamily: font.bold, fontSize: 30, lineHeight: 36, letterSpacing: -1, color: colors.text },
  terms: {
    flex: 1,
    marginHorizontal: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
