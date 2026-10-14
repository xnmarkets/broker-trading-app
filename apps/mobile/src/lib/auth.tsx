import { isClerkAPIResponseError } from '@clerk/expo';
import { useConvexAuth } from 'convex/react';
import { useEffect } from 'react';
import { useBoot } from './bootstrap';

/**
 * Follows the sign-in state as Convex sees it (Clerk session validated by the backend): signed in
 * opens the user's account, signed out shows the welcome / phone sign-in screen.
 */
export function AuthSync() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const restored = useBoot((s) => s.restored);
  useEffect(() => {
    if (!restored || isLoading) return;
    if (isAuthenticated) void useBoot.getState().openAccount();
    else useBoot.getState().signedOut();
  }, [restored, isLoading, isAuthenticated]);
  return null;
}

/** "+91" + "98765 43210" → "+919876543210", or null if it can't be a phone number. */
export function toE164(countryCode: string, number: string): string | null {
  const cc = countryCode.replace(/[^\d]/g, '');
  const n = number.replace(/[^\d]/g, '').replace(/^0+/, '');
  if (!cc || cc.length > 3 || n.length < 6 || cc.length + n.length > 15) return null;
  return `+${cc}${n}`;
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

/** Sign-in found no user with this number: create one instead. */
export function isUnknownNumber(e: unknown): boolean {
  return isClerkAPIResponseError(e) && e.errors.some((x) => x.code === 'form_identifier_not_found');
}
