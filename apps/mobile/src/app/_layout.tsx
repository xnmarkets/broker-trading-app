import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
} from '@expo-google-fonts/jetbrains-mono';
import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastHost } from '@/components/chrome';
import { AppGate } from '@/components/AppGate';
import { BootGate } from '@/components/BootGate';
import { OfflineGate } from '@/components/OfflineScreen';
import { AuthSync, useOfflineSafeAuth } from '@/lib/auth';
import { useBoot } from '@/lib/bootstrap';
import { convex } from '@/lib/convex';
import { LiveSync } from '@/lib/live';
import { useNet, watchNetwork } from '@/lib/net';
import { colors } from '@/theme';

// Deep links (e.g. /symbol/EURUSD) keep the tabs underneath so back goes home.
export const unstable_settings = { initialRouteName: '(tabs)' };

const CLERK_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
if (!CLERK_PUBLISHABLE_KEY) throw new Error('Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY in apps/mobile/.env (Clerk Dashboard → API keys).');

void SplashScreen.preventAutoHideAsync();
void SystemUI.setBackgroundColorAsync(colors.bg);

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    border: colors.border,
    primary: colors.accent,
    text: colors.text,
  },
};

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });
  const phase = useBoot((s) => s.phase);
  const accountLoaded = useBoot((s) => s.accountLoaded);
  const restored = useBoot((s) => s.restored);
  const clerkReady = useBoot((s) => s.clerkReady);
  const netChecked = useNet((s) => s.checked);
  const offline = useNet((s) => s.offline);

  useEffect(() => {
    void useBoot.getState().start();
  }, []);

  useEffect(() => watchNetwork(), []);

  useEffect(() => {
    // The boot screen takes over from here (sign-in state may need the network).
    if (fontsLoaded && restored && netChecked) void SplashScreen.hideAsync();
  }, [fontsLoaded, restored, netChecked]);

  if (!fontsLoaded || !netChecked) return null;

  // Clerk loads once and never retries if that fails, which would leave the app on the loading
  // screen for good. So without internet, hold it back (or unmount it) until it can load.
  const canMount = clerkReady || !offline;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        {canMount ? (
          <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} tokenCache={tokenCache}>
            <ConvexProviderWithClerk client={convex} useAuth={useOfflineSafeAuth}>
              <AuthSync />
              <LiveSync />
              <ThemeProvider value={navTheme}>
                <View style={{ flex: 1, backgroundColor: colors.bg }}>
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      contentStyle: { backgroundColor: colors.bg },
                      animation: 'slide_from_right',
                    }}>
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="symbol/[symbol]" />
                    <Stack.Screen name="notifications" />
                    <Stack.Screen name="history" />
                    <Stack.Screen name="settings" />
                    <Stack.Screen name="account-type" />
                    <Stack.Screen name="kyc" />
                    <Stack.Screen name="pro" />
                    <Stack.Screen name="performance" />
                    <Stack.Screen name="support/index" />
                    <Stack.Screen name="support/new" />
                    <Stack.Screen name="support/[id]" />
                    <Stack.Screen name="legal/[type]" />
                  </Stack>
                  {phase !== 'ready' || !accountLoaded ? <BootGate /> : null}
                  <AppGate />
                </View>
                <ToastHost />
              </ThemeProvider>
            </ConvexProviderWithClerk>
          </ClerkProvider>
        ) : null}
        <OfflineGate />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
