import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  ACCOUNT_TYPE_INFO,
  closePriceFor,
  commissionSides,
  dec,
  pnlUsd,
  requiredMargin,
  spreadCostUsd,
  spreadLabel,
  spreadPrice,
  unitOf,
  validatePendingPrice,
  validateStops,
  validateVolume,
  type PendingType,
  type Side,
  type SymbolSpec,
} from '@protrade/shared';
import { api, convex, idempotencyKey } from '@/lib/convex';
import { usd } from '@/lib/format';
import { useKyc } from '@/lib/kyc';
import { save } from '@/lib/storage';
import { useAccountType, useApp, useQuote } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, pnlColor, radius, space } from '@/theme';
import { PriceField, VolumeStepper } from './fields';
import { KycNotice } from './KycNotice';
import { FlashPrice } from './market';
import { Sheet } from './Sheet';
import { Button, Divider, Segmented, Txt } from './ui';

const rates = (s: string) => useApp.getState().quotes[s];
const isNum = (v: string) => /^\d+(\.\d+)?$/.test(v);

/** Default SL/TP distance: a fraction of price, rounded to the symbol's digits. */
const offset = (spec: SymbolSpec, from: string, frac: number, dir: 1 | -1) =>
  dec(from).plus(dec(from).mul(frac).mul(dir)).toFixed(spec.digits);

export const BLOCK_REASON: Record<string, string> = {
  stale: 'Prices delayed — trading paused until fresh quotes arrive.',
  idle: 'Starting the live price stream for this symbol…',
  connecting: 'Connecting to live prices…',
  closed: 'Market closed. Trading resumes when the session opens.',
};

