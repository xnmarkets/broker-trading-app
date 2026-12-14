import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Txt } from '@/components/ui';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** Copies text with a haptic tap and a toast; `copied` stays true for 2 seconds after. */
export function useCopy(label: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    toast({ tone: 'success', title: `${label} copied` });
  };
  return { copied, copy };
}

/** Small "Copy" / "Copied ✓" pill. */
export function CopyPill({ copied, compact }: { copied: boolean; compact?: boolean }) {
  const tint = copied ? colors.up : colors.accent;
  return (
    <View style={[styles.pill, compact && styles.pillCompact, copied && styles.pillDone]}>
      <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={compact ? 13 : 15} color={tint} />
      {compact ? null : <Txt style={[styles.pillText, { color: tint }]}>{copied ? 'Copied' : 'Copy'}</Txt>}
    </View>
  );
}

/** A value in a box with a Copy button; tapping anywhere on it copies the value. */
export function CopyField({ value, label, textStyle, style }: { value: string; label: string; textStyle?: StyleProp<TextStyle>; style?: StyleProp<ViewStyle> }) {
  const { copied, copy } = useCopy(label);
  return (
    <Pressable
      onPress={() => void copy(value)}
      accessibilityRole="button"
      accessibilityLabel={`Copy ${label.toLowerCase()}`}
      style={({ pressed }) => [styles.box, style, pressed && { opacity: 0.75 }]}
    >
      <Txt style={[styles.value, textStyle]}>{value}</Txt>
      <CopyPill copied={copied} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.md,
    paddingVertical: 10,
    paddingLeft: space.md,
    paddingRight: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  value: { flex: 1, fontFamily: font.mono, fontSize: 13.5, lineHeight: 19, color: colors.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: colors.accentDim },
  pillCompact: { paddingHorizontal: 6, paddingVertical: 5 },
  pillDone: { backgroundColor: colors.upDim },
  pillText: { fontFamily: font.semibold, fontSize: 12.5 },
});
