import { useAuth, useSession } from '@clerk/expo';
import { useState } from 'react';
import { authErrorMessage } from './auth';
import { api, convex } from './convex';

/**
 * Step-up check before sensitive actions (withdrawals), using Clerk reverification: Clerk emails a
 * code to the account's address, and once it is entered the session token carries a fresh `fva`
 * (factor verification age) claim. `confirm` hands that token to the backend (stepUp.confirm),
 * which checks Clerk's signature and records the time; accounts.withdraw refuses with
 * REVERIFY_REQUIRED without a recent one, so skipping this screen doesn't help.
 */
export function useEmailReverify() {
  const { session } = useSession();
  const { getToken } = useAuth();
  /** The masked address the code was sent to (e.g. "a***@gmail.com"), or null when no code is pending. */
  const [sentTo, setSentTo] = useState<string | null>(null);

  const needSession = () => {
    if (!session) throw new Error('Your session expired. Sign in again.');
    return session;
  };

  /** Starts a reverification and emails a code to the account's (primary) email address. */
  const sendCode = async () => {
    const s = needSession();
    try {
      const v = await s.startVerification({ level: 'first_factor' });
      const emails = (v.supportedFirstFactors ?? []).filter((f) => f.strategy === 'email_code');
      const factor = emails.find((f) => f.primary) ?? emails[0];
      if (!factor) throw new Error('Your account has no email address to send a code to.');
      await s.prepareFirstFactorVerification({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
      setSentTo(factor.safeIdentifier || 'your email');
    } catch (e) {
      throw new Error(authErrorMessage(e));
    }
  };

  /** Checks the emailed code. Resolves once Clerk marks the reverification complete. */
  const verify = async (code: string) => {
    const s = needSession();
    let status: string;
    try {
      status = (await s.attemptFirstFactorVerification({ strategy: 'email_code', code })).status;
    } catch (e) {
      throw new Error(authErrorMessage(e));
    }
    if (status !== 'complete') throw new Error('Could not confirm it’s you. Request a new code and try again.');
    setSentTo(null);
  };

  /**
   * Sends Clerk's session token, fetched just now (not cached, so its `fva` reflects a
   * reverification that just finished), to the backend to record a recent code entry.
   * The default session token carries `fva`; the "convex" JWT template doesn't.
   */
  const confirm = async () => {
    const token = await getToken({ skipCache: true });
    if (!token) throw new Error('Your session expired. Sign in again.');
    return (await convex.action(api.stepUp.confirm, { sessionToken: token })).ok;
  };

  return { sentTo, sendCode, verify, confirm, cancel: () => setSentTo(null) };
}