export function OrderTicket({
  spec,
  visible,
  initialSide,
  onClose,
}: {
  spec: SymbolSpec;
  visible: boolean;
  initialSide: Side;
  onClose: () => void;
}) {
  const q = useQuote(spec.symbol);
  const account = useApp((s) => s.account);
  const kyc = useKyc();
  const accountType = useAccountType();
  const accountId = useApp((s) => s.accountId);

  const [mode, setMode] = useState<'market' | 'pending'>('market');
  const [side, setSide] = useState<Side>(initialSide);
  const [kind, setKind] = useState<'limit' | 'stop'>('limit');
  const [lots, setLots] = useState(spec.minLot);
  const [price, setPrice] = useState('');
  const [slOn, setSlOn] = useState(false);
  const [sl, setSl] = useState('');
  const [tpOn, setTpOn] = useState(false);
  const [tp, setTp] = useState('');
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  useEffect(() => {
    if (!visible) return;
    setSide(initialSide);
    setStep('edit');
    setError(null);
    setSlOn(false);
    setTpOn(false);
    setSl('');
    setTp('');
    setPrice('');
  }, [visible, initialSide]);

  const tradable = q?.state === 'live';
  const market = q ? (side === 'buy' ? q.ask : q.bid) : undefined;
  const pendingType: PendingType = `${side}_${kind}` as PendingType;
  const entry = mode === 'market' ? market : isNum(price) ? price : undefined;

  // Seed the pending price on the correct side of the market.
  useEffect(() => {
    if (mode !== 'pending' || !market || price) return;
    const below = (side === 'buy') === (kind === 'limit');
    setPrice(offset(spec, market, 0.002, below ? -1 : 1));
  }, [mode, side, kind, market, price, spec]);

  const calc = useMemo(() => {
    if (!entry || !account || !isNum(lots)) return null;
    try {
      const margin = requiredMargin({ spec, lots, price: entry, leverage: account.leverage, rates });
      // Commission per lot on each side: the opening side now, the closing side when it closes.
      const perSide = spec.pricing[accountType].commissionPerSide;
      const commission = commissionSides(perSide, lots);
      const commissionSide = dec(perSide).mul(lots);
      const spreadCost = q ? spreadCostUsd({ spec, lots, quote: q, rates }) : null;
      const freeAfter = dec(account.freeMargin).minus(margin).minus(commission.open);
      const at = (px: string) =>
        isNum(px) ? pnlUsd({ spec, side, lots, openPrice: entry, closePrice: px, rates }).minus(commission.total) : null;
      return { margin, commission, commissionSide, spreadCost, freeAfter, slPnl: slOn ? at(sl) : null, tpPnl: tpOn ? at(tp) : null };
    } catch {
      return null;
    }
  }, [entry, account, accountType, lots, spec, side, sl, tp, slOn, tpOn, q]);

  /** "$0.07 ($0.035 + $0.035)": the round trip, then each side unrounded. */
  const commissionText = !calc
    ? '—'
    : calc.commission.total.isZero()
      ? 'None'
      : `${usd(calc.commission.total.toFixed(2))} ($${calc.commissionSide.toFixed(Math.max(2, Math.min(3, calc.commissionSide.decimalPlaces())))} open + close)`;

  const problem = useMemo(() => {
    if (!q) return 'Waiting for a price…';
    if (!tradable) return BLOCK_REASON[q.state] ?? 'Trading unavailable';
    const v = validateVolume(spec, lots);
    if (v) return `Volume must be ${spec.minLot}–${spec.maxLot} in steps of ${spec.lotStep}`;
    if (mode === 'pending') {
      if (!isNum(price)) return 'Enter a trigger price';
      if (!validatePendingPrice({ spec, type: pendingType, price, quote: q })) {
        return `${side === 'buy' ? 'Buy' : 'Sell'} ${kind} must be ${
          (side === 'buy') === (kind === 'limit') ? 'below' : 'above'
        } the market`;
      }
    }
    if ((slOn && !isNum(sl)) || (tpOn && !isNum(tp))) return 'Enter SL / TP prices';
    const ref = mode === 'market' ? closePriceFor(side, q) : price;
    const bad = validateStops({ spec, side, ref, sl: slOn ? sl : null, tp: tpOn ? tp : null });
    if (bad) return `${bad === 'SL' ? 'Stop loss' : 'Take profit'} is on the wrong side or too close`;
    if (calc && calc.freeAfter.lt(0)) return 'Not enough free margin';
    return null;
  }, [q, tradable, spec, lots, mode, price, pendingType, side, kind, sl, tp, slOn, tpOn, calc]);

  const toggleSl = (on: boolean) => {
    setSlOn(on);
    if (on && entry && !sl) setSl(offset(spec, entry, 0.0025, side === 'buy' ? -1 : 1));
  };
  const toggleTp = (on: boolean) => {
    setTpOn(on);
    if (on && entry && !tp) setTp(offset(spec, entry, 0.005, side === 'buy' ? 1 : -1));
  };

  const submit = async () => {
    if (!accountId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await convex.mutation(api.trading.placeOrder, {
        accountId,
        symbol: spec.symbol,
        type: mode === 'market' ? side : pendingType,
        lots: dec(lots).toFixed(dec(spec.lotStep).decimalPlaces()),
        ...(mode === 'pending' ? { price: dec(price).toFixed(spec.digits) } : market ? { expectedPrice: market } : {}),
        sl: slOn ? dec(sl).toFixed(spec.digits) : null,
        tp: tpOn ? dec(tp).toFixed(spec.digits) : null,
        idempotencyKey: key,
      });
      if (!res.ok) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(res.message);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void save('lastLots', { [spec.symbol]: lots });
      toast(
        res.kind === 'position'
          ? {
              tone: 'success',
              title: `${side === 'buy' ? 'Bought' : 'Sold'} ${dec(res.position.lots).toString()} ${spec.symbol}`,
              body: `Filled at ${res.position.openPrice}`,
            }
          : {
              tone: 'success',
              title: 'Pending order placed',
              body: `${pendingType.replace('_', ' ')} ${res.order.lots} @ ${res.order.price}`,
            },
      );
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // New trades need approved KYC (the server refuses them too). Closing positions never does.
  if (kyc?.blocked) {
    const pending = kyc.status === 'pending';
    return (
      <Sheet
        visible={visible}
        onClose={onClose}
        title={spec.symbol}
        subtitle={spec.name}
        footer={
          <Button
            title={pending ? 'OK' : kyc.status === 'rejected' ? 'Resubmit documents' : 'Verify identity'}
            icon={pending ? undefined : 'shield-checkmark-outline'}
            size="lg"
            onPress={() => {
              onClose();
              if (!pending) router.push('/kyc');
            }}
          />
        }>
        <KycNotice action="trade" status={kyc.status} />
      </Sheet>
    );
  }

  const sideColor = side === 'buy' ? colors.up : colors.down;
  const actionLabel = mode === 'market' ? `${side === 'buy' ? 'Buy' : 'Sell'} ${lots} lots` : `Place ${side} ${kind}`;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={step === 'edit' ? spec.symbol : 'Review order'}
      subtitle={step === 'edit' ? spec.name : `${spec.symbol} · ${spec.name}`}
      footer={
        step === 'edit' ? (
          <Button
            title={problem && tradable ? problem : actionLabel}
            tone={side === 'buy' ? 'buy' : 'sell'}
            size="lg"
            disabled={!!problem}
            onPress={() => {
              setKey(idempotencyKey());
              setError(null);
              setStep('review');
            }}
          />
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Back" tone="secondary" size="lg" style={{ flex: 1 }} onPress={() => setStep('edit')} />
            <Button
              title={`Confirm ${side === 'buy' ? 'Buy' : 'Sell'}`}
              tone={side === 'buy' ? 'buy' : 'sell'}
              size="lg"
              style={{ flex: 2 }}
              loading={submitting}
              disabled={!tradable}
              onPress={submit}
            />
          </View>
        )
      }>
      {step === 'edit' ? (
        <>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'market', label: 'Market' },
              { value: 'pending', label: 'Pending' },
            ]}
          />

          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            {(['sell', 'buy'] as const).map((s) => {
              const active = side === s;
              const c = s === 'buy' ? colors.up : colors.down;
              return (
                <Pressable
                  key={s}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setSide(s);
                    setSl('');
                    setTp('');
                    setPrice('');
                  }}
                  style={[
                    styles.sideTile,
                    active && { borderColor: c, backgroundColor: s === 'buy' ? colors.upDim : colors.downDim },
                  ]}>
                  <Txt style={{ fontFamily: font.bold, fontSize: 12, letterSpacing: 1, color: active ? c : colors.textMute }}>
                    {s === 'buy' ? 'BUY' : 'SELL'}
                  </Txt>
                  <FlashPrice price={s === 'buy' ? q?.ask : q?.bid} spec={spec} size={19} align="left" style={{ marginTop: 4 }} />
                </Pressable>
              );
            })}
          </View>
          {q ? (
            <Txt v="small" style={{ textAlign: 'center', marginTop: 6, fontSize: 11 }}>
              {ACCOUNT_TYPE_INFO[accountType].name} · Spread {spreadLabel(spreadPrice(q, spec), spec)}
              {spec.type === 'forex' ? '' : ` per ${unitOf(spec)}`} · 1 lot = {Number(spec.contractSize).toLocaleString('en-US')} {unitOf(spec)}
            </Txt>
          ) : null}

          {mode === 'pending' ? (
            <>
              <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
                {(['limit', 'stop'] as const).map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => {
                      setKind(k);
                      setPrice('');
                    }}
                    style={[styles.kind, kind === k && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
                    <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: kind === k ? colors.text : colors.textDim }}>
                      {side === 'buy' ? 'Buy' : 'Sell'} {k === 'limit' ? 'Limit' : 'Stop'}
                    </Txt>
                    <Txt v="small" style={{ fontSize: 10.5, marginTop: 1 }}>
                      {(side === 'buy') === (k === 'limit') ? 'below market' : 'above market'}
                    </Txt>
                  </Pressable>
                ))}
              </View>
              <PriceField label="Trigger price" spec={spec} value={price} onChange={setPrice} seed={market} />
            </>
          ) : null}

          <View style={{ marginTop: space.lg }}>
            <Txt v="caption" style={{ marginBottom: 8 }}>
              Volume (lots)
            </Txt>
            <VolumeStepper spec={spec} value={lots} onChange={setLots} />
          </View>

          <View style={{ flexDirection: 'row', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <PriceField
                label="Stop loss"
                spec={spec}
                value={sl}
                onChange={setSl}
                enabled={slOn}
                onToggle={toggleSl}
                seed={entry}
                hint={calc?.slPnl ? usd(calc.slPnl.toFixed(2), { sign: true }) : undefined}
                hintColor={pnlColor(calc?.slPnl?.toString())}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PriceField
                label="Take profit"
                spec={spec}
                value={tp}
                onChange={setTp}
                enabled={tpOn}
                onToggle={toggleTp}
                seed={entry}
                hint={calc?.tpPnl ? usd(calc.tpPnl.toFixed(2), { sign: true }) : undefined}
                hintColor={pnlColor(calc?.tpPnl?.toString())}
              />
            </View>
          </View>

          <View style={styles.summary}>
            <SummaryRow label="Required margin" value={calc ? usd(calc.margin.toFixed(2)) : '—'} />
            <SummaryRow label="Commission" value={commissionText} />
            <SummaryRow label="Spread cost" value={calc?.spreadCost ? usd(calc.spreadCost.toFixed(2)) : '—'} />
            <SummaryRow
              label="Free margin after"
              value={calc ? usd(calc.freeAfter.toFixed(2)) : '—'}
              color={calc && calc.freeAfter.lt(0) ? colors.down : undefined}
            />
            <SummaryRow label="Leverage" value={account ? `1:${Math.min(account.leverage, spec.maxLeverage)}` : '—'} />
          </View>

          {!tradable && q ? (
            <View style={styles.blocked}>
              <Ionicons name="pause-circle" size={18} color={colors.warn} />
              <Txt v="small" color={colors.warn} style={{ flex: 1 }}>
                {BLOCK_REASON[q.state]}
              </Txt>
            </View>
          ) : null}
        </>
      ) : (
        <View>
          <View style={[styles.reviewHero, { borderColor: sideColor }]}>
            <Txt style={{ fontFamily: font.bold, fontSize: 12, letterSpacing: 1.2, color: sideColor }}>
              {mode === 'market' ? (side === 'buy' ? 'MARKET BUY' : 'MARKET SELL') : pendingType.replace('_', ' ').toUpperCase()}
            </Txt>
            <Txt style={{ fontFamily: font.monoBold, fontSize: 30, color: colors.text, marginTop: 6, letterSpacing: -1 }}>
              {dec(lots).toString()} <Txt style={{ fontFamily: font.semibold, fontSize: 16, color: colors.textDim }}>lots</Txt>
            </Txt>
            <Txt v="label" style={{ marginTop: 4 }}>
              {mode === 'market' ? 'at market ≈ ' : 'when price reaches '}
              <Txt style={{ fontFamily: font.mono, color: colors.text }}>{entry}</Txt>
            </Txt>
          </View>
          <View style={styles.summary}>
            <SummaryRow
              label="Stop loss"
              value={slOn ? `${sl}  (${calc?.slPnl ? usd(calc.slPnl.toFixed(2), { sign: true }) : '—'})` : 'None'}
            />
            <SummaryRow
              label="Take profit"
              value={tpOn ? `${tp}  (${calc?.tpPnl ? usd(calc.tpPnl.toFixed(2), { sign: true }) : '—'})` : 'None'}
            />
            <Divider style={{ marginVertical: 4 }} />
            <SummaryRow label="Required margin" value={calc ? usd(calc.margin.toFixed(2)) : '—'} />
            <SummaryRow label="Commission" value={commissionText} />
            <SummaryRow label="Spread cost" value={calc?.spreadCost ? usd(calc.spreadCost.toFixed(2)) : '—'} />
          </View>
          {mode === 'market' ? (
            <Txt v="small" style={{ marginTop: space.md, lineHeight: 17 }}>
              Market orders fill at the server’s live {side === 'buy' ? 'ask' : 'bid'} when received.
            </Txt>
          ) : null}
          {error ? (
            <View style={[styles.blocked, { backgroundColor: colors.downDim }]}>
              <Ionicons name="close-circle" size={18} color={colors.down} />
              <Txt v="small" color={colors.down} style={{ flex: 1 }}>
                {error}
              </Txt>
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

export function SummaryRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.summaryRow}>
      <Txt v="label">{label}</Txt>
      <Txt style={{ fontFamily: font.mono, fontSize: 13, color: color ?? colors.text }}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  sideTile: {
    flex: 1,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  kind: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  summary: {
    marginTop: space.lg,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    gap: 2,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  blocked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.warnDim,
  },
  reviewHero: {
    alignItems: 'center',
    paddingVertical: space.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
  },
});
