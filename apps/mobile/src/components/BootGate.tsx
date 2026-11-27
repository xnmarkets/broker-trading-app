import { useClerk } from '@clerk/expo';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBoot } from '@/lib/bootstrap';
import { useApp, useQuote, useSpec } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';
import { LogoMark } from './chrome';
import { DEV_LOGIN_AVAILABLE, EmailSignIn } from './EmailSignIn';
import { GoogleSignInButton } from './GoogleSignIn';
import { ChangePill, FlashPrice, SymbolIcon } from './market';
import { Button, Txt } from './ui';

/** Full-screen states shown before the tabs: loading, and welcome + email sign-in when signed out. */
export function BootGate() {
  const phase = useBoot((s) => s.phase);
  const [signingIn, setSigningIn] = useState<'email' | 'dev' | null>(null);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      {phase !== 'signedOut' ? (
        <Loading />
      ) : signingIn ? (
        <EmailSignIn dev={signingIn === 'dev'} onBack={() => setSigningIn(null)} />
      ) : (
        <Welcome onContinue={() => setSigningIn('email')} onDev={() => setSigningIn('dev')} />
      )}
    </View>
  );
}

function Loading() {
  const { signOut } = useClerk();
  const conn = useApp((s) => s.conn);
  const error = useBoot((s) => s.error);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  return (
    <View style={styles.center}>
      <LogoMark size={56} />
      {error ? (
        <>
          <Txt v="small" style={{ marginTop: space.xxl, textAlign: 'center', paddingHorizontal: space.xxl, lineHeight: 18 }}>
            {error}
          </Txt>
          <Button title="Try again" tone="secondary" size="sm" style={{ marginTop: space.lg }} onPress={() => void useBoot.getState().openAccount()} />
          <Button title="Sign out" tone="ghost" size="sm" style={{ marginTop: space.sm }} onPress={() => void signOut()} />
        </>
      ) : (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      )}
      {slow && !error ? (
        <Txt v="small" style={{ marginTop: space.lg, textAlign: 'center', paddingHorizontal: space.xxl, lineHeight: 18 }}>
          {conn === 'online' ? 'Loading your account…' : 'Can’t reach XN Markets yet — check your internet connection.'}
        </Txt>
      ) : null}
    </View>
  );
}

function TickerRow({ symbol }: { symbol: string }) {
  const spec = useSpec(symbol);
  const q = useQuote(symbol);
  if (!spec) return null;
  return (
    <View style={styles.tickerRow}>
      <SymbolIcon spec={spec} size={30} />
      <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text, marginLeft: space.md, flex: 1 }}>{symbol}</Txt>
      <FlashPrice price={q?.bid} spec={spec} size={14} style={{ marginRight: space.md }} />
      <ChangePill value={q?.changePct} style={{ minWidth: 60, height: 24 }} />
    </View>
  );
}

function Welcome({ onContinue, onDev }: { onContinue: () => void; onDev: () => void }) {
  const conn = useApp((s) => s.conn);
  const status = useApp((s) => s.status);
  const order = useApp((s) => s.symbolOrder);
  const tickers = [...new Set(['EURUSD', 'XAUUSD', 'BTCUSD', ...order])].filter((s) => order.includes(s)).slice(0, 3);
  const insets = useSafeAreaInsets();

  const source = status?.provider === 'alltick' ? 'AllTick' : 'a simulated feed';
  return (
    <View style={{ flex: 1 }}>
      <LinearGradient
        colors={['rgba(111,92,246,0.32)', 'rgba(111,92,246,0.06)', 'transparent']}
        locations={[0, 0.45, 1]}
        style={[StyleSheet.absoluteFill, { height: 520 }]}
      />
      <ScrollView contentContainerStyle={[styles.pad, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 24, flexGrow: 1 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <LogoMark size={34} />
          <Txt style={{ fontFamily: font.bold, fontSize: 20, color: colors.text, letterSpacing: -0.4 }}>XN Markets</Txt>
        </View>
        <Txt v="caption" style={{ marginTop: space.sm }}>
          All in one trading app
        </Txt>

        <Txt style={styles.headline}>Trade real markets.{'\n'}All in one app.</Txt>
        <Txt v="body" color={colors.textDim} style={{ marginTop: space.md, lineHeight: 22 }}>
          Forex, gold and crypto on live market prices. Start with{' '}
          <Txt style={{ fontFamily: font.semibold, color: colors.text }}>$10,000</Txt> in your account.
        </Txt>

        <View style={styles.ticker}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <Txt v="caption">Live now</Txt>
            <Txt v="small" style={{ fontSize: 11 }}>
              {conn === 'online' ? `via ${source}` : 'connecting…'}
            </Txt>
          </View>
          {tickers.map((s) => (
            <TickerRow key={s} symbol={s} />
          ))}
        </View>

        <View style={{ gap: space.md, marginTop: space.xl }}>
          <Feature icon="pulse" text="Real-time quotes and candlestick charts" />
          <Feature icon="options-outline" text="Market & pending orders with stop loss / take profit" />
          <Feature icon="speedometer-outline" text="Leverage, margin and live P/L like a real broker" />
        </View>

        <View style={{ flex: 1, minHeight: space.xxl }} />
        <GoogleSignInButton />
        <Button title="Continue with email" size="lg" icon="mail-outline" style={{ marginTop: space.sm }} onPress={onContinue} />
        {DEV_LOGIN_AVAILABLE ? (
          <Button title="Continue as dev" tone="ghost" size="sm" icon="code-slash" style={{ marginTop: space.sm }} onPress={onDev} />
        ) : null}
      </ScrollView>
    </View>
  );
}

function Feature({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={styles.featureIcon}>
        <Ionicons name={icon} size={16} color={colors.accent} />
      </View>
      <Txt v="bodyMed" color={colors.textDim} style={{ flex: 1, fontSize: 14 }}>
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: space.xl },
  headline: {
    fontFamily: font.bold,
    fontSize: 38,
    lineHeight: 44,
    letterSpacing: -1.4,
    color: colors.text,
    marginTop: 44,
  },
  ticker: {
    marginTop: space.xxl,
    padding: space.md,
    paddingTop: space.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(13,16,21,0.85)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  tickerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  featureIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.accentDim,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
