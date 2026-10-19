import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import type { FeedState, SymbolSpec } from '@protrade/shared';
import { splitPrice } from '@/lib/format';
import { colors, font } from '@/theme';
import { Txt } from './ui';

// ---------------- Symbol icon ----------------

const CCY: Record<string, { glyph: string; bg: string }> = {
  USD: { glyph: '$', bg: '#1F9D74' },
  EUR: { glyph: '€', bg: '#3A63F0' },
  GBP: { glyph: '£', bg: '#7C4DEB' },
  JPY: { glyph: '¥', bg: '#E5484D' },
  AUD: { glyph: 'A$', bg: '#E08A0B' },
  CAD: { glyph: 'C$', bg: '#EA5B2A' },
  CHF: { glyph: '₣', bg: '#C8264E' },
  NZD: { glyph: 'N$', bg: '#1592C8' },
};

const ASSET: Record<string, { glyph: string; grad: [string, string]; fg: string }> = {
  XAU: { glyph: 'Au', grad: ['#F9DB7A', '#C8961E'], fg: '#3A2A05' },
  XAG: { glyph: 'Ag', grad: ['#E9EEF4', '#98A3B2'], fg: '#1D232C' },
  WTI: { glyph: 'Oil', grad: ['#4A4E57', '#1E2026'], fg: '#F2C14E' },
  BTC: { glyph: '₿', grad: ['#FFB14A', '#F2860B'], fg: '#fff' },
  ETH: { glyph: 'Ξ', grad: ['#8FA4FF', '#5268E0'], fg: '#fff' },
};

function Coin({ code, size }: { code: string; size: number }) {
  const asset = ASSET[code];
  if (asset) {
    return (
      <LinearGradient colors={asset.grad} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[coinStyle(size)]}>
        <Text style={{ fontFamily: font.bold, fontSize: size * (asset.glyph.length > 2 ? 0.3 : 0.4), color: asset.fg }}>{asset.glyph}</Text>
      </LinearGradient>
    );
  }
  const c = CCY[code] ?? { glyph: code[0] ?? '?', bg: colors.surface3 };
  return (
    <View style={[coinStyle(size), { backgroundColor: c.bg }]}>
      <Text style={{ fontFamily: font.bold, fontSize: size * (c.glyph.length > 1 ? 0.34 : 0.46), color: '#fff' }}>
        {c.glyph}
      </Text>
    </View>
  );
}

const coinStyle = (size: number): ViewStyle => ({
  width: size,
  height: size,
  borderRadius: size / 2,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 2,
  borderColor: colors.bg,
});

/** Overlapping base/quote coins for FX, a single coin for metals and crypto. */
export const SymbolIcon = memo(function SymbolIcon({ spec, size = 36 }: { spec: SymbolSpec; size?: number }) {
  if (spec.type !== 'forex') {
    return (
      <View style={{ width: size, height: size }}>
        <Coin code={spec.base} size={size} />
      </View>
    );
  }
  const s = size * 0.72;
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ position: 'absolute', right: 0, bottom: 0 }}>
        <Coin code={spec.quote} size={s} />
      </View>
      <View style={{ position: 'absolute', left: 0, top: 0 }}>
        <Coin code={spec.base} size={s} />
      </View>
    </View>
  );
});

// ---------------- Prices ----------------

/** Broker-style price: pips emphasized, pipette small. */
export function PriceText({
  price,
  spec,
  size = 16,
  color = colors.text,
  style,
}: {
  price: string | undefined;
  spec: Pick<SymbolSpec, 'digits'>;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}) {
  if (!price) {
    return <Text style={[{ fontFamily: font.mono, fontSize: size, color: colors.textMute }, style]}>—</Text>;
  }
  const { head, big, tail } = splitPrice(price, spec);
  const base: TextStyle = { fontFamily: font.mono, color, letterSpacing: -0.4 };
  if (!big) return <Text style={[base, { fontSize: size }, style]}>{head}</Text>;
  return (
    <Text style={[base, { fontSize: size * 0.8 }, style]}>
      {head}
      <Text style={{ fontFamily: font.monoBold, fontSize: size * 1.12 }}>{big}</Text>
      <Text style={{ fontSize: size * 0.72 }}>{tail}</Text>
    </Text>
  );
}

