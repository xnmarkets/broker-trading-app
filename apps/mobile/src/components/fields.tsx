import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { dec, normalizeVolume, type SymbolSpec } from '@protrade/shared';
import { colors, font, radius, space } from '@/theme';
import { Txt } from './ui';

function Nudge({ icon, onPress }: { icon: 'remove' | 'add'; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      hitSlop={6}
      style={({ pressed }) => [styles.nudge, pressed && { backgroundColor: colors.borderStrong }]}>
      <Ionicons name={icon} size={18} color={colors.text} />
    </Pressable>
  );
}

/** Lot size stepper that respects the symbol's min / max / step. */
export function VolumeStepper({ spec, value, onChange }: { spec: SymbolSpec; value: string; onChange: (v: string) => void }) {
  const step = dec(spec.lotStep);
  const bump = (dir: 1 | -1) => {
    const cur = /^\d*\.?\d*$/.test(value) && value !== '' ? dec(value) : dec(spec.minLot);
    onChange(normalizeVolume(spec, cur.plus(step.mul(dir))));
  };
  const units = /^\d+(\.\d+)?$/.test(value) ? dec(value).mul(spec.contractSize) : null;
  const presets = [spec.minLot, ...['0.1', '0.5', '1'].filter((p) => dec(p).gt(spec.minLot) && dec(p).lte(spec.maxLot))];
  return (
    <View>
      <View style={styles.field}>
        <Nudge icon="remove" onPress={() => bump(-1)} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <TextInput
            value={value}
            onChangeText={(t) => onChange(t.replace(',', '.').replace(/[^\d.]/g, ''))}
            onBlur={() => value && onChange(normalizeVolume(spec, /^\d*\.?\d+$/.test(value) ? value : spec.minLot))}
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={styles.bigInput}
          />
          <Txt v="small" style={{ fontSize: 11, marginTop: -2 }}>
            {units ? `${units.toNumber().toLocaleString('en-US', { maximumFractionDigits: 2 })} ${spec.base}` : 'lots'}
          </Txt>
        </View>
        <Nudge icon="add" onPress={() => bump(1)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: space.sm }}>
        {presets.map((p) => {
          const active = /^\d+(\.\d+)?$/.test(value) && dec(value).eq(p);
          return (
            <Pressable
              key={p}
              onPress={() => onChange(normalizeVolume(spec, p))}
              style={[styles.preset, active && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}>
              <Txt style={{ fontFamily: font.mono, fontSize: 12.5, color: active ? colors.text : colors.textDim }}>{dec(p).toString()}</Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Price input with ± nudges by one pip. `enabled` + `onToggle` render it as an optional field
 * (SL/TP), `hint` shows e.g. the projected P/L at that price.
 */
/** Font size for a price in the half-width SL/TP box: smaller as the price gets longer. */
const priceFontSize = (text: string) => (text.length <= 6 ? 18 : text.length === 7 ? 16 : 14);

export function PriceField({
  label,
  spec,
  value,
  onChange,
  enabled = true,
  onToggle,
  hint,
  hintColor,
  seed,
}: {
  label: string;
  spec: SymbolSpec;
  value: string;
  onChange: (v: string) => void;
  enabled?: boolean;
  onToggle?: (on: boolean) => void;
  hint?: string;
  hintColor?: string;
  /** Price to start from when nudging an empty field. */
  seed?: string;
}) {
  const bump = (dir: 1 | -1) => {
    const base = /^\d+(\.\d+)?$/.test(value) ? dec(value) : seed ? dec(seed) : null;
    if (!base) return;
    onChange(base.plus(dec(spec.pipSize).mul(dir)).toFixed(spec.digits));
  };
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Txt v="caption">{label}</Txt>
        {onToggle ? (
          <Switch
            value={enabled}
            onValueChange={(v) => {
              void Haptics.selectionAsync();
              onToggle(v);
            }}
            trackColor={{ false: colors.surface3, true: colors.accentStrong }}
            thumbColor={enabled ? '#fff' : colors.textDim}
            style={{ transform: [{ scale: 0.85 }], marginVertical: -8 }}
          />
        ) : null}
      </View>
      {enabled ? (
        <>
          <View style={[styles.field, { height: 50 }]}>
            <Nudge icon="remove" onPress={() => bump(-1)} />
            <TextInput
              value={value}
              onChangeText={(t) => onChange(t.replace(',', '.').replace(/[^\d.]/g, ''))}
              keyboardType="decimal-pad"
              placeholder={seed ?? '0.0'}
              placeholderTextColor={colors.textFaint}
              selectTextOnFocus
              // Two of these sit side by side, so long prices ("1.08313", "48036.08") step the font
              // down instead of scrolling the first digits out of view.
              style={[styles.bigInput, { flex: 1, minWidth: 0, paddingHorizontal: 0, fontSize: priceFontSize(value || seed || '') }]}
            />
            <Nudge icon="add" onPress={() => bump(1)} />
          </View>
          {hint ? (
            <Txt style={{ fontFamily: font.mono, fontSize: 11.5, color: hintColor ?? colors.textMute, marginTop: 6, textAlign: 'right' }}>
              {hint}
            </Txt>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 60,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    paddingHorizontal: 6,
  },
  nudge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigInput: {
    fontFamily: font.monoBold,
    fontSize: 22,
    color: colors.text,
    textAlign: 'center',
    paddingVertical: 0,
    minWidth: 80,
  },
  preset: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
