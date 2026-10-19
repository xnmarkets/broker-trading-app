import { create } from 'zustand';
import { SYMBOLS, type AccountSnapshot, type Candle, type ProviderStatus, type Quote, type SymbolSpec } from '@protrade/shared';
import { save } from './storage';

export type ConnState = 'connecting' | 'online' | 'offline';

export const DEFAULT_FAVORITES = ['EURUSD', 'XAUUSD', 'BTCUSD', 'GBPUSD', 'USDJPY'];

interface AppState {
  accountId: string | null;
  clientId: string | null;
  conn: ConnState;
  specs: Record<string, SymbolSpec>;
  symbolOrder: string[];
  quotes: Record<string, Quote>;
  /** Forming 1-minute candle per symbol (raw bid), for the chart's live bar. */
  m1: Record<string, Candle>;
  status: ProviderStatus | null;
  /** Account with live P/L, computed on the device from positions + the price board. */
  account: AccountSnapshot | null;
  favorites: string[];
  unread: number;
  /** Symbols on screen; sent with presence heartbeats so they get live slots. */
  focus: string[];

  setIds: (accountId: string | null, clientId: string | null) => void;
  /** Specs with the admin's settings (pricing, lots, trading hours, news mode) from the server. */
  setSpecs: (specs: SymbolSpec[]) => void;
  setConn: (c: ConnState) => void;
  setQuotes: (q: Record<string, Quote>) => void;
  setM1: (m: Record<string, Candle>) => void;
  setStatus: (s: ProviderStatus) => void;
  setAccount: (a: AccountSnapshot | null) => void;
  setFavorites: (f: string[]) => void;
  toggleFavorite: (symbol: string) => void;
  setUnread: (n: number) => void;
  setFocus: (symbols: string[]) => void;
}

export const useApp = create<AppState>((set, get) => ({
  accountId: null,
  clientId: null,
  conn: 'connecting',
  specs: Object.fromEntries(SYMBOLS.map((s) => [s.symbol, s])),
  symbolOrder: SYMBOLS.map((s) => s.symbol),
  quotes: {},
  m1: {},
  status: null,
  account: null,
  favorites: DEFAULT_FAVORITES,
  unread: 0,
  focus: [],

  setIds: (accountId, clientId) => set({ accountId, clientId }),
  setSpecs: (list) => set({ specs: Object.fromEntries(list.map((s) => [s.symbol, s])) }),
  setConn: (conn) => set({ conn }),
  setQuotes: (quotes) => set({ quotes }),
  setM1: (m1) => set({ m1 }),
  // The data plan decides which symbols exist in the app; keep the catalogue's order.
  setStatus: (status) =>
    set({
      status,
      symbolOrder: status.symbols.length ? SYMBOLS.map((s) => s.symbol).filter((s) => status.symbols.includes(s)) : SYMBOLS.map((s) => s.symbol),
    }),
  setAccount: (account) => set({ account }),
  setFavorites: (favorites) => set({ favorites }),
  toggleFavorite: (symbol) => {
    const cur = get().favorites;
    const favorites = cur.includes(symbol) ? cur.filter((s) => s !== symbol) : [...cur, symbol];
    set({ favorites });
    void save('favorites', favorites);
  },
  setUnread: (unread) => set({ unread }),
  setFocus: (focus) => set({ focus }),
}));

export const useQuote = (symbol: string | undefined) => useApp((s) => (symbol ? s.quotes[symbol] : undefined));
export const useSpec = (symbol: string | undefined) => useApp((s) => (symbol ? s.specs[symbol] : undefined));
/** The account type prices are shown for; Standard until the user picks one. */
export const useAccountType = () => useApp((s) => s.account?.accountType ?? 'standard');
