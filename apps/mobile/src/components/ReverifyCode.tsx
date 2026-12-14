import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useNow } from '@/lib/useNow';
import { colors, font, radius, space } from '@/theme';
import { Txt } from './ui';

export const REVERIFY_CODE_LENGTH = 6;
const RESEND_AFTER_MS = 30_000;

/**
 * "Enter the code we emailed you" step shown inside a sheet before a sensitive action. The parent
 * owns the code value and the submit button (sheet footer); this renders the field and resend link.
 */
export function ReverifyCode({
  sentTo,
  code,
  onChange,
  onComplete,
  onResend,
  onBack,
  busy,
}: {
  sentTo: string;
  code: string;
  onChange: (code: string) => void;
  /** Called when all digits are typed, so the user needn't tap the button. */
  onComplete: (code: string) => void;
  onResend: () => Promise<void>;
  onBack: () => void;
  busy: boolean;
}) {
  const now = useNow(1000);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_AFTER_MS);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <View>
      <Txt v="body" color={colors.textDim} style={{ lineHeight: 22 }}>
        To keep your money safe, enter the {REVERIFY_CODE_LENGTH}-digit code we sent to{' '}
        <Txt style={{ fontFamily: font.semibold, color: colors.text }}>{sentTo}</Txt>.
      </Txt>
      <TextInput
        value={code}
        autoFocus
        onChangeText={(t) => {
          const digits = t.replace(/[^\d]/g, '').slice(0, REVERIFY_CODE_LENGTH);
          onChange(digits);
          if (digits.length === REVERIFY_CODE_LENGTH && !busy) onComplete(digits);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={REVERIFY_CODE_LENGTH}
        style={styles.code}
        accessibilityLabel="Verification code"
      />
      <View style={styles.row}>
        {wait > 0 ? (
          <Txt v="small">Resend code in {wait}s</Txt>
        ) : (
          <Pressable
            hitSlop={8}
            disabled={busy}
            onPress={() => {
              setResendAt(Date.now() + RESEND_AFTER_MS);
              onChange('');
              void onResend();
            }}>
            <Txt v="label" color={colors.accent}>
              Resend code
            </Txt>
          </Pressable>
        )}
        <Pressable hitSlop={8} onPress={onBack}>
          <Txt v="label" color={colors.accent}>
            Back
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  code: {
    marginTop: space.xl,
    height: 58,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    paddingHorizontal: space.lg,
    textAlign: 'center',
    fontSize: 28,
    letterSpacing: 12,
    fontFamily: font.monoBold,
    color: colors.text,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.md },
});
