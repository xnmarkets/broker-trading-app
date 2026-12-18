import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  ACCOUNT_TYPE_INFO,
  closePriceFor,
  commissionSides,
  dec,
  inQuoteCcy,
  pendingSide,
  pipValueUsd,
  priceToPips,
  pnlUsd,
  validatePendingPrice,
  validateStops,
  type LivePosition,
  type PendingOrder,
  type Trade,
} from '@protrade/shared';
import { api, convex } from '@/lib/convex';
import { dateTime, lotsLabel, usd } from '@/lib/format';
import { useApp, useQuote, useSpec } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, pnlColor, radius, space } from '@/theme';
import { PriceField } from './fields';
import { SymbolIcon } from './market';
import { BLOCK_REASON, SummaryRow } from './OrderTicket';
import { Sheet } from './Sheet';
import { Button, Tag, Txt } from './ui';

const TYPE_LABEL: Record<PendingOrder['type'], string> = {
  buy_limit: 'Buy Limit',
  sell_limit: 'Sell Limit',
  buy_stop: 'Buy Stop',
  sell_stop: 'Sell Stop',
};
const REASON: Record<Trade['reason'], string> = {
  manual: 'Closed',
  sl: 'Stop loss',
  tp: 'Take profit',
  stop_out: 'Stop out',
  reset: 'Reset',
  admin: 'Closed',
  outage: 'Feed outage',
};

const isNum = (v: string) => /^\d+(\.\d+)?$/.test(v);
const rates = (s: string) => useApp.getState().quotes[s];

// ---------------- Cards ----------------

export const PositionCard = memo(function PositionCard({ p, onPress }: { p: LivePosition; onPress: () => void }) {
  const spec = useSpec(p.symbol);
  if (!spec) return null;
  const buy = p.side === 'buy';
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surface2 }]}>
      <View style={styles.cardTop}>
        <SymbolIcon spec={spec} size={32} />
        <View style={{ flex: 1, marginLeft: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt style={styles.sym}>{p.symbol}</Txt>
            <Tag label={`${p.side} ${lotsLabel(p.lots)}`} tone={buy ? 'up' : 'down'} />
          </View>
          <Txt v="monoSmall" style={{ marginTop: 3, fontSize: 11.5 }}>
            {p.openPrice} → <Txt style={{ color: colors.text, fontFamily: font.mono, fontSize: 11.5 }}>{p.currentPrice ?? '—'}</Txt>
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt style={{ fontFamily: font.monoBold, fontSize: 16, color: pnlColor(p.pnl), letterSpacing: -0.4 }}>
            {usd(p.pnl, { sign: true })}
          </Txt>
          <Txt v="small" style={{ fontSize: 11, marginTop: 2 }}>
            #{p.ticket}
          </Txt>
        </View>
      </View>
      {p.sl || p.tp ? (
        <View style={styles.stops}>
          <Stop label="SL" value={p.sl} color={colors.down} />
          <Stop label="TP" value={p.tp} color={colors.up} />
        </View>
      ) : null}
    </Pressable>
  );
});

function Stop({ label, value, color }: { label: string; value: string | null; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Txt style={{ fontFamily: font.bold, fontSize: 10, color: value ? color : colors.textFaint, letterSpacing: 0.6 }}>{label}</Txt>
      <Txt style={{ fontFamily: font.mono, fontSize: 12, color: value ? colors.textDim : colors.textFaint }}>{value ?? '—'}</Txt>
    </View>
  );
}

