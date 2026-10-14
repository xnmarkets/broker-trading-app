import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, IconButton, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { goBack } from '@/lib/nav';
import { CATEGORY_LABEL } from '@/lib/support';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

type Category = 'account' | 'trading' | 'pro' | 'bug' | 'feedback' | 'other';
const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

export default function NewTicket() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const [category, setCategory] = useState<Category | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = !!category && subject.trim().length >= 3 && message.trim().length >= 5;

  const submit = async () => {
    if (!accountId || !category) return;
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.support.create, { accountId, category, subject, message });
      if (!res.ok) throw new Error(res.message);
      toast({ tone: 'success', title: 'Ticket sent', body: 'We’ll reply here and in your inbox.' });
      router.replace(`/support/${res.ticketId}`);
    } catch (e) {
      setError((e as Error).message || 'Couldn’t send your ticket. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ fontSize: 20 }}>
          New ticket
        </Txt>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xxxl }} keyboardShouldPersistTaps="handled">
        <Txt v="caption" style={{ marginBottom: space.sm, marginLeft: 4 }}>
          What’s it about?
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {CATEGORIES.map((c) => (
            <Chip key={c} label={CATEGORY_LABEL[c]!} active={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>

        <Txt v="caption" style={{ marginTop: space.xl, marginBottom: space.sm, marginLeft: 4 }}>
          Subject
        </Txt>
        <TextInput value={subject} onChangeText={setSubject} maxLength={100} placeholder="A short summary" placeholderTextColor={colors.textMute} style={styles.input} />

        <Txt v="caption" style={{ marginTop: space.xl, marginBottom: space.sm, marginLeft: 4 }}>
          Message
        </Txt>
        <TextInput
          value={message}
          onChangeText={setMessage}
          maxLength={4000}
          multiline
          textAlignVertical="top"
          placeholder="Tell us what happened. For trades, include the symbol and roughly when."
          placeholderTextColor={colors.textMute}
          style={[styles.input, { minHeight: 160, paddingTop: space.md }]}
        />

        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
        <Button title="Send" icon="send" size="lg" disabled={!ok} loading={busy} style={{ marginTop: space.xl }} onPress={() => void submit()} />
        <Txt v="small" style={{ marginTop: space.md, textAlign: 'center', fontSize: 11.5, lineHeight: 16 }}>
          Our team can help with the app and your account. We can’t give investment advice or trading tips.
        </Txt>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  input: {
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: font.regular,
    fontSize: 15,
  },
});
