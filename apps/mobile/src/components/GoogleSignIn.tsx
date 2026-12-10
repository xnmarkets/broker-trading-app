import { useSSO } from '@clerk/expo';
import { useSignInWithGoogle } from '@clerk/expo/google';
import * as AuthSession from 'expo-auth-session';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { authErrorMessage } from '@/lib/auth';
import { colors, space } from '@/theme';
import { Button, Txt } from './ui';

// Lets the Google browser tab hand its result back to the app.
WebBrowser.maybeCompleteAuthSession();

// Android shows the phone's own Google account picker (Credential Manager) when the web client ID
// is set; anywhere else, or without it, sign-in falls back to Clerk's OAuth flow in a browser tab.
const NATIVE_GOOGLE = Platform.OS === 'android' && !!process.env.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID;

/**
 * "Continue with Google": signs in a known Google account and signs up a new one; once the session
 * is active, AuthSync opens the account.
 */
export function GoogleSignInButton() {
  const { startSSOFlow } = useSSO();
  const { startGoogleAuthenticationFlow } = useSignInWithGoogle();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Android: warm the browser so the Google tab opens quickly (only needed for the browser flow).
  useEffect(() => {
    if (NATIVE_GOOGLE) return;
    void WebBrowser.warmUpAsync();
    return () => void WebBrowser.coolDownAsync();
  }, []);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { createdSessionId, setActive, signUp } = NATIVE_GOOGLE
        ? await startGoogleAuthenticationFlow()
        : await startSSOFlow({
            strategy: 'oauth_google',
            redirectUrl: AuthSession.makeRedirectUri({ scheme: 'protrade', path: 'sso-callback' }),
          });
      if (createdSessionId && setActive) {
        await setActive({ session: createdSessionId });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else if (signUp?.status === 'missing_requirements') {
        const missing = (signUp.missingFields ?? []).join(', ') || 'more details';
        setError(`Sign-up needs ${missing}, which this app doesn't collect. Ask support to fix the sign-up settings.`);
      }
      // No session and nothing missing: the user closed the picker or the Google tab. Nothing to say.
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Button title="Continue with Google" tone="secondary" size="lg" icon="logo-google" loading={busy} onPress={() => void start()} />
      {error ? (
        <Txt v="small" color={colors.down} style={{ marginTop: space.sm, lineHeight: 18 }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}
