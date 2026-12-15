import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recheckNetwork, useNet } from '@/lib/net';
import { colors, font, space } from '@/theme';
import { LogoMark } from './chrome';
import { Button, Txt } from './ui';

/**
 * Full-screen "no internet" page. It covers the app rather than replacing it, so everything
 * underneath (open screens, half-filled forms) is still there when the connection returns.
 * Sheets are native modals that draw above the root view, so they render their own copy.
 */
export function OfflineGate() {
  const offline = useNet((s) => s.offline);
  return offline ? <OfflineScreen /> : null;
}

function OfflineScreen() {
  const insets = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    Keyboard.dismiss();
    // Android back would otherwise navigate the hidden screens underneath.
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => back.remove();
  }, []);

  // Long enough to see that something happened; the page closes by itself once we're online.
  useEffect(() => {
    if (!checking) return;
    const t = setTimeout(() => setChecking(false), 1200);
    return () => clearTimeout(t);
  }, [checking]);

  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, styles.screen, { paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.xl }]}>
      <LogoMark size={40} />
      <View style={styles.body}>
        <View style={styles.ring}>
          <View style={styles.icon}>
            <Ionicons name="cloud-offline-outline" size={44} color={colors.accent} />
          </View>
        </View>
        <Txt accessibilityRole="header" style={styles.title}>
          You’re offline
        </Txt>
        <Txt v="body" color={colors.textDim} style={styles.text}>
          Check your Wi-Fi or mobile data. We’ll pick up right where you left off as soon as you’re connected.
        </Txt>
      </View>
      <Button
        title="Try again"
        icon="refresh"
        size="lg"
        loading={checking}
        style={{ alignSelf: 'stretch' }}
        onPress={() => {
          setChecking(true);
          void recheckNetwork();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.bg, paddingHorizontal: space.xl, alignItems: 'center' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ring: {
    width: 136,
    height: 136,
    borderRadius: 68,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.accentDim,
    marginBottom: space.xxl,
  },
  icon: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentDim },
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.8, color: colors.text, textAlign: 'center' },
  text: { marginTop: space.md, lineHeight: 22, textAlign: 'center', maxWidth: 320 },
});
