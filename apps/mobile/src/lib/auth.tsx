import { isClerkAPIResponseError, useAuth } from '@clerk/expo';
import { useConvexAuth } from 'convex/react';
import { useEffect, useRef } from 'react';
import { useBoot } from './bootstrap';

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
  useEffect(() => {
    if (!restored || isLoading || !clerkLoaded) return;
    if (isAuthenticated) void useBoot.getState().openAccount();
    // Signed in with Clerk, but the backend refused the session (e.g. no Convex token from Clerk):
    // say so and offer sign-out, instead of showing the welcome screen again.
    else if (isSignedIn) void diagnose(getTokenRef.current).then((why) => useBoot.getState().sessionRejected(why));
    else useBoot.getState().signedOut();
  }, [restored, isLoading, clerkLoaded, isAuthenticated, isSignedIn]);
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
  if (e && typeof e === 'object' && 'longMessage' in e && typeof e.longMessage === 'string') return e.longMessage;
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}

/** Sign-in found no user with this email: create one instead. */
export function isUnknownIdentifier(e: unknown): boolean {
  return isClerkAPIResponseError(e) && e.errors.some((x) => x.code === 'form_identifier_not_found');
}
