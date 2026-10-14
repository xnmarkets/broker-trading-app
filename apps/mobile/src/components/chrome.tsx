import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, G, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg';
import { useApp, useQuote, useSpec } from '@/lib/store';
import { useToasts, type ToastItem } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';
import { ChangePill, FeedBadge, FlashPrice, SymbolIcon } from './market';
import { Txt } from './ui';

// ---------------- Logo ----------------

// The XN Markets mark (white wedge + gold "XN") on a black rounded square. Source: brand/xn-icon.svg.
const XN_PATH = 'M24 0 H38 L70 48 H56 Z M56 0 H70 L38 48 H24 Z M74 0 H86 V48 H74 Z M100 0 H112 V48 H100 Z M74 0 H88 L112 48 H98 Z';

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <SvgGradient id="xn-gold" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE25C" />
          <Stop offset="0.55" stopColor="#F7BC0A" />
          <Stop offset="1" stopColor="#DB9A00" />
        </SvgGradient>
      </Defs>
      <Rect x="0" y="0" width="64" height="64" rx="14" fill="#000" stroke="#2A313D" strokeWidth="1" />
      <G transform="translate(7 20.5) scale(0.446)">
        <Path d="M0 0 L19 24 L0 24 Z" fill="#fff" />
        <Path d="M0 24 L19 24 L0 48 Z" fill="#CFCFD4" />
        <Path d={XN_PATH} fill="url(#xn-gold)" />
      </G>
    </Svg>
  );
}

// ---------------- Toasts ----------------

const TONE: Record<ToastItem['tone'], { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  success: { icon: 'checkmark-circle', color: colors.up },
  error: { icon: 'alert-circle', color: colors.down },
  warn: { icon: 'warning', color: colors.warn },
  info: { icon: 'information-circle', color: colors.accent },
};

function ToastView({ item }: { item: ToastItem }) {
  const a = useRef(new Animated.Value(0)).current;
  const dismiss = useToasts((s) => s.dismiss);
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 220 }).start();
  }, [a]);
  const t = TONE[item.tone];
  return (
    <Animated.View
      style={{
        opacity: a,
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }, { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
      }}>
      <Pressable onPress={() => dismiss(item.id)} style={styles.toast}>
        <View style={[styles.toastAccent, { backgroundColor: t.color }]} />
        <Ionicons name={t.icon} size={20} color={t.color} />
        <View style={{ flex: 1 }}>
          <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{item.title}</Txt>
          {item.body ? (
            <Txt v="small" color={colors.textDim} style={{ marginTop: 2 }} numberOfLines={3}>
              {item.body}
            </Txt>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function ToastHost() {
  const items = useToasts((s) => s.items);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.toastHost, { top: insets.top + 8 }]}>
      {items.map((t) => (
        <ToastView key={t.id} item={t} />
      ))}
    </View>
  );
}

// ---------------- Connection ----------------

/** Thin banner under the header whenever the live stream is down. */
export function ConnectionBanner() {
  const conn = useApp((s) => s.conn);
  if (conn === 'online') return null;
  return (
    <View style={[styles.connBanner, conn === 'offline' && { backgroundColor: colors.downDim }]}>
      <Ionicons name={conn === 'offline' ? 'cloud-offline-outline' : 'sync-outline'} size={14} color={conn === 'offline' ? colors.down : colors.accent} />
      <Txt style={{ fontFamily: font.medium, fontSize: 12.5, color: conn === 'offline' ? colors.down : colors.accent }}>
        {conn === 'offline' ? 'Offline — reconnecting to live prices…' : 'Connecting to live prices…'}
      </Txt>
    </View>
  );
}

// ---------------- Market row ----------------

export const SymbolRow = memo(function SymbolRow({
  symbol,
  showAsk = true,
  onLongPress,
}: {
  symbol: string;
  showAsk?: boolean;
  onLongPress?: () => void;
}) {
  const spec = useSpec(symbol);
  const q = useQuote(symbol);
  const fav = useApp((s) => s.favorites.includes(symbol));
  if (!spec) return null;
  const dim = q?.state === 'idle' || q?.state === 'closed';
  return (
    <Pressable
      onPress={() => router.push(`/symbol/${symbol}`)}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface2 }]}>
      <SymbolIcon spec={spec} size={38} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }}>{symbol}</Txt>
          {fav ? <Ionicons name="star" size={11} color={colors.warn} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
          <FeedBadge state={q?.state} compact />
          <Txt v="small" numberOfLines={1} style={{ flexShrink: 1 }}>
            {q?.state === 'idle' ? 'Tap to stream' : q?.state === 'stale' ? 'Prices delayed' : q?.state === 'closed' ? 'Market closed' : spec.name}
          </Txt>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', marginRight: space.md, opacity: dim ? 0.55 : 1 }}>
        <FlashPrice price={q?.bid} spec={spec} size={15} />
        {showAsk ? (
          <Txt v="monoSmall" style={{ marginTop: 3, fontSize: 11.5 }}>
            {q?.ask ?? '—'}
          </Txt>
        ) : null}
      </View>
      <ChangePill value={q?.changePct} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  toastHost: { position: 'absolute', left: space.md, right: space.md, gap: 8, zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
    elevation: 16,
  },
  toastAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  connBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 7,
    backgroundColor: colors.accentDim,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: 12,
  },
});
