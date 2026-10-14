import { Ionicons } from '@expo/vector-icons';
import { useConvexAuth, useQuery } from 'convex/react';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/lib/convex';
import { load, save } from '@/lib/storage';
import { useApp } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';
import { Txt } from './ui';

/** The newest announcement for this user on Home. Each one can be dismissed for good. */
export function AnnouncementBanner() {
  const accountId = useApp((s) => s.accountId);
  const { isAuthenticated } = useConvexAuth();
  const rows = useQuery(api.config.announcements, isAuthenticated && accountId ? { accountId } : {});
  const [dismissed, setDismissed] = useState<string[] | null>(null);

  useEffect(() => {
    void load<string[]>('dismissedBanners', []).then(setDismissed);
  }, []);

  if (!rows || dismissed === null) return null;
  const a = rows.find((r) => !dismissed.includes(r.id));
  if (!a) return null;

  const dismiss = () => {
    // Keep the list short: only ids that could still show matter.
    const next = [...dismissed, a.id].slice(-50);
    setDismissed(next);
    void save('dismissedBanners', next);
  };

  return (
    <LinearGradient colors={['rgba(111,92,246,0.30)', 'rgba(111,92,246,0.10)', colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      <Pressable onPress={dismiss} hitSlop={10} style={styles.close} accessibilityLabel="Dismiss announcement">
        <Ionicons name="close" size={16} color={colors.textDim} />
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingRight: space.xl }}>
        <Ionicons name="megaphone-outline" size={16} color={colors.accent} />
        <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text, flex: 1 }}>{a.title}</Txt>
      </View>
      <Txt v="small" color={colors.textDim} style={{ marginTop: 6, lineHeight: 18, fontSize: 13 }}>
        {a.body}
      </Txt>
      {a.ctaLabel && a.ctaRoute ? (
        <Pressable onPress={() => router.push(a.ctaRoute as Href)} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.8 }]}>
          <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: '#fff' }}>{a.ctaLabel}</Txt>
        </Pressable>
      ) : null}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: space.lg,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(138,123,255,0.35)',
    overflow: 'hidden',
  },
  close: { position: 'absolute', top: space.md, right: space.md, zIndex: 1 },
  cta: {
    alignSelf: 'flex-start',
    marginTop: space.md,
    height: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.accentStrong,
    justifyContent: 'center',
  },
});
