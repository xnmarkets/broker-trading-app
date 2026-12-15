import { isClerkAPIResponseError, isClerkRuntimeError, useAuth } from '@clerk/expo';
import { useConvexAuth } from 'convex/react';
import { useEffect, useRef } from 'react';
import { useBoot } from './bootstrap';
import { useNet, whenOnline } from './net';

/** How long a fresh Clerk session may wait for the backend to accept it before we call it refused. */
const SESSION_GRACE_MS = 8000;

/**
 * Clerk's `useAuth` for Convex, except that fetching a token waits for the internet. Convex takes a
 * failed fetch as "signed out" and doesn't try again, and tokens only last a minute, so any longer
 * gap in the connection would otherwise end the session.
 */
export function useOfflineSafeAuth(): ReturnType<typeof useAuth> {
  const auth = useAuth();
  const getToken: typeof auth.getToken = async (options) => {
    for (;;) {
      await whenOnline();
      try {
        const token = await auth.getToken(options);
        if (token || !useNet.getState().offline) return token;
      } catch (e) {
        if (!useNet.getState().offline) throw e;
      }
    }
  };
  return { ...auth, getToken };
}

/**
 * Follows the sign-in state as Convex sees it (Clerk session validated by the backend): signed in
 * opens the user's account, signed out shows the welcome / phone sign-in screen.
 */
export function AuthSync() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { isLoaded: clerkLoaded, isSignedIn, getToken } = useAuth();
  const restored = useBoot((s) => s.restored);
  // Clerk hands out a new getToken every render; keep it out of the effect's deps or it re-runs forever.
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  // While offline the backend can't accept a session, so don't hold that against it. (Ignored once
  // signed in, so that losing the connection doesn't reopen the account.)
  const waitingForNet = useNet((s) => s.offline) && !!isSignedIn && !isAuthenticated;

  useEffect(() => {
    if (clerkLoaded) useBoot.setState({ clerkReady: true });
  }, [clerkLoaded]);

  useEffect(() => {
    if (!restored || isLoading || !clerkLoaded) return;
    if (isAuthenticated) {
      void useBoot.getState().openAccount();
      return;
    }
    if (!isSignedIn) {
      useBoot.getState().signedOut();
      return;
    }
    // Signed in with Clerk but not (yet) with the backend. Right after signing in this is normal for
    // a moment: Convex still has to fetch and check the new session's token, and it briefly reports
    // "not authenticated" meanwhile. Keep the loading spinner up, and only if the backend still
    // hasn't accepted the session after a grace period, treat it as refused (e.g. no Convex token
    // from Clerk): say why and offer sign-out, instead of flashing that screen on every login.
    useBoot.setState({ phase: 'loading', error: null });
    if (waitingForNet) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void diagnose(getTokenRef.current).then((why) => {
        if (!cancelled) useBoot.getState().sessionRejected(why);
      });
    }, SESSION_GRACE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [restored, isLoading, clerkLoaded, isAuthenticated, isSignedIn, waitingForNet]);
  return null;
}

/** Trimmed, lower-cased email address, or null if it doesn't look like one. */
export function toEmail(input: string): string | null {
  const e = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254 ? e : null;
}

const CONVEX_URL = process.env.EXPO_PUBLIC_CONVEX_URL ?? '';

/** Why the backend refused a Clerk session, in words that point at the setting to fix. */
async function diagnose(getToken: (o: { template: string }) => Promise<string | null>): Promise<string> {
  let token: string | null = null;
  try {
    token = await getToken({ template: 'convex' });
  } catch (e) {
    return `Clerk has no "convex" JWT template (Clerk Dashboard → Integrations → Convex → Activate). ${authErrorMessage(e)}`;
  }
  if (!token) return 'Clerk returned no "convex" token. Activate Clerk Dashboard → Integrations → Convex.';
  try {
    const b64 = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(globalThis.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { iss?: string; aud?: string | string[] };
    const aud = Array.isArray(claims.aud) ? claims.aud.join(',') : claims.aud;
    if (aud !== 'convex') return `Clerk's "convex" token has audience "${aud ?? 'none'}", expected "convex". Fix the JWT template in Clerk.`;
    return `Backend ${CONVEX_URL.replace('https://', '')} doesn't trust ${claims.iss}. Set CLERK_JWT_ISSUER_DOMAIN=${claims.iss} on that Convex deployment and redeploy.`;
  } catch {
    return 'Clerk returned an unreadable token.';
  }
}

/** Clerk's user-facing message for an error, or a plain fallback. */
export function authErrorMessage(e: unknown): string {
  if (isClerkAPIResponseError(e)) {
    const first = e.errors[0];
    return first?.longMessage ?? first?.message ?? e.message;
  }
  if (isClerkRuntimeError(e) && e.code === 'network_error') return 'Couldn’t connect. Check your internet and try again.';
  if (e && typeof e === 'object' && 'longMessage' in e && typeof e.longMessage === 'string') return e.longMessage;
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}

/** Sign-in found no user with this email: create one instead. */
export function isUnknownIdentifier(e: unknown): boolean {
  return isClerkAPIResponseError(e) && e.errors.some((x) => x.code === 'form_identifier_not_found');
}
