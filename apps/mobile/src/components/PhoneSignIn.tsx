import { useSignIn, useSignUp } from '@clerk/expo';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authErrorMessage, isUnknownNumber, toE164 } from '@/lib/auth';
import { useNow } from '@/lib/useNow';
import { colors, font, radius, space } from '@/theme';
import { LogoMark } from './chrome';
import { Button, IconButton, Txt } from './ui';

const CODE_LENGTH = 6;
const RESEND_AFTER_MS = 30_000;

/**
 * Clerk test number for development instances: no SMS is sent and the code is always 424242.
 * https://clerk.com/docs/guides/development/testing/test-emails-and-phones
 */
const DEV_LOGIN = { countryCode: '+1', number: '2015550100', code: '424242' };

/** Test numbers only exist on Clerk development instances (pk_test_ keys); hidden in production. */
export const DEV_LOGIN_AVAILABLE = (process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '').startsWith('pk_test_');

type Step = 'phone' | 'code';
type Mode = 'signIn' | 'signUp';

/**
 * Phone number + SMS code, one screen for both new and returning users: Clerk signs in a known
 * number and signs up an unknown one. When the session is active, AuthSync opens the account.
 * With `dev`, it fills in Clerk's test number and code and signs in by itself.
 */
export function PhoneSignIn({ onBack, dev = false }: { onBack: () => void; dev?: boolean }) {
  const insets = useSafeAreaInsets();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [step, setStep] = useState<Step>('phone');
  const [mode, setMode] = useState<Mode>('signIn');
  const [countryCode, setCountryCode] = useState(dev ? DEV_LOGIN.countryCode : '+91');
  const [number, setNumber] = useState(dev ? DEV_LOGIN.number : '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const now = useNow(1000);
  const codeInput = useRef<TextInput>(null);

  const phone = toE164(countryCode, number);

  /** Starts sign-in (or sign-up for a new number) and texts the code. Returns the flow, or null on error. */
  const sendCode = async (target = phone): Promise<Mode | null> => {
    if (!target) return null;
    setBusy(true);
    setError(null);
    try {
      let next: Mode;
      const started = await signIn.create({ identifier: target });
      if (started.error && isUnknownNumber(started.error)) {
        const created = await signUp.create({ phoneNumber: target });
        if (created.error) throw created.error;
        const sent = await signUp.verifications.sendPhoneCode();
        if (sent.error) throw sent.error;
        next = 'signUp';
      } else {
        if (started.error) throw started.error;
        const sent = await signIn.phoneCode.sendCode();
        if (sent.error) throw sent.error;
        next = 'signIn';
      }
      setMode(next);
      setCode('');
      setStep('code');
      setResendAt(Date.now() + RESEND_AFTER_MS);
      return next;
    } catch (e) {
      setError(authErrorMessage(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string, flow: Mode = mode) => {
    if (value.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      if (flow === 'signIn') {
        const checked = await signIn.phoneCode.verifyCode({ code: value });
        if (checked.error) throw checked.error;
        const done = await signIn.finalize();
        if (done.error) throw done.error;
      } else {
        const checked = await signUp.verifications.verifyPhoneCode({ code: value });
        if (checked.error) throw checked.error;
        const done = await signUp.finalize();
        if (done.error) throw done.error;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // The session is active now; AuthSync takes it from here.
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(authErrorMessage(e));
      setCode('');
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    const sent = mode === 'signIn' ? await signIn.phoneCode.sendCode() : await signUp.verifications.sendPhoneCode();
    if (sent.error) setError(authErrorMessage(sent.error));
    else setResendAt(Date.now() + RESEND_AFTER_MS);
  };

  useEffect(() => {
    if (step === 'code' && !dev) codeInput.current?.focus();
  }, [step, dev]);

  // Dev login: number is prefilled; send the code, type the test code, verify. Runs once.
  const devStarted = useRef(false);
  useEffect(() => {
    if (!dev || devStarted.current) return;
    devStarted.current = true;
    void Promise.resolve().then(async () => {
      const flow = await sendCode(toE164(DEV_LOGIN.countryCode, DEV_LOGIN.number));
      if (!flow) return;
      setCode(DEV_LOGIN.code);
      await verify(DEV_LOGIN.code, flow);
    });
    // sendCode / verify are recreated every render; this must run only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dev]);

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.pad, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + 24, flexGrow: 1 }]}>
        <View style={styles.top}>
          <IconButton
            name="chevron-back"
            onPress={() => {
              if (step === 'code') {
                setStep('phone');
                setError(null);
              } else onBack();
            }}
          />
          <LogoMark size={28} />
        </View>

        {step === 'phone' ? (
          <>
            <Txt style={styles.title}>Your phone number</Txt>
            <Txt v="body" color={colors.textDim} style={styles.sub}>
              We’ll text you a {CODE_LENGTH}-digit code. New here? The same code creates your account.
            </Txt>
            <View style={styles.phoneRow}>
              <TextInput
                value={countryCode}
                onChangeText={(t) => setCountryCode(`+${t.replace(/[^\d]/g, '').slice(0, 3)}`)}
                keyboardType="phone-pad"
                style={[styles.input, styles.cc]}
                accessibilityLabel="Country code"
              />
              <TextInput
                value={number}
                onChangeText={(t) => setNumber(t.replace(/[^\d ]/g, '').slice(0, 14))}
                placeholder="98765 43210"
                placeholderTextColor={colors.textFaint}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                autoFocus
                returnKeyType="next"
                onSubmitEditing={() => void sendCode()}
                style={[styles.input, { flex: 1 }]}
                accessibilityLabel="Phone number"
              />
            </View>
          </>
        ) : (
          <>
            <Txt style={styles.title}>Enter the code</Txt>
            <Txt v="body" color={colors.textDim} style={styles.sub}>
              Sent by SMS to <Txt style={{ fontFamily: font.semibold, color: colors.text }}>{phone}</Txt>.
            </Txt>
            <TextInput
              ref={codeInput}
              value={code}
              onChangeText={(t) => {
                const digits = t.replace(/[^\d]/g, '').slice(0, CODE_LENGTH);
                setCode(digits);
                if (digits.length === CODE_LENGTH && !busy) void verify(digits);
              }}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              maxLength={CODE_LENGTH}
              style={[styles.input, styles.code]}
              accessibilityLabel="Verification code"
            />
            <View style={styles.resendRow}>
              {wait > 0 ? (
                <Txt v="small">Resend code in {wait}s</Txt>
              ) : (
                <Pressable onPress={() => void resend()} hitSlop={8}>
                  <Txt v="label" color={colors.accent}>
                    Resend code
                  </Txt>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  setStep('phone');
                  setError(null);
                }}
                hitSlop={8}>
                <Txt v="label" color={colors.accent}>
                  Change number
                </Txt>
              </Pressable>
            </View>
          </>
        )}

        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md, lineHeight: 18 }}>
            {error}
          </Txt>
        ) : null}

        <View style={{ flex: 1, minHeight: space.xxl }} />
        {step === 'phone' ? (
          <Button title="Send code" size="lg" icon="chatbubble-ellipses-outline" loading={busy} disabled={!phone} onPress={() => void sendCode()} />
        ) : (
          <Button title="Verify" size="lg" icon="checkmark" loading={busy} disabled={code.length !== CODE_LENGTH} onPress={() => void verify(code)} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: space.xl },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: font.bold, fontSize: 30, lineHeight: 36, letterSpacing: -1, color: colors.text, marginTop: space.xxl },
  sub: { marginTop: space.sm, lineHeight: 22 },
  phoneRow: { flexDirection: 'row', gap: space.sm, marginTop: space.xxl },
  input: {
    height: 58,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    paddingHorizontal: space.lg,
    fontFamily: font.mono,
    fontSize: 20,
    color: colors.text,
  },
  cc: { width: 84, textAlign: 'center', paddingHorizontal: 0 },
  code: { marginTop: space.xxl, textAlign: 'center', fontSize: 28, letterSpacing: 12, fontFamily: font.monoBold },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.lg },
});
