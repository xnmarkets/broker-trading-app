import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ACCOUNT_TYPE_INFO, dec, MAX_TRADING_WALLETS, type WalletSummary } from '@protrade/shared';
import { api, convex } from '@/lib/convex';
import { usd } from '@/lib/format';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { canOpenWallet, switchMode, switchWallet, walletLabel } from '@/lib/wallets';
import { colors, font, pnlColor, radius, space } from '@/theme';
import { Sheet } from './Sheet';
import { Button, EmptyState, Segmented, Tag, Txt } from './ui';

type Tab = 'real' | 'demo' | 'archive';

/**
 * The wallet switcher: Real, Demo and Archive tabs, one card per trading wallet with its open
 * positions, balance and floating P/L. Picking a card trades on it; idle live wallets can be
 * archived, and archived ones enabled again.
 */
export function AccountSwitcherSheet({
  visible,
  onClose,
  wallets,
  onCreate,
}: {
  visible: boolean;
  onClose: () => void;
  wallets: WalletSummary[];
  onCreate: () => void;
}) {
  const activeId = useApp((s) => s.accountId);
  const active = wallets.find((w) => w.id === activeId);
  const [tab, setTab] = useState<Tab>('real');
  const [wasVisible, setWasVisible] = useState(visible);
  const [busy, setBusy] = useState<string | null>(null);

  // Opens on the tab of the wallet being traded.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setTab(active?.archived ? 'archive' : active?.demo ? 'demo' : 'real');
  }

  const trading = wallets.filter((w) => w.kind !== 'fiat');
  const lists: Record<Tab, WalletSummary[]> = {
    real: trading.filter((w) => !w.demo && !w.archived),
    demo: trading.filter((w) => w.demo && !w.archived),
    archive: trading.filter((w) => w.archived),
  };
  const shown = lists[tab];

  const pick = (w: WalletSummary) => {
    void Haptics.selectionAsync();
    void switchWallet(w.id);
    onClose();
  };

  const run = async (id: string, fn: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    setBusy(id);
    try {
      const res = await fn();
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: done });
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t do that', body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const archive = (w: WalletSummary) =>
    Alert.alert(
      `Archive ${walletLabel(w)}?`,
      'It moves to the Archive tab and can’t trade until you enable it again. Its balance stays in it, and you can still transfer it out.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Archive', style: 'destructive', onPress: () => void run(w.id, () => convex.mutation(api.accounts.archiveWallet, { accountId: w.id }), 'Wallet archived') },
      ],
    );

  const footer =
    tab === 'real' ? (
      <Button
        title={canOpenWallet(wallets) ? 'Add account' : `Limit of ${MAX_TRADING_WALLETS} wallets reached`}
        icon="add"
        tone="secondary"
        size="lg"
        disabled={!canOpenWallet(wallets)}
        onPress={onCreate}
      />
    ) : undefined;

  return (
    <Sheet visible={visible} onClose={onClose} title="Accounts" footer={footer}>
      <Segmented<Tab>
        options={[
          { value: 'real', label: 'Real', count: lists.real.length },
          { value: 'demo', label: 'Demo' },
          { value: 'archive', label: 'Archive', count: lists.archive.length || undefined },
        ]}
        value={tab}
        onChange={setTab}
        style={{ marginBottom: space.md }}
      />
      <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }}>
        {shown.map((w) => (
          <AccountCard
            key={w.id}
            w={w}
            selected={w.id === activeId}
            busy={busy === w.id}
            onPress={w.archived ? undefined : () => pick(w)}
            // The wallet being traded can't be archived from under the user; switch away first.
            onArchive={!w.archived && !w.demo && w.id !== activeId && w.openPositions === 0 && lists.real.length > 1 ? () => archive(w) : undefined}
            onEnable={w.archived ? () => void run(w.id, () => convex.mutation(api.accounts.restoreWallet, { accountId: w.id }), 'Wallet enabled') : undefined}
            onHistory={
              w.archived
                ? () => {
                    onClose();
                    router.push({ pathname: '/history', params: { wallet: w.id } });
                  }
                : undefined
            }
          />
        ))}
        {shown.length === 0 ? (
          tab === 'demo' ? (
            <EmptyState
              icon="school-outline"
              title="No demo account yet"
              body="Practise with virtual money, kept apart from your live wallets."
              action={
                <Button
                  title="Open demo account"
                  onPress={() => {
                    onClose();
                    void switchMode('demo', wallets).catch((e: Error) => toast({ tone: 'error', title: 'Couldn’t open demo', body: e.message }));
                  }}
                />
              }
            />
          ) : tab === 'archive' ? (
            <EmptyState icon="archive-outline" title="Nothing archived" body="Archive a live wallet you don’t use to tidy up this list. You can enable it again any time." />
          ) : (
            <EmptyState icon="wallet-outline" title="No live wallets" body="Add an account to start trading." />
          )
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

function AccountCard({
  w,
  selected,
  busy,
  onPress,
  onArchive,
  onEnable,
  onHistory,
}: {
  w: WalletSummary;
  selected: boolean;
  busy: boolean;
  onPress?: () => void;
  onArchive?: () => void;
  onEnable?: () => void;
  onHistory?: () => void;
}) {
  const floating = dec(w.equity).minus(w.balance);
  const type = w.accountType ? ACCOUNT_TYPE_INFO[w.accountType].name : 'Standard';
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && onPress && { opacity: 0.85 }]}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <Txt style={{ fontFamily: font.monoBold, fontSize: 16, color: colors.text }}>{w.number}</Txt>
          <Txt v="small" style={{ fontSize: 11.5 }}>
            {w.openPositions === 0 ? 'No open position' : `${w.openPositions} open position${w.openPositions === 1 ? '' : 's'}`}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <Tag label={w.demo ? `Demo · ${type}` : type} tone={w.demo ? 'warn' : 'accent'} />
          {w.label ? (
            <Txt v="small" numberOfLines={1} style={{ fontSize: 11.5, flexShrink: 1 }}>
              {walletLabel(w)}
            </Txt>
          ) : null}
          {w.archived ? <Tag label="Archived" /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 10 }}>
          <Txt style={{ fontFamily: font.monoBold, fontSize: 19, color: colors.text }}>{usd(w.equity)}</Txt>
          <Txt style={{ fontFamily: font.mono, fontSize: 11.5, color: floating.isZero() ? colors.textMute : pnlColor(floating.toFixed(2)) }}>
            {usd(floating.toFixed(2), { sign: !floating.isZero() })}
          </Txt>
        </View>
      </View>

      {w.archived ? (
        <View style={{ alignItems: 'flex-end', gap: 8 }}>
          <Button title="Enable" size="sm" loading={busy} onPress={onEnable} />
          <Pressable onPress={onHistory} hitSlop={8}>
            <Txt style={{ fontFamily: font.semibold, fontSize: 12.5, color: colors.textDim }}>History</Txt>
          </Pressable>
        </View>
      ) : (
        <View style={{ alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch' }}>
          <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? colors.accent : colors.textMute} />
          {onArchive ? (
            <Pressable onPress={onArchive} hitSlop={8} disabled={busy} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="archive-outline" size={13} color={colors.textMute} />
              <Txt style={{ fontFamily: font.medium, fontSize: 11.5, color: colors.textMute }}>{busy ? '…' : 'Archive'}</Txt>
            </Pressable>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardSelected: { borderColor: colors.accent, backgroundColor: colors.accentDim },
});