export const OrderCard = memo(function OrderCard({ o, onPress }: { o: PendingOrder; onPress: () => void }) {
  const spec = useSpec(o.symbol);
  const q = useQuote(o.symbol);
  if (!spec) return null;
  const buy = pendingSide(o.type) === 'buy';
  const market = q ? (buy ? q.ask : q.bid) : null;
  const dist = market ? dec(o.price).minus(market).abs().div(spec.pipSize).toFixed(1) : null;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surface2 }]}>
      <View style={styles.cardTop}>
        <SymbolIcon spec={spec} size={32} />
        <View style={{ flex: 1, marginLeft: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt style={styles.sym}>{o.symbol}</Txt>
            <Tag label={`${TYPE_LABEL[o.type]} ${lotsLabel(o.lots)}`} tone={buy ? 'up' : 'down'} />
          </View>
          <Txt v="small" style={{ marginTop: 3, fontSize: 11.5 }}>
            {dist ? `${dist} pips away` : '—'}
            {o.expiresAt ? ` · expires ${dateTime(o.expiresAt)}` : ''}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt style={{ fontFamily: font.monoBold, fontSize: 15, color: colors.text }}>{o.price}</Txt>
          <Txt v="monoSmall" style={{ fontSize: 11, marginTop: 2 }}>
            now {market ?? '—'}
          </Txt>
        </View>
      </View>
      {o.sl || o.tp ? (
        <View style={styles.stops}>
          <Stop label="SL" value={o.sl} color={colors.down} />
          <Stop label="TP" value={o.tp} color={colors.up} />
        </View>
      ) : null}
    </Pressable>
  );
});

/** Net P/L of a closed trade: gross price-move P/L − commission (both sides) + swap. */
export const tradeNet = (t: Pick<Trade, 'profit' | 'commission' | 'swap'>) => dec(t.profit).minus(t.commission).plus(t.swap);

export const TradeRow = memo(function TradeRow({ t, onPress }: { t: Trade; onPress?: () => void }) {
  const spec = useSpec(t.symbol);
  if (!spec) return null;
  const net = tradeNet(t).toFixed(2);
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.tradeRow, pressed && { opacity: 0.7 }]}>
      <SymbolIcon spec={spec} size={30} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt style={[styles.sym, { fontSize: 14 }]}>{t.symbol}</Txt>
          <Txt style={{ fontFamily: font.bold, fontSize: 10.5, color: t.side === 'buy' ? colors.up : colors.down }}>
            {t.side.toUpperCase()} {lotsLabel(t.lots)}
          </Txt>
          {t.reason !== 'manual' && t.reason !== 'admin' ? <Tag label={REASON[t.reason]} tone={t.reason === 'tp' ? 'up' : t.reason === 'reset' ? 'neutral' : 'down'} /> : null}
        </View>
        <Txt v="monoSmall" style={{ marginTop: 3, fontSize: 11 }}>
          {t.openPrice} → {t.closePrice}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 14.5, color: pnlColor(net) }}>{usd(net, { sign: true })}</Txt>
        <Txt v="small" style={{ fontSize: 10.5, marginTop: 2 }}>
          {dateTime(t.closedAt)}
        </Txt>
      </View>
    </Pressable>
  );
});

/** How a closed trade's P/L adds up: price move, gross, commission (open + close), swap, net. */
export function TradeDetailSheet({ trade, onClose }: { trade: Trade | null; onClose: () => void }) {
  // Keep showing the last trade while the sheet animates closed.
  const [last, setLast] = useState<Trade | null>(trade);
  if (trade && trade !== last) setLast(trade);
  const t = trade ?? last;
  const spec = useSpec(t?.symbol);
  if (!t || !spec) return null;
  const move = dec(t.closePrice).minus(t.openPrice).mul(t.side === 'buy' ? 1 : -1);
  let pipValue: string | null = null;
  try {
    pipValue = pipValueUsd(spec, t.lots, rates).toFixed(2);
  } catch {
    pipValue = null;
  }
  const net = tradeNet(t);
  return (
    <Sheet visible={trade !== null} onClose={onClose} title={`${t.side === 'buy' ? 'Buy' : 'Sell'} ${t.symbol}`} subtitle={`#${t.positionTicket} · ${ACCOUNT_TYPE_INFO[t.accountType].name} account`}>
      <View style={styles.detailBox}>
        <SummaryRow label="Lot size" value={lotsLabel(t.lots)} />
        <SummaryRow label="Entry price" value={t.openPrice} />
        <SummaryRow label="Exit price" value={t.closePrice} />
        {spec.type === 'forex' ? (
          <>
            <SummaryRow label="Profit in pips" value={`${priceToPips(move, spec)} pips`} color={pnlColor(move.toString())} />
            <SummaryRow label={`Pip value (${lotsLabel(t.lots)})`} value={pipValue ? usd(pipValue) : '—'} />
          </>
        ) : (
          <SummaryRow label="Price move" value={`${move.gte(0) ? '+' : '−'}${inQuoteCcy(move.abs().toFixed(spec.digits), spec)}`} color={pnlColor(move.toString())} />
        )}
        <SummaryRow label="Closed by" value={REASON[t.reason]} />
      </View>
      <View style={[styles.detailBox, { marginTop: space.md }]}>
        <SummaryRow label="Gross profit" value={usd(t.profit, { sign: true })} color={pnlColor(t.profit)} />
        <SummaryRow label="Commission (open + close)" value={dec(t.commission).isZero() ? '$0.00' : usd(dec(t.commission).neg().toFixed(2), { sign: true })} />
        <SummaryRow label="Swap" value={usd(t.swap, { sign: true })} />
        <View style={styles.detailDivider} />
        <SummaryRow label="Net profit" value={usd(net.toFixed(2), { sign: true })} color={pnlColor(net.toString())} />
      </View>
      <View style={[styles.detailBox, { marginTop: space.md }]}>
        <SummaryRow label="Spread cost at open" value={usd(t.spreadCost)} />
        <SummaryRow label="Opened" value={dateTime(t.openedAt)} />
        <SummaryRow label="Closed" value={dateTime(t.closedAt)} />
      </View>
      <Txt v="small" style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16 }}>
        The spread is already inside the entry and exit prices, so it is not subtracted again. Gold, oil and crypto P/L comes from the price move × contract size
        × lots rather than pips.
      </Txt>
    </Sheet>
  );
}

