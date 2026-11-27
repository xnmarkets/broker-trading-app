import { Redirect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

// Google sign-in returns to protrade://sso-callback. Clerk's useSSO already finished the session,
// so this route only exists so the deep link has somewhere to land: straight back to the tabs.
WebBrowser.maybeCompleteAuthSession();

export default function SSOCallback() {
  return <Redirect href="/" />;
}
