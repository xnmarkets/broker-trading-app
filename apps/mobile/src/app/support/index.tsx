import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import { router } from 'expo-router';
import { FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, IconButton, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/convex';
import { timeAgo } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { CATEGORY_LABEL } from '@/lib/support';
import { useApp } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';

const STATUS: Record<string, { label: string; tone: 'neutral' | 'up' | 'warn' | 'accent' }> = {
  open: { label: 'Open', tone: 'warn' },
  pending: { label: 'Replied', tone: 'accent' },
  resolved: { label: 'Resolved', tone: 'up' },
};

/** Help & feedback: the user's tickets, a way to open one, and the support contacts. */
export default function Support() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const tickets = useQuery(api.support.mine, accountId ? { accountId } : 'skip');
  const cfg = useQuery(api.config.public);
  const support = cfg?.support;

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 20, flex: 1 }}>
          Help & feedback
        </Txt>
      </View>
      <FlatList
        data={tickets ?? []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxxl }}
        ListHeaderComponent={
          <View style={{ marginBottom: space.lg }}>
            <Button title="Ask a question or report a problem" icon="create-outline" size="lg" onPress={() => router.push('/support/new')} />
            {support && (support.email || support.whatsApp || support.phone) ? (
              <View style={styles.contacts}>
                {support.email ? <Contact icon="mail-outline" label={support.email} url={`mailto:${support.email}`} /> : null}
                {support.whatsApp ? <Contact icon="logo-whatsapp" label={support.whatsApp} url={`https://wa.me/${support.whatsApp.replace(/\D/g, '')}`} /> : null}
                {support.phone ? <Contact icon="call-outline" label={support.phone} url={`tel:${support.phone.replace(/\s/g, '')}`} /> : null}
              </View>
            ) : null}
            {tickets?.length ? (
              <Txt v="caption" style={{ marginTop: space.xxl, marginLeft: 4 }}>
                Your tickets
              </Txt>
            ) : null}
          </View>
        }
        renderItem={({ item: t }) => {
          const st = STATUS[t.status] ?? STATUS.open!;
          return (
            <Pressable onPress={() => router.push(`/support/${t.id}`)} style={({ pressed }) => [styles.ticket, pressed && { backgroundColor: colors.surface2 }]}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Txt numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text, flex: 1 }}>
                    {t.subject}
                  </Txt>
                  {t.awaitingUser ? <View style={styles.dot} /> : null}
                </View>
                <Txt v="small" style={{ marginTop: 3 }}>
                  {CATEGORY_LABEL[t.category] ?? t.category} · {timeAgo(t.updatedAt)}
                </Txt>
              </View>
              <Tag label={st.label} tone={st.tone} />
              <Ionicons name="chevron-forward" size={16} color={colors.textMute} />
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        ListEmptyComponent={
          tickets === undefined ? null : (
            <EmptyState icon="chatbubbles-outline" title="No tickets yet" body="Questions about your account, Pro, or something not working? Our team replies here and in your inbox." />
          )
        }
      />
    </View>
  );
}

function Contact({ icon, label, url }: { icon: keyof typeof Ionicons.glyphMap; label: string; url: string }) {
  return (
    <Pressable onPress={() => void Linking.openURL(url)} style={({ pressed }) => [styles.contact, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={16} color={colors.accent} />
      <Txt v="label" color={colors.text} numberOfLines={1} style={{ flex: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  contacts: {
    marginTop: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: space.lg,
  },
  contact: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: 46 },
  ticket: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});
