import { useQuery } from 'convex/react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Markdown } from '@/components/Markdown';
import { IconButton, Txt } from '@/components/ui';
import { api } from '@/lib/convex';
import { dayLabel } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { colors, space } from '@/theme';

const TYPES = ['terms', 'privacy', 'refund', 'simulator_notice'] as const;
type DocType = (typeof TYPES)[number];

/** A legal document (terms, privacy, refund policy, simulator notice), as published by XN Markets. */
export default function LegalDoc() {
  const insets = useSafeAreaInsets();
  const { type } = useLocalSearchParams<{ type: string }>();
  const valid = (TYPES as readonly string[]).includes(type ?? '');
  const doc = useQuery(api.legal.doc, valid ? { type: type as DocType } : 'skip');
  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" numberOfLines={1} style={{ fontSize: 20, flex: 1 }}>
          {doc?.title ?? ''}
        </Txt>
      </View>
      {!valid ? (
        <Txt v="small" style={{ padding: space.lg }}>
          Document not found.
        </Txt>
      ) : doc === undefined ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxxl }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xxxl }}>
          {doc.publishedAt ? (
            <Txt v="small" style={{ marginBottom: space.lg }}>
              Version {doc.version} · updated {dayLabel(doc.publishedAt)}
            </Txt>
          ) : null}
          <Markdown>{doc.bodyMarkdown}</Markdown>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
});
