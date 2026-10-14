import { useQuery } from 'convex/react';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, IconButton, Tag, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { timeAgo } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { CATEGORY_LABEL } from '@/lib/support';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

/** One ticket: the conversation with support, and a reply box. */
export default function Ticket() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = useApp((s) => s.accountId);
  const t = useQuery(api.support.thread, accountId && id ? { accountId, ticketId: id } : 'skip');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);

  const send = async () => {
    if (!accountId || !id || !body.trim()) return;
    setBusy(true);
    try {
      const res = await convex.mutation(api.support.reply, { accountId, ticketId: id, body });
      if (!res.ok) throw new Error(res.message);
      setBody('');
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t send', body: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <View style={{ flex: 1 }}>
          <Txt numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 16, color: colors.text }}>
            {t?.subject ?? 'Ticket'}
          </Txt>
          {t ? (
            <Txt v="small" style={{ fontSize: 11.5 }}>
              {CATEGORY_LABEL[t.category] ?? t.category}
            </Txt>
          ) : null}
        </View>
        {t ? <Tag label={t.status === 'resolved' ? 'Resolved' : t.status === 'pending' ? 'Replied' : 'Open'} tone={t.status === 'resolved' ? 'up' : t.status === 'pending' ? 'accent' : 'warn'} /> : null}
      </View>

      {t === undefined ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxxl }} />
      ) : t === null ? (
        <EmptyState icon="alert-circle-outline" title="Ticket not found" body="It may have been closed. Open Help & feedback to see your tickets." />
      ) : (
        <ScrollView ref={scroll} contentContainerStyle={{ padding: space.lg, gap: space.md }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          {t.messages.map((m) => {
            const mine = m.from === 'user';
            return (
              <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
                <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                  <Txt style={{ fontSize: 14.5, lineHeight: 20, color: mine ? '#fff' : colors.text }}>{m.body}</Txt>
                </View>
                <Txt v="small" style={{ fontSize: 11, marginTop: 4 }}>
                  {mine ? 'You' : 'XN Markets support'} · {timeAgo(m.createdAt)}
                </Txt>
              </View>
            );
          })}
          {t.status === 'resolved' ? (
            <Txt v="small" style={{ textAlign: 'center', marginTop: space.sm }}>
              Marked resolved. Reply below if you still need help and we’ll reopen it.
            </Txt>
          ) : null}
        </ScrollView>
      )}

      {t ? (
        <View style={[styles.composer, { paddingBottom: insets.bottom + space.sm }]}>
          <TextInput
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={4000}
            placeholder="Write a reply"
            placeholderTextColor={colors.textMute}
            style={styles.input}
          />
          <IconButton name={busy ? 'hourglass-outline' : 'send'} color={body.trim() ? colors.accent : colors.textFaint} onPress={busy ? undefined : () => void send()} />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  bubble: { maxWidth: '85%', paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.lg },
  mine: { backgroundColor: colors.accentStrong, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.surface2, borderBottomLeftRadius: 4 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 42,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: font.regular,
    fontSize: 15,
  },
});
