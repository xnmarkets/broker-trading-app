import { useSignIn, useSignUp } from '@clerk/expo';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authErrorMessage, isUnknownIdentifier, toEmail } from '@/lib/auth';
import { useNow } from '@/lib/useNow';
import { colors, font, radius, space } from '@/theme';
import { LogoMark } from './chrome';
import { Button, IconButton, Txt } from './ui';

const CODE_LENGTH = 6;
const RESEND_AFTER_MS = 30_000;

/**
 * Clerk test email for development instances: no email is sent and the code is always 424242.
 * https://clerk.com/docs/guides/development/testing/test-emails-and-phones
 */
const DEV_LOGIN = { email: 'dev+clerk_test@example.com', code: '424242' };

/** Test emails only exist on Clerk development instances (pk_test_ keys); hidden in production. */
export const DEV_LOGIN_AVAILABLE = (process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '').startsWith('pk_test_');

type Step = 'email' | 'code';
type Mode = 'signIn' | 'signUp';

/**
 * Email + emailed code, one screen for both new and returning users: Clerk signs in a known
 * address and signs up an unknown one. When the session is active, AuthSync opens the account.
 * With `dev`, it fills in Clerk's test email and code and signs in by itself.
 * The phone number is asked for later, in KYC.
 */
export function EmailSignIn({ onBack, dev = false }: { onBack: () => void; dev?: boolean }) {
  const insets = useSafeAreaInsets();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [step, setStep] = useState<Step>('email');
  const [mode, setMode] = useState<Mode>('signIn');
  const [emailInput, setEmailInput] = useState(dev ? DEV_LOGIN.email : '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const now = useNow(1000);
  const codeInput = useRef<TextInput>(null);

  const email = toEmail(emailInput);

  /** Starts sign-in (or sign-up for a new address) and emails the code. Returns the flow, or null on error. */
  const sendCode = async (target = email): Promise<Mode | null> => {
    if (!target) return null;
    setBusy(true);
    setError(null);
    try {
      let next: Mode;
      const started = await signIn.create({ identifier: target });
      if (started.error && isUnknownIdentifier(started.error)) {
        const created = await signUp.create({ emailAddress: target });
        if (created.error) throw created.error;
        const sent = await signUp.verifications.sendEmailCode();
        if (sent.error) throw sent.error;
        next = 'signUp';
      } else {
        if (started.error) throw started.error;
        const sent = await signIn.emailCode.sendCode();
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
        const checked = await signIn.emailCode.verifyCode({ code: value });
        if (checked.error) throw checked.error;
        const done = await signIn.finalize();
        if (done.error) throw done.error;
      } else {
        const checked = await signUp.verifications.verifyEmailCode({ code: value });
        if (checked.error) throw checked.error;
        if (signUp.status === 'missing_requirements') {
          // The Clerk instance asks for more than an email (e.g. a password) — a dashboard setting.
          const missing = (signUp.missingFields ?? []).join(', ') || 'more details';
          throw new Error(`Sign-up needs ${missing}, which this app doesn't collect. Ask support to fix the sign-up settings.`);
        }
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
    const sent = mode === 'signIn' ? await signIn.emailCode.sendCode() : await signUp.verifications.sendEmailCode();
    if (sent.error) setError(authErrorMessage(sent.error));
    else setResendAt(Date.now() + RESEND_AFTER_MS);
  };

  useEffect(() => {
    if (step === 'code' && !dev) codeInput.current?.focus();
  }, [step, dev]);

  // Dev login: email is prefilled; send the code, type the test code, verify. Runs once.
  const devStarted = useRef(false);
  useEffect(() => {
    if (!dev || devStarted.current) return;
    devStarted.current = true;
    void Promise.resolve().then(async () => {
      const flow = await sendCode(DEV_LOGIN.email);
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
                setStep('email');
                setError(null);
              } else onBack();
            }}
          />
          <LogoMark size={28} />
        </View>

        {step === 'email' ? (
          <>
            <Txt style={styles.title}>Your email</Txt>
            <Txt v="body" color={colors.textDim} style={styles.sub}>
              We’ll email you a {CODE_LENGTH}-digit code. New here? The same code creates your account.
            </Txt>
            <TextInput
              value={emailInput}
              onChangeText={(t) => setEmailInput(t.replace(/\s/g, '').slice(0, 254))}
              placeholder="you@example.com"
              placeholderTextColor={colors.textFaint}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="next"
              onSubmitEditing={() => void sendCode()}
              style={[styles.input, { marginTop: space.xxl, fontFamily: font.medium, fontSize: 18 }]}
              accessibilityLabel="Email address"
            />
          </>
        ) : (
          <>
            <Txt style={styles.title}>Enter the code</Txt>
            <Txt v="body" color={colors.textDim} style={styles.sub}>
              Sent to <Txt style={{ fontFamily: font.semibold, color: colors.text }}>{email}</Txt>. Check your spam folder if it doesn’t arrive.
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
                  setStep('email');
                  setError(null);
                }}
                hitSlop={8}>
                <Txt v="label" color={colors.accent}>
                  Change email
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
        {step === 'email' ? (
          <Button title="Send code" size="lg" icon="mail-outline" loading={busy} disabled={!email} onPress={() => void sendCode()} />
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
  code: { marginTop: space.xxl, textAlign: 'center', fontSize: 28, letterSpacing: 12, fontFamily: font.monoBold },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.lg },
});
