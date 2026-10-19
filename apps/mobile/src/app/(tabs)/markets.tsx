import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SymbolType } from '@protrade/shared';
import { ConnectionBanner, SymbolRow } from '@/components/chrome';
import { Chip, EmptyState, Txt } from '@/components/ui';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

type Filter = 'all' | 'fav' | SymbolType;

const FILTERS: Array<{ value: Filter; label: string; icon?: keyof typeof Ionicons.glyphMap }> = [
  { value: 'all', label: 'All' },
  { value: 'fav', label: 'Favorites', icon: 'star' },
  { value: 'forex', label: 'Forex' },
  { value: 'metal', label: 'Metals' },
  { value: 'energy', label: 'Energy' },
  { value: 'crypto', label: 'Crypto' },
];

export default function Markets() {
  const insets = useSafeAreaInsets();
  const specs = useApp((s) => s.specs);
  const order = useApp((s) => s.symbolOrder);
  const favorites = useApp((s) => s.favorites);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const status = useApp((s) => s.status);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const list = useMemo(() => {
    const q = query.trim().toUpperCase();
    return order.filter((sym) => {
      const spec = specs[sym];
      if (!spec) return false;
      if (filter === 'fav' && !favorites.includes(sym)) return false;
      if (filter !== 'all' && filter !== 'fav' && spec.type !== filter) return false;
      return !q || sym.includes(q) || spec.name.toUpperCase().includes(q);
    });
  }, [order, specs, favorites, filter, query]);

  const capped = status?.maxLiveSymbols != null && status.maxLiveSymbols < order.length;

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Txt v="title">Markets</Txt>
        <Txt v="small" style={{ marginTop: 2 }}>
          {order.length} instruments · tap to trade, long-press to favorite
        </Txt>
      </View>
      <ConnectionBanner />

      <View style={styles.search}>
        <Ionicons name="search" size={17} color={colors.textMute} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search EURUSD, gold, bitcoin…"
          placeholderTextColor={colors.textFaint}
          autoCapitalize="characters"
          autoCorrect={false}
          style={styles.searchInput}
        />
        {query ? <Ionicons name="close-circle" size={17} color={colors.textMute} onPress={() => setQuery('')} /> : null}
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => (
            <Chip key={f.value} label={f.label} icon={f.icon} active={filter === f.value} onPress={() => setFilter(f.value)} />
          ))}
        </ScrollView>
      </View>

      {capped ? (
        <View style={styles.planNote}>
          <Ionicons name="flash-outline" size={14} color={colors.accent} />
          <Txt v="small" color={colors.textDim} style={{ flex: 1, fontSize: 11.5, lineHeight: 16 }}>
            Data plan streams {status!.maxLiveSymbols} symbols at once. Open any market to stream it live; others show their
            last snapshot.
          </Txt>
        </View>
      ) : null}

      <View style={styles.colHead}>
        <Txt v="caption" style={{ flex: 1 }}>
          Symbol
        </Txt>
        <Txt v="caption" style={{ marginRight: 20 }}>
          Bid / Ask
        </Txt>
        <Txt v="caption" style={{ width: 64, textAlign: 'center' }}>
          Day
        </Txt>
      </View>

      <FlatList
        data={list}
        keyExtractor={(s) => s}
        renderItem={({ item }) => (
          <SymbolRow
            symbol={item}
            onLongPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              const on = !favorites.includes(item);
              toggleFavorite(item);
              toast({ tone: 'info', title: on ? `${item} added to watchlist` : `${item} removed from watchlist` });
            }}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingBottom: space.xxxl }}
        ListEmptyComponent={
          order.length === 0 ? (
            <EmptyState icon="pulse" title="Loading markets…" body="Waiting for the live price stream." />
          ) : (
            <EmptyState
              icon={filter === 'fav' ? 'star-outline' : 'search'}
              title={filter === 'fav' ? 'No favorites yet' : 'No matches'}
              body={filter === 'fav' ? 'Long-press any market to add it to your watchlist.' : `Nothing matches “${query}”.`}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: space.lg,
    marginTop: space.sm,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 14.5, paddingVertical: 0 },
  chips: { paddingHorizontal: space.lg, gap: space.sm, paddingVertical: space.md },
  planNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.accentDim,
  },
  colHead: {
    flexDirection: 'row',
    paddingHorizontal: space.lg,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 66 },
});
