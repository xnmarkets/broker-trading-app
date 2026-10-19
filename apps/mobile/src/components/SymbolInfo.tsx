import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_INFO,
  SERVER_TIME_LABEL,
  pointOf,
  pointsToPrice,
  spreadLabel,
  spreadPrice,
  unitOf,
  type AccountType,
  type Quote,
  type SymbolSpec,
} from '@protrade/shared';
import { clock } from '@/lib/format';
import { colors, font, radius, space } from '@/theme';
import { SummaryRow } from './OrderTicket';
import { Sheet } from './Sheet';
import { Txt } from './ui';

/** True while an admin has news mode on: spreads are at least the news spread. */
export const newsOn = (spec: SymbolSpec, now = Date.now()) => spec.newsUntil !== null && spec.newsUntil > now;

/** "News: spreads widened until 14:30", shown on the symbol screen while news mode is on. */
export function NewsBanner({ spec }: { spec: SymbolSpec }) {
  if (!newsOn(spec)) return null;
  return (
    <View style={styles.news}>
      <Ionicons name="flash" size={15} color={colors.warn} />
      <Txt v="small" color={colors.text} style={{ flex: 1, fontSize: 12, lineHeight: 16 }}>
        High-impact news: spreads are widened (at least {spreadLabel(pointsToPrice(spec.newsSpreadPoints, spec), spec)}) until{' '}
        {clock(spec.newsUntil!)}.
      </Txt>
    </View>
  );
}

const hours = (spec: SymbolSpec) =>
  spec.tradingHours
    ? `${spec.tradingHours.from} – ${spec.tradingHours.to}, ${SERVER_TIME_LABEL}`
    : spec.session === 'always'
      ? '24/7'
      : 'Sunday 21:00 – Friday 22:00 UTC';

/** Contract specifications: lots, tick size, contract size, spread and commission per account type. */
export function SymbolInfoSheet({
  spec,
  quote,
  accountType,
  visible,
  onClose,
}: {
  spec: SymbolSpec;
  quote: Quote | undefined;
  accountType: AccountType;
  visible: boolean;
  onClose: () => void;
}) {
  const unit = unitOf(spec);
  const spread = (points: number) => spreadLabel(pointsToPrice(points, spec), spec);
  return (
    <Sheet visible={visible} onClose={onClose} title={`${spec.symbol} specifications`} subtitle={spec.name}>
      <View style={styles.box}>
        <SummaryRow label="Your account" value={ACCOUNT_TYPE_INFO[accountType].name} />
        <SummaryRow label="Spread now" value={quote ? spreadLabel(spreadPrice(quote, spec), spec) : '—'} />
        <SummaryRow label="Spread type" value={spec.spreadType === 'fixed' ? 'Fixed' : 'Floating'} />
        <SummaryRow label="Execution" value="Market (no requotes)" />
      </View>

      <Txt v="caption" style={styles.caption}>
        Pricing by account type
      </Txt>
      <View style={styles.box}>
        <View style={styles.tableRow}>
          <Txt v="label" style={{ flex: 1.2 }}>
            Account
          </Txt>
          <Txt v="label" style={styles.cell}>
            {spec.spreadType === 'fixed' ? 'Spread' : 'Added spread'}
          </Txt>
          <Txt v="label" style={styles.cell}>
            Commission / lot / side
          </Txt>
        </View>
        {ACCOUNT_TYPES.map((t) => (
          <View key={t} style={styles.tableRow}>
            <Txt style={{ flex: 1.2, fontFamily: t === accountType ? font.semibold : font.medium, fontSize: 13, color: t === accountType ? colors.text : colors.textDim }}>
              {ACCOUNT_TYPE_INFO[t].name}
            </Txt>
            <Txt style={[styles.cell, styles.mono]}>{spread(spec.pricing[t].spreadPoints)}</Txt>
            <Txt style={[styles.cell, styles.mono]}>{Number(spec.pricing[t].commissionPerSide) > 0 ? `$${spec.pricing[t].commissionPerSide}` : 'None'}</Txt>
          </View>
        ))}
      </View>

      <Txt v="caption" style={styles.caption}>
        Contract
      </Txt>
      <View style={styles.box}>
        <SummaryRow label="Contract size" value={`${Number(spec.contractSize).toLocaleString('en-US')} ${unit} per lot`} />
        <SummaryRow label="Minimum / maximum lot" value={`${spec.minLot} / ${spec.maxLot}`} />
        <SummaryRow label="Lot step" value={spec.lotStep} />
        <SummaryRow label="Tick size" value={pointOf(spec)} />
        {spec.type === 'forex' ? <SummaryRow label="Pip size" value={spec.pipSize} /> : null}
        <SummaryRow label="Margin currency" value="USD" />
        <SummaryRow label="Max leverage" value={`1:${spec.maxLeverage}`} />
        <SummaryRow label="Trading hours" value={hours(spec)} />
      </View>

      <Txt v="caption" style={styles.caption}>
        Spread limits
      </Txt>
      <View style={styles.box}>
        <SummaryRow label="Minimum / maximum" value={`${spread(spec.minSpreadPoints)} / ${spec.maxSpreadPoints === null ? 'no cap' : spread(spec.maxSpreadPoints)}`} />
        <SummaryRow label="During news (at least)" value={spread(spec.newsSpreadPoints)} />
        <SummaryRow label="At rollover (at least)" value={spread(spec.rolloverSpreadPoints)} />
      </View>
      <Txt v="small" style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16 }}>
        Spreads float with the market and widen around high-impact news and the daily rollover (23:55 – 00:05 server time). Commission is charged per lot when a
        trade opens and again when it closes.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  news: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.warnDim,
  },
  box: {
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    gap: 2,
  },
  caption: { marginTop: space.lg, marginBottom: space.sm },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, gap: space.sm },
  cell: { flex: 1, textAlign: 'right' },
  mono: { fontFamily: font.mono, fontSize: 12.5, color: colors.text },
});