// ---------------- Manage position ----------------

export function ManagePositionSheet({ positionId, onClose }: { positionId: string | null; onClose: () => void }) {
  const account = useApp((s) => s.account);
  const accountId = useApp((s) => s.accountId);
  const p = account?.positions.find((x) => x.id === positionId);
  const [last, setLast] = useState<LivePosition | undefined>(p);
  useEffect(() => {
    if (p) setLast(p);
  }, [p]);
  const pos = p ?? last;
  const spec = useSpec(pos?.symbol);
  const q = useQuote(pos?.symbol);

  const [slOn, setSlOn] = useState(false);
  const [sl, setSl] = useState('');
  const [tpOn, setTpOn] = useState(false);
  const [tp, setTp] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState<'save' | 'close' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!positionId || !p) return;
    setSlOn(!!p.sl);
    setSl(p.sl ?? '');
    setTpOn(!!p.tp);
    setTp(p.tp ?? '');
    setConfirmClose(false);
    setError(null);
    // reset the form only when a different position opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionId]);

  const tradable = q?.state === 'live';
  // Net of commission (open + close) and swap, the same way the order ticket and History count it.
  const costs = pos ? commissionSides(pos.commissionPerSide, pos.lots).total.minus(pos.swap) : dec(0);
  const projected = useMemo(() => {
    if (!pos || !spec) return { sl: null, tp: null };
    const at = (px: string) =>
      isNum(px) ? pnlUsd({ spec, side: pos.side, lots: pos.lots, openPrice: pos.openPrice, closePrice: px, rates }).minus(costs) : null;
    return { sl: slOn ? at(sl) : null, tp: tpOn ? at(tp) : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, spec, sl, tp, slOn, tpOn]);

  if (!pos || !spec) return null;
  const netNow = dec(pos.pnl).minus(costs).toFixed(2);

  const newSl = slOn && isNum(sl) ? dec(sl).toFixed(spec.digits) : null;
  const newTp = tpOn && isNum(tp) ? dec(tp).toFixed(spec.digits) : null;
  const dirty = newSl !== pos.sl || newTp !== pos.tp;
  const stopsBad =
    q && dirty ? validateStops({ spec, side: pos.side, ref: closePriceFor(pos.side, q), sl: newSl, tp: newTp }) : null;

  const save = async () => {
    if (!accountId) return;
    setBusy('save');
    setError(null);
    try {
      const res = await convex.mutation(api.trading.modifyPosition, { accountId, positionId: pos.id, sl: newSl, tp: newTp });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: 'SL / TP updated', body: `${pos.symbol} #${pos.ticket}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const close = async () => {
    if (!accountId) return;
    setBusy('close');
    setError(null);
    try {
      const res = await convex.mutation(api.trading.closePosition, { accountId, positionId: pos.id });
      if (!res.ok) throw new Error(res.message);
      const { trade } = res;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({
        tone: tradeNet(trade).gte(0) ? 'success' : 'info',
        title: `Closed ${pos.symbol} ${lotsLabel(pos.lots)}`,
        body: `At ${trade.closePrice} · ${usd(tradeNet(trade).toFixed(2), { sign: true })} after commission`,
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setConfirmClose(false);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet
      visible={!!positionId}
      onClose={onClose}
      title={`${pos.symbol} · ${pos.side === 'buy' ? 'Buy' : 'Sell'} ${lotsLabel(pos.lots)}`}
      subtitle={`Position #${pos.ticket} · opened ${dateTime(pos.openedAt)}`}
      footer={
        confirmClose ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Keep open" tone="secondary" size="lg" style={{ flex: 1 }} onPress={() => setConfirmClose(false)} />
            <Button
              title={`Close at ${pos.currentPrice ?? 'market'}`}
              tone="sell"
              size="lg"
              style={{ flex: 1.5 }}
              loading={busy === 'close'}
              disabled={!tradable}
              onPress={close}
            />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Close position" tone="danger" size="lg" style={{ flex: 1 }} disabled={!tradable} onPress={() => setConfirmClose(true)} />
            <Button
              title="Save SL / TP"
              tone="primary"
              size="lg"
              style={{ flex: 1 }}
              disabled={!dirty || !!stopsBad || !tradable}
              loading={busy === 'save'}
              onPress={save}
            />
          </View>
        )
      }>
      <View style={styles.pnlHero}>
        <Txt v="caption">Floating P/L</Txt>
        <Txt style={{ fontFamily: font.monoBold, fontSize: 34, letterSpacing: -1.2, color: pnlColor(pos.pnl), marginTop: 4 }}>
          {usd(pos.pnl, { sign: true })}
        </Txt>
      </View>
      <View style={styles.summary}>
        <SummaryRow label="Open price" value={pos.openPrice} />
        <SummaryRow label="Current price" value={pos.currentPrice ?? '—'} />
        <SummaryRow label="Margin" value={usd(pos.margin)} />
        <SummaryRow label="Commission" value={usd(pos.commission)} />
      </View>
      {confirmClose ? (
        <View style={[styles.note, { backgroundColor: colors.downDim }]}>
          <Ionicons name="alert-circle" size={18} color={colors.down} />
          <Txt v="small" color={colors.text} style={{ flex: 1, lineHeight: 17 }}>
            Close {lotsLabel(pos.lots)} {pos.symbol} at the live {pos.side === 'buy' ? 'bid' : 'ask'}. Realized P/L after commission ≈{' '}
            <Txt style={{ fontFamily: font.mono, color: pnlColor(netNow) }}>{usd(netNow, { sign: true }).replace(/^([+\-−])/, '$1⁠')}</Txt>
          </Txt>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <PriceField
              label="Stop loss"
              spec={spec}
              value={sl}
              onChange={setSl}
              enabled={slOn}
              onToggle={setSlOn}
              seed={pos.currentPrice ?? pos.openPrice}
              hint={projected.sl ? usd(projected.sl.toFixed(2), { sign: true }) : undefined}
              hintColor={pnlColor(projected.sl?.toString())}
            />
          </View>
          <View style={{ flex: 1 }}>
            <PriceField
              label="Take profit"
              spec={spec}
              value={tp}
              onChange={setTp}
              enabled={tpOn}
              onToggle={setTpOn}
              seed={pos.currentPrice ?? pos.openPrice}
              hint={projected.tp ? usd(projected.tp.toFixed(2), { sign: true }) : undefined}
              hintColor={pnlColor(projected.tp?.toString())}
            />
          </View>
        </View>
      )}
      {stopsBad && !confirmClose ? (
        <Txt v="small" color={colors.warn} style={{ marginTop: space.sm }}>
          {stopsBad === 'SL' ? 'Stop loss' : 'Take profit'} is on the wrong side of the market or too close.
        </Txt>
      ) : null}
      {!tradable && q ? (
        <View style={styles.note}>
          <Ionicons name="pause-circle" size={18} color={colors.warn} />
          <Txt v="small" color={colors.warn} style={{ flex: 1 }}>
            {BLOCK_REASON[q.state]}
          </Txt>
        </View>
      ) : null}
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginTop: space.sm }}>
          {error}
        </Txt>
      ) : null}
    </Sheet>
  );
}

