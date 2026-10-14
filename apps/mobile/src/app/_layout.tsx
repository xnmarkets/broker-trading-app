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
import { ConvexProvider } from 'convex/react';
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
import { BootGate } from '@/components/BootGate';
import { useBoot } from '@/lib/bootstrap';
import { convex } from '@/lib/convex';
import { LiveSync } from '@/lib/live';
import { colors } from '@/theme';

// Deep links (e.g. /symbol/EURUSD) keep the tabs underneath so back goes home.
export const unstable_settings = { initialRouteName: '(tabs)' };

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

  useEffect(() => {
    void useBoot.getState().start();
  }, []);

  useEffect(() => {
    if (fontsLoaded && phase !== 'loading') void SplashScreen.hideAsync();
  }, [fontsLoaded, phase]);

  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <ConvexProvider client={convex}>
          <LiveSync />
          <ThemeProvider value={navTheme}>
            <StatusBar style="light" />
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
                <Stack.Screen name="settings" />
                <Stack.Screen name="pro" />
                <Stack.Screen name="performance" />
              </Stack>
              {phase !== 'ready' || !accountLoaded ? <BootGate /> : null}
            </View>
            <ToastHost />
          </ThemeProvider>
        </ConvexProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