/** Tracks tick direction of a price string: 1 up, -1 down, 0 unchanged/first. */
export function useTickDirection(price: string | undefined) {
  const prev = useRef<string | undefined>(price);
  const [dir, setDir] = useState(0);
  useEffect(() => {
    if (prev.current !== undefined && price !== undefined && price !== prev.current) {
      setDir(Number(price) > Number(prev.current) ? 1 : -1);
    }
    prev.current = price;
  }, [price]);
  return dir;
}

/** Price with a background flash on every tick. */
export function FlashPrice({
  price,
  spec,
  size = 15,
  align = 'right',
  split = true,
  style,
}: {
  price: string | undefined;
  spec: Pick<SymbolSpec, 'digits'>;
  size?: number;
  align?: 'left' | 'right' | 'center';
  split?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const dir = useTickDirection(price);
  const flash = useRef(new Animated.Value(0)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    flash.setValue(0.85);
    Animated.timing(flash, { toValue: 0, duration: 450, useNativeDriver: true }).start();
  }, [price, flash]);

  const color = dir > 0 ? colors.up : dir < 0 ? colors.down : colors.text;
  return (
    <View
      style={[
        { alignSelf: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start' },
        style,
      ]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: 5, marginHorizontal: -4, backgroundColor: dir >= 0 ? colors.upDim : colors.downDim, opacity: flash },
        ]}
      />
      {split ? (
        <PriceText price={price} spec={spec} size={size} color={color} />
      ) : (
        <Text style={{ fontFamily: font.mono, fontSize: size, color, letterSpacing: -0.4 }}>{price ?? '—'}</Text>
      )}
    </View>
  );
}

// ---------------- Feed state ----------------

const STATE_META: Record<FeedState, { label: string; color: string }> = {
  live: { label: 'Live', color: colors.up },
  connecting: { label: 'Connecting', color: colors.accent },
  stale: { label: 'Delayed', color: colors.warn },
  idle: { label: 'Snapshot', color: colors.textMute },
  closed: { label: 'Closed', color: colors.textMute },
};

export function PulseDot({ color, size = 7, pulse = true }: { color: string; size?: number; pulse?: boolean }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!pulse) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [a, pulse]);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {pulse ? (
        <Animated.View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size,
            backgroundColor: color,
            opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
            transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          }}
        />
      ) : null}
      <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />
    </View>
  );
}

export function FeedBadge({ state, compact }: { state: FeedState | undefined; compact?: boolean }) {
  const m = STATE_META[state ?? 'connecting'];
  return (
    <View style={styles.feed}>
      <PulseDot color={m.color} size={6} pulse={state === 'live' || state === 'connecting'} />
      {!compact ? <Txt style={{ fontFamily: font.semibold, fontSize: 11, color: m.color }}>{m.label}</Txt> : null}
    </View>
  );
}

export function ChangePill({ value, style }: { value: string | null | undefined; style?: StyleProp<ViewStyle> }) {
  if (value === null || value === undefined) {
    return (
      <View style={[styles.pill, { backgroundColor: colors.surface3 }, style]}>
        <Txt style={styles.pillText} color={colors.textMute}>
          —
        </Txt>
      </View>
    );
  }
  const n = Number(value);
  const up = n >= 0;
  return (
    <View style={[styles.pill, { backgroundColor: up ? colors.upDim : colors.downDim }, style]}>
      <Txt style={styles.pillText} color={up ? colors.up : colors.down}>
        {up ? '+' : '−'}
        {Math.abs(n).toFixed(2)}%
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  feed: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { minWidth: 64, height: 26, borderRadius: 7, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: font.mono, fontSize: 12, letterSpacing: -0.3 },
});
