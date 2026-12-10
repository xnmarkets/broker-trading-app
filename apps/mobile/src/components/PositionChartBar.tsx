import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { closePriceFor, commissionSides, dec, pnlUsd, pointOf, validateStops, type LivePosition, type SymbolSpec } from '@protrade/shared';
import type { ChartEdit } from '@/chart/PriceChart';
import { api, convex } from '@/lib/convex';
import { lotsLabel, usd } from '@/lib/format';
import { useApp, useQuote } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, pnlColor, radius, space } from '@/theme';
import { Button, Txt } from './ui';

const rates = (s: string) => useApp.getState().quotes[s];

/** What the chart needs to drag and label one of this position's stop lines. */
export function chartEditFor(spec: SymbolSpec, pos: LivePosition, kind: 'sl' | 'tp', price: string | null): ChartEdit {
  // P/L is linear in price, so one unit of price move gives the slope the chart labels the line with.
  const at = (px: string) => pnlUsd({ spec, side: pos.side, lots: pos.lots, openPrice: pos.openPrice, closePrice: px, rates });
  const k = at(dec(pos.openPrice).plus(1).toString()).minus(at(pos.openPrice)).toNumber();
  const costs = commissionSides(pos.commissionPerSide, pos.lots).total.minus(pos.swap).toNumber();
  return { id: pos.id, kind, side: pos.side, price, open: pos.openPrice, k, costs, point: Number(pointOf(spec)) };
}

/**
 * The bar under the chart for the position picked on it (or in the strip): Modify opens the full
 * sheet; SL / TP put that line on the chart to drag, then Save sets it.
 */
export function PositionChartBar({
  spec,
  pos,
  editing,
  editPrice,
  onEdit,
  onModify,
  onDismiss,
}: {
  spec: SymbolSpec;
  pos: LivePosition;
  editing: 'sl' | 'tp' | null;
  editPrice: string | null;
  onEdit: (kind: 'sl' | 'tp' | null) => void;
  onModify: () => void;
  onDismiss: () => void;
}) {
  const accountId = useApp((s) => s.accountId);
  const q = useQuote(spec.symbol);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const tradable = q?.state === 'live';
  const buy = pos.side === 'buy';

  const send = async (sl: string | null, tp: string | null, what: string) => {
    if (!accountId) return;
    const res = await convex.mutation(api.trading.modifyPosition, { accountId, positionId: pos.id, sl, tp });
    if (!res.ok) throw new Error(res.message);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast({ tone: 'success', title: what, body: `${pos.symbol} #${pos.ticket}` });
    onEdit(null);
  };

  if (!editing) {
    return (
      <View style={styles.bar}>
        <View style={{ flex: 1 }}>
          <Txt numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 12, color: buy ? colors.up : colors.down }}>
            {pos.side.toUpperCase()} {lotsLabel(pos.lots)}
          </Txt>
          <Txt style={{ fontFamily: font.monoBold, fontSize: 15, color: pnlColor(pos.pnl), marginTop: 2 }}>{usd(pos.pnl, { sign: true })}</Txt>
        </View>
        <Pressable onPress={onModify} style={styles.modify} hitSlop={6}>
          <Txt style={{ fontFamily: font.bold, fontSize: 12, color: colors.text }}>MODIFY</Txt>
        </Pressable>
        <StopButton label="SL" color={colors.down} set={!!pos.sl} onPress={() => onEdit('sl')} />
        <StopButton label="TP" color={colors.up} set={!!pos.tp} onPress={() => onEdit('tp')} />
        <Pressable onPress={onDismiss} hitSlop={10} style={{ paddingLeft: 4 }}>
          <Ionicons name="close" size={20} color={colors.textMute} />
        </Pressable>
      </View>
    );
  }

  const label = editing === 'sl' ? 'Stop loss' : 'Take profit';
  const current = editing === 'sl' ? pos.sl : pos.tp;
  const price = editPrice ? dec(editPrice).toFixed(spec.digits) : null;
  const sl = editing === 'sl' ? price : pos.sl;
  const tp = editing === 'tp' ? price : pos.tp;
  const ref = q ? closePriceFor(pos.side, q) : null;
  const bad = price && ref ? validateStops({ spec, side: pos.side, ref, sl, tp }) === editing.toUpperCase() : false;
  // The limit the line has to clear: below the market for a buy's SL, above it for its TP, mirrored for a sell.
  const gap = dec(pointOf(spec)).mul(spec.stopsLevelPoints);
  const below = (editing === 'sl') === buy;
  const bound = ref ? (below ? dec(ref).minus(gap) : dec(ref).plus(gap)).toFixed(spec.digits) : null;
  const projected = price
    ? pnlUsd({ spec, side: pos.side, lots: pos.lots, openPrice: pos.openPrice, closePrice: price, rates }).minus(
        commissionSides(pos.commissionPerSide, pos.lots).total.minus(pos.swap),
      )
    : null;

  return (
    <View style={[styles.bar, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={[styles.dot, { backgroundColor: editing === 'sl' ? colors.down : colors.up }]} />
        <View style={{ flex: 1 }}>
          <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text }}>
            {label} {price ?? '…'}
            {projected ? (
              <Txt style={{ fontFamily: font.monoBold, fontSize: 13, color: pnlColor(projected.toFixed(2)) }}> {usd(projected.toFixed(2), { sign: true })}</Txt>
            ) : null}
          </Txt>
          <Txt v="small" style={{ fontSize: 11, marginTop: 2, color: bad ? colors.down : colors.textMute }}>
            {bad && bound
              ? `Move it ${below ? 'below' : 'above'} ${bound} to set it.`
              : !tradable
                ? 'The market is closed. You can set it when prices are live.'
                : 'Drag the line on the chart, or tap where it should go.'}
          </Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Cancel" tone="secondary" size="sm" style={{ flex: 1 }} onPress={() => onEdit(null)} />
        {current ? (
          <Button
            title={`Remove ${editing.toUpperCase()}`}
            tone="danger"
            size="sm"
            style={{ flex: 1 }}
            loading={busy === 'remove'}
            disabled={!!busy || !tradable}
            onPress={() => {
              setBusy('remove');
              send(editing === 'sl' ? null : pos.sl, editing === 'tp' ? null : pos.tp, `${editing.toUpperCase()} removed`)
                .catch((e: Error) => toast({ tone: 'error', title: 'Couldn’t remove it', body: e.message }))
                .finally(() => setBusy(null));
            }}
          />
        ) : null}
        <Button
          title={`Set ${editing.toUpperCase()}`}
          size="sm"
          style={{ flex: 1.3 }}
          loading={busy === 'save'}
          disabled={!!busy || !price || bad || !tradable || price === current}
          onPress={() => {
            setBusy('save');
            send(sl, tp, `${editing.toUpperCase()} set at ${price}`)
              .catch((e: Error) => toast({ tone: 'error', title: 'Couldn’t set it', body: e.message }))
              .finally(() => setBusy(null));
          }}
        />
      </View>
    </View>
  );
}

function StopButton({ label, color, set, onPress }: { label: string; color: string; set: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      hitSlop={4}
      style={[styles.stop, { borderColor: color, backgroundColor: set ? color : 'transparent' }]}>
      <Txt style={{ fontFamily: font.bold, fontSize: 11.5, color: set ? '#0B0D12' : color }}>{label}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  modify: { height: 34, paddingHorizontal: 12, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentDim },
  stop: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
