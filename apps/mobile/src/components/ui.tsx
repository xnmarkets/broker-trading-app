import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { colors, font, radius, space } from '@/theme';

// ---------------- Text ----------------

const variants = StyleSheet.create({
  display: { fontFamily: font.bold, fontSize: 34, letterSpacing: -1, color: colors.text },
  title: { fontFamily: font.bold, fontSize: 24, letterSpacing: -0.6, color: colors.text },
  heading: { fontFamily: font.semibold, fontSize: 17, letterSpacing: -0.2, color: colors.text },
  body: { fontFamily: font.regular, fontSize: 15, color: colors.text },
  bodyMed: { fontFamily: font.medium, fontSize: 15, color: colors.text },
  label: { fontFamily: font.medium, fontSize: 13, color: colors.textDim },
  small: { fontFamily: font.regular, fontSize: 12.5, color: colors.textMute },
  caption: {
    fontFamily: font.semibold,
    fontSize: 10.5,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: colors.textMute,
  },
  mono: { fontFamily: font.mono, fontSize: 15, color: colors.text, letterSpacing: -0.3 },
  monoSmall: { fontFamily: font.mono, fontSize: 12.5, color: colors.textDim, letterSpacing: -0.2 },
});

export type TxtVariant = keyof typeof variants;

export function Txt({
  v = 'body',
  color,
  style,
  ...rest
}: TextProps & { v?: TxtVariant; color?: string; style?: StyleProp<TextStyle> }) {
  return <Text {...rest} style={[variants[v], color ? { color } : null, style]} />;
}

// ---------------- Layout ----------------

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[styles.card, padded && { padding: space.lg }, style]}>{children}</View>;
}

export function Row({ children, style, gap = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export const Divider = ({ style }: { style?: StyleProp<ViewStyle> }) => (
  <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }, style]} />
);

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: space.md, marginTop: space.xxl }}>
      <Txt v="heading">{title}</Txt>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10}>
          <Txt v="label" color={colors.accent}>
            {action}
          </Txt>
        </Pressable>
      ) : null}
    </Row>
  );
}

// ---------------- Buttons ----------------

type ButtonTone = 'primary' | 'buy' | 'sell' | 'secondary' | 'ghost' | 'danger';

const toneStyle: Record<ButtonTone, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.accentStrong, fg: '#fff' },
  buy: { bg: colors.upStrong, fg: '#04140E' },
  sell: { bg: colors.downStrong, fg: '#fff' },
  secondary: { bg: colors.surface3, fg: colors.text, border: colors.borderStrong },
  ghost: { bg: 'transparent', fg: colors.textDim },
  danger: { bg: colors.downDim, fg: colors.down },
};

export function Button({
  title,
  tone = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  style,
  haptic = true,
  onPress,
  ...rest
}: Omit<PressableProps, 'style'> & {
  title: string;
  tone?: ButtonTone;
  icon?: ComponentProps<typeof Ionicons>['name'];
  loading?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  haptic?: boolean;
}) {
  const t = toneStyle[tone];
  const h = size === 'lg' ? 54 : size === 'sm' ? 36 : 46;
  return (
    <Pressable
      {...rest}
      disabled={disabled || loading}
      onPress={(e) => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(e);
      }}
      style={({ pressed }) => [
        styles.button,
        {
          height: h,
          backgroundColor: t.bg,
          borderColor: t.border ?? 'transparent',
          borderWidth: t.border ? StyleSheet.hairlineWidth : 0,
          opacity: disabled ? 0.4 : pressed ? 0.82 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
          paddingHorizontal: size === 'sm' ? space.md : space.lg,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={t.fg} size="small" />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 15 : 18} color={t.fg} /> : null}
          <Txt style={{ fontFamily: font.semibold, fontSize: size === 'sm' ? 13 : 15, color: t.fg }}>{title}</Txt>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  name,
  onPress,
  color = colors.textDim,
  size = 20,
  badge,
  style,
}: {
  name: ComponentProps<typeof Ionicons>['name'];
  onPress?: () => void;
  color?: string;
  size?: number;
  badge?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.6 : 1 }, style]}>
      <Ionicons name={name} size={size} color={color} />
      {badge ? (
        <View style={styles.badge}>
          <Txt style={{ fontFamily: font.bold, fontSize: 9.5, color: '#fff' }}>{badge > 9 ? '9+' : badge}</Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

// ---------------- Chips & segmented ----------------

export function Chip({
  label,
  active,
  onPress,
  icon,
  style,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active && { backgroundColor: colors.accentDim, borderColor: 'rgba(138,123,255,0.45)' },
        { opacity: pressed ? 0.7 : 1 },
        style,
      ]}>
      {icon ? <Ionicons name={icon} size={13} color={active ? colors.accent : colors.textDim} /> : null}
      <Txt style={{ fontFamily: font.semibold, fontSize: 12.5, color: active ? colors.text : colors.textDim }}>{label}</Txt>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: Array<{ value: T; label: string; count?: number }>;
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.segmented, style]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(o.value);
            }}
            style={[styles.segment, active && styles.segmentActive]}>
            <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: active ? colors.text : colors.textMute }}>
              {o.label}
            </Txt>
            {o.count ? (
              <View style={[styles.count, active && { backgroundColor: colors.accentStrong }]}>
                <Txt style={{ fontFamily: font.bold, fontSize: 10, color: active ? '#fff' : colors.textDim }}>{o.count}</Txt>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Tag({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'up' | 'down' | 'warn' | 'accent' }) {
  const map = {
    neutral: [colors.surface3, colors.textDim],
    up: [colors.upDim, colors.up],
    down: [colors.downDim, colors.down],
    warn: [colors.warnDim, colors.warn],
    accent: [colors.accentDim, colors.accent],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Txt style={{ fontFamily: font.bold, fontSize: 10, letterSpacing: 0.6, color: fg }}>{label.toUpperCase()}</Txt>
    </View>
  );
}

// ---------------- States ----------------

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={26} color={colors.textDim} />
      </View>
      <Txt v="heading" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {body ? (
        <Txt v="small" style={{ textAlign: 'center', marginTop: 6, lineHeight: 18, maxWidth: 280 }}>
          {body}
        </Txt>
      ) : null}
      {action ? <View style={{ marginTop: space.lg }}>{action}</View> : null}
    </View>
  );
}

export function Stat({ label, value, color, align = 'left' }: { label: string; value: string; color?: string; align?: 'left' | 'right' }) {
  return (
    <View style={{ alignItems: align === 'right' ? 'flex-end' : 'flex-start', flex: 1 }}>
      <Txt v="caption">{label}</Txt>
      <Txt v="mono" numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 5, fontSize: 14.5, color: color ?? colors.text }}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  button: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.down,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  segment: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  segmentActive: { backgroundColor: colors.surface3 },
  count: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
  },
  tag: { paddingHorizontal: 7, height: 19, borderRadius: 5, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: space.xl },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
