import { create } from 'zustand';
import { api, convex, newClientId } from './convex';
import { load, save } from './storage';
import { DEFAULT_FAVORITES, useApp } from './store';

type Phase = 'loading' | 'welcome' | 'ready';

interface BootState {
  phase: Phase;
  /** The account query has answered at least once (so screens have data). */
  accountLoaded: boolean;
  start: () => Promise<void>;
  createAccount: () => Promise<void>;
  /** Forgets the demo account on this device (the backend keeps it). */
  forget: () => void;
  markReady: () => void;
}

/** Start-up: restore this device's ids and favorites, then either the welcome screen or the app. */
export const useBoot = create<BootState>((set, get) => ({
  phase: 'loading',
  accountLoaded: false,

  start: async () => {
    const [favorites, accountId, storedClientId] = await Promise.all([
      load<string[]>('favorites', DEFAULT_FAVORITES),
      load<string | null>('accountId', null),
      load<string | null>('clientId', null),
    ]);
    const clientId = storedClientId ?? newClientId();
    if (!storedClientId) await save('clientId', clientId);
    const app = useApp.getState();
    app.setFavorites(favorites);
    app.setIds(accountId, clientId);
    set({ phase: accountId ? 'ready' : 'welcome', accountLoaded: false });
  },

  createAccount: async () => {
    const { id } = await convex.mutation(api.accounts.create, {});
    await save('accountId', id);
    useApp.getState().setIds(id, useApp.getState().clientId);
    set({ phase: 'ready', accountLoaded: false });
  },

  forget: () => {
    void save('accountId', null);
    const app = useApp.getState();
    app.setAccount(null);
    app.setIds(null, app.clientId);
    set({ phase: 'welcome', accountLoaded: false });
  },

  markReady: () => {
    if (!get().accountLoaded) set({ accountLoaded: true });
  },
}));