// ---------------- Manage pending order ----------------

export function ManageOrderSheet({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const account = useApp((s) => s.account);
  const accountId = useApp((s) => s.accountId);
  const o = account?.orders.find((x) => x.id === orderId);
  const [last, setLast] = useState<PendingOrder | undefined>(o);
  useEffect(() => {
    if (o) setLast(o);
  }, [o]);
  const order = o ?? last;
  const spec = useSpec(order?.symbol);
  const q = useQuote(order?.symbol);

  const [price, setPrice] = useState('');
  const [slOn, setSlOn] = useState(false);
  const [sl, setSl] = useState('');
  const [tpOn, setTpOn] = useState(false);
  const [tp, setTp] = useState('');
  const [busy, setBusy] = useState<'save' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId || !o) return;
    setPrice(o.price);
    setSlOn(!!o.sl);
    setSl(o.sl ?? '');
    setTpOn(!!o.tp);
    setTp(o.tp ?? '');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  if (!order || !spec) return null;
  const side = pendingSide(order.type);
  const tradable = q?.state === 'live';
  const newSl = slOn && isNum(sl) ? dec(sl).toFixed(spec.digits) : null;
  const newTp = tpOn && isNum(tp) ? dec(tp).toFixed(spec.digits) : null;
  const newPrice = isNum(price) ? dec(price).toFixed(spec.digits) : null;
  const dirty = newPrice !== order.price || newSl !== order.sl || newTp !== order.tp;
  const invalid =
    !newPrice ||
    (q && !validatePendingPrice({ spec, type: order.type, price: newPrice, quote: q })) ||
    !!validateStops({ spec, side, ref: newPrice, sl: newSl, tp: newTp });

  const run = async (kind: 'save' | 'cancel') => {
    if (!accountId) return;
    setBusy(kind);
    setError(null);
    try {
      const res =
        kind === 'save'
          ? await convex.mutation(api.trading.modifyOrder, { accountId, orderId: order.id, price: newPrice!, sl: newSl, tp: newTp })
          : await convex.mutation(api.trading.cancelOrder, { accountId, orderId: order.id });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: kind === 'save' ? 'Order updated' : 'Order cancelled', body: `${TYPE_LABEL[order.type]} ${order.symbol}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet
      visible={!!orderId}
      onClose={onClose}
      title={`${order.symbol} · ${TYPE_LABEL[order.type]}`}
      subtitle={`Order #${order.ticket} · ${lotsLabel(order.lots)} lots · placed ${dateTime(order.createdAt)}`}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Cancel order" tone="danger" size="lg" style={{ flex: 1 }} loading={busy === 'cancel'} onPress={() => run('cancel')} />
          <Button
            title="Save changes"
            size="lg"
            style={{ flex: 1 }}
            disabled={!dirty || !!invalid || !tradable}
            loading={busy === 'save'}
            onPress={() => run('save')}
          />
        </View>
      }>
      <PriceField label="Trigger price" spec={spec} value={price} onChange={setPrice} seed={order.price} />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <PriceField label="Stop loss" spec={spec} value={sl} onChange={setSl} enabled={slOn} onToggle={setSlOn} seed={price} />
        </View>
        <View style={{ flex: 1 }}>
          <PriceField label="Take profit" spec={spec} value={tp} onChange={setTp} enabled={tpOn} onToggle={setTpOn} seed={price} />
        </View>
      </View>
      {dirty && invalid ? (
        <Txt v="small" color={colors.warn} style={{ marginTop: space.sm }}>
          Price or SL/TP is on the wrong side of the market or too close.
        </Txt>
      ) : null}
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginTop: space.sm }}>
          {error}
        </Txt>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: space.md,
    marginBottom: space.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  sym: { fontFamily: font.semibold, fontSize: 15, color: colors.text },
  stops: {
    flexDirection: 'row',
    gap: space.xl,
    marginTop: space.md,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingLeft: 44,
  },
  tradeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: space.lg },
  detailBox: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface2, gap: 2 },
  detailDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6 },
  pnlHero: { alignItems: 'center', paddingVertical: space.lg },
  summary: { padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface2, gap: 2 },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.warnDim,
  },
});
