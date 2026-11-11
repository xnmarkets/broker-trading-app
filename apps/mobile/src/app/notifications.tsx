import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '@/lib/nav';
import type { AppNotification } from '@protrade/shared';
import { EmptyState, IconButton, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { timeAgo } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, font, space } from '@/theme';

const KIND: Record<AppNotification['kind'], { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  order_filled: { icon: 'checkmark-circle', color: colors.up },
  pending_triggered: { icon: 'flash', color: colors.up },
  position_closed: { icon: 'exit-outline', color: colors.accent },
  tp_hit: { icon: 'trophy-outline', color: colors.up },
  sl_hit: { icon: 'shield-outline', color: colors.down },
  margin_call: { icon: 'warning', color: colors.warn },
  stop_out: { icon: 'alert-circle', color: colors.down },
  order_cancelled: { icon: 'close-circle-outline', color: colors.textDim },
  order_rejected: { icon: 'close-circle', color: colors.down },
  order_expired: { icon: 'time-outline', color: colors.textDim },
  funds_added: { icon: 'wallet-outline', color: colors.up },
  funds_withdrawn: { icon: 'arrow-up-circle-outline', color: colors.accent },
  account_reset: { icon: 'refresh', color: colors.warn },
  pro_activated: { icon: 'sparkles', color: colors.accent },
  pro_granted: { icon: 'gift-outline', color: colors.accent },
  admin_message: { icon: 'chatbubble-ellipses-outline', color: colors.accent },
  announcement: { icon: 'megaphone-outline', color: colors.warn },
  support_reply: { icon: 'help-buoy-outline', color: colors.up },
  kyc_approved: { icon: 'shield-checkmark-outline', color: colors.up },
  kyc_rejected: { icon: 'alert-circle-outline', color: colors.down },
};

type Item = NonNullable<ReturnType<typeof useQuery<typeof api.accounts.notifications>>>['items'][number];

/** Where tapping a notification goes: its deep link, else the symbol or screen it's about. */
function open(n: Item) {
  if (n.route) router.push(n.route as Href);
  else if (n.symbol) router.push(`/symbol/${n.symbol}`);
  else if (n.kind === 'pro_activated' || n.kind === 'pro_granted') router.push('/pro');
  else if (n.kind === 'support_reply' && n.refId) router.push(`/support/${n.refId}`);
}

export default function Notifications() {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const q = useQuery(api.accounts.notifications, accountId ? { accountId } : 'skip');
  // Keep the "new" highlight for what was unread when the inbox opened, even after marking read.
  const [freshIds, setFreshIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!q || freshIds) return;
    setFreshIds(new Set(q.items.filter((n) => !n.read).map((n) => n.id)));
  }, [q, freshIds]);

  // Opening the inbox marks everything read.
  useEffect(() => {
    if (!accountId || !q?.unread) return;
    const t = setTimeout(() => void convex.mutation(api.accounts.markRead, { accountId }), 800);
    return () => clearTimeout(t);
  }, [accountId, q?.unread]);

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt v="title" style={{ flex: 1, fontSize: 20 }}>
          Notifications
        </Txt>
        <Pressable
          hitSlop={8}
          onPress={() => {
            if (!accountId) return;
            setFreshIds(new Set());
            void convex.mutation(api.accounts.markRead, { accountId });
          }}>
          <Txt v="label" color={colors.accent}>
            Mark all read
          </Txt>
        </Pressable>
      </View>
      <FlatList
        data={q?.items ?? []}
        keyExtractor={(n) => n.id}
        renderItem={({ item: n }) => {
          const k = KIND[n.kind];
          const fresh = !n.read || !!freshIds?.has(n.id);
          return (
            <Pressable
              onPress={() => open(n)}
              style={({ pressed }) => [styles.row, fresh && { backgroundColor: 'rgba(138,123,255,0.05)' }, pressed && { backgroundColor: colors.surface2 }]}>
              <View style={[styles.icon, { backgroundColor: `${k.color}1F` }]}>
                <Ionicons name={k.icon} size={18} color={k.color} />
              </View>
              <View style={{ flex: 1, marginLeft: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Txt style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text, flex: 1 }}>{n.title}</Txt>
                  <Txt v="small" style={{ fontSize: 11 }}>
                    {timeAgo(n.createdAt)}
                  </Txt>
                  {fresh ? <View style={styles.dot} /> : null}
                </View>
                <Txt v="small" color={colors.textDim} style={{ marginTop: 3, lineHeight: 17, fontSize: 12.5 }}>
                  {n.body}
                </Txt>
              </View>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        ListEmptyComponent={
          q === undefined ? null : (
            <EmptyState icon="notifications-off-outline" title="All quiet" body="Fills, SL/TP hits, margin calls, support replies and messages from XN Markets show up here." />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space.lg, paddingVertical: 14 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 70 },
});
