import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApp } from '@/lib/store';
import { colors, font } from '@/theme';
import { Txt } from '@/components/ui';

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: 'Home', icon: 'home-outline', active: 'home' },
  markets: { label: 'Markets', icon: 'stats-chart-outline', active: 'stats-chart' },
  positions: { label: 'Positions', icon: 'layers-outline', active: 'layers' },
  wallet: { label: 'Wallet', icon: 'wallet-outline', active: 'wallet' },
};

function TabBar({ state, navigation, insets }: BottomTabBarProps) {
  const openCount = useApp((s) => (s.account?.positions.length ?? 0) + (s.account?.orders.length ?? 0));
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, i) => {
        const meta = TABS[route.name];
        if (!meta) return null;
        const focused = state.index === i;
        return (
          <Pressable
            key={route.key}
            onPress={() => {
              const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !e.defaultPrevented) {
                void Haptics.selectionAsync();
                navigation.navigate(route.name);
              }
            }}
            style={styles.item}>
            <View style={styles.iconWrap}>
              <View style={[styles.pill, { opacity: focused ? 1 : 0 }]} />
              <Ionicons name={focused ? meta.active : meta.icon} size={21} color={focused ? colors.text : colors.textMute} />
              {route.name === 'positions' && openCount > 0 ? (
                <View style={styles.badge}>
                  <Txt style={{ fontFamily: font.bold, fontSize: 9.5, color: '#fff' }}>{openCount}</Txt>
                </View>
              ) : null}
            </View>
            <Txt style={{ fontFamily: focused ? font.semibold : font.medium, fontSize: 10.5, color: focused ? colors.text : colors.textMute, marginTop: 3 }}>
              {meta.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="markets" />
      <Tabs.Screen name="positions" />
      <Tabs.Screen name="wallet" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  item: { flex: 1, alignItems: 'center' },
  iconWrap: { width: 52, height: 30, alignItems: 'center', justifyContent: 'center' },
  // Always mounted with a fixed style; only opacity changes. Android (Fabric) drops the corner radius
  // when a background colour is toggled on a view after mount.
  pill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 15,
    backgroundColor: colors.accentDim,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: colors.accentStrong,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
});
