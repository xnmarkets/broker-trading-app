import { create } from 'zustand';
import { api, convex, newClientId } from './convex';
import { load, save } from './storage';
import { DEFAULT_FAVORITES, useApp } from './store';

type Phase = 'loading' | 'signedOut' | 'ready';

interface BootState {
  phase: Phase;
  /** Device preferences (favorites, client id, any account id from before login) are loaded. */
  restored: boolean;
  /** Clerk has loaded and knows whether anyone is signed in. */
  clerkReady: boolean;
  /** The account query has answered at least once (so screens have data). */
  accountLoaded: boolean;
  /** Opening the signed-in user's account failed; the loading screen offers a retry. */
  error: string | null;
  start: () => Promise<void>;
  /** Signed in: open the user's account (adopting this device's pre-login account, if any). */
  openAccount: () => Promise<void>;
  signedOut: () => void;
  /** Clerk has a session but the backend rejected it: the loading screen shows why, with sign-out. */
  sessionRejected: (reason?: string) => void;
  markReady: () => void;
}

/** Account id last used on this device. Before login existed, this was the only credential. */
let deviceAccountId: string | null = null;
let opening: Promise<void> | null = null;

/** Start-up: restore this device's ids and favorites. Sign-in state then decides the screen (see AuthSync). */
export const useBoot = create<BootState>((set, get) => ({
  phase: 'loading',
  restored: false,
  clerkReady: false,
  accountLoaded: false,
  error: null,

  start: async () => {
    const [favorites, accountId, storedClientId] = await Promise.all([
      load<string[]>('favorites', DEFAULT_FAVORITES),
      load<string | null>('accountId', null),
      load<string | null>('clientId', null),
    ]);
    const clientId = storedClientId ?? newClientId();
    if (!storedClientId) await save('clientId', clientId);
    deviceAccountId = accountId;
    const app = useApp.getState();
    app.setFavorites(favorites);
    app.setIds(null, clientId);
    set({ restored: true });
  },

  openAccount: () => {
    opening ??= (async () => {
      set({ phase: 'loading', error: null });
      try {
        const { id } = await convex.mutation(api.accounts.claim, deviceAccountId ? { deviceAccountId } : {});
        deviceAccountId = id;
        await save('accountId', id);
        useApp.getState().setIds(id, useApp.getState().clientId);
        set({ phase: 'ready', accountLoaded: false });
      } catch {
        set({ error: 'Couldn’t open your account. Check your connection and try again.' });
      } finally {
        opening = null;
      }
    })();
    return opening;
  },

  // The stored account id stays: it's this user's own account, which nobody else can claim.
  signedOut: () => {
    const app = useApp.getState();
    app.setAccount(null);
    app.setIds(null, app.clientId);
    set({ phase: 'signedOut', accountLoaded: false, error: null });
  },

  sessionRejected: (reason) => {
    set({
      phase: 'loading',
      accountLoaded: false,
      error: `You’re signed in, but XN Markets couldn’t verify your session.${reason ? `\n\n${reason}` : ''}`,
    });
  },

  markReady: () => {
    if (!get().accountLoaded) set({ accountLoaded: true });
  },
}));
