import { useConvexAuth, useQuery } from 'convex/react';
import { APP_VERSION } from './version';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  accountMetrics,
  accountQuote,
  closePriceFor,
  getSpec,
  money,
  pnlUsd,
  quoteFromBoard,
  withCustomSpread,
  type AccountSnapshot,
  type AccountType,
  type AppNotification,
  type BoardView,
  type Candle,
  type CustomSpread,
  type LivePosition,
  type PendingOrder,
  type Position,
  type Quote,
  type SymbolSpec,
  type WalletKind,
} from '@protrade/shared';
import { useBoot } from './bootstrap';
import { api, convex } from './convex';
import { useApp } from './store';
import { toast } from './toast';

const HEARTBEAT_MS = 15_000;

/** Actions the user just took are confirmed on screen already; toast only what the market did. */
const USER_INITIATED = new Set<AppNotification['kind']>([
  'order_filled',
  'position_closed',
  'order_cancelled',
  'funds_added',
  'funds_withdrawn',
  'account_reset',
  'pro_activated',
]);
const TONE: Record<AppNotification['kind'], 'success' | 'error' | 'info' | 'warn'> = {
  order_filled: 'success',
  pending_triggered: 'success',
  position_closed: 'info',
  tp_hit: 'success',
  sl_hit: 'error',
  margin_call: 'warn',
  stop_out: 'error',
  order_cancelled: 'info',
  order_rejected: 'error',
  order_expired: 'info',
  funds_added: 'success',
  funds_withdrawn: 'success',
  account_reset: 'info',
  pro_activated: 'success',
  pro_granted: 'success',
  admin_message: 'info',
  announcement: 'info',
  support_reply: 'info',
  kyc_approved: 'success',
  kyc_rejected: 'warn',
};

interface AccountRow {
  id: string;
  number: string;
  kind: WalletKind;
  label: string | null;
  accountType: AccountType | null;
  leverage: number;
  balance: string;
  marginCallLevel: string;
  stopOutLevel: string;
  createdAt: number;
  positions: Position[];
  orders: PendingOrder[];
  /** Symbols where this client has their own spread. Missing on a backend from before spread control. */
  spreads?: CustomSpread[];
}

const customSymbols = (acct: AccountRow | null | undefined) => new Set((acct?.spreads ?? []).map((c) => c.symbol));

/** Live valuation of an account from the latest prices (the server re-checks everything on trades). */
function snapshot(acct: AccountRow, board: BoardView | undefined, specs: Record<string, SymbolSpec>): AccountSnapshot {
  const custom = customSymbols(acct);
  const rates = (s: string) => board?.quotes[s];
  const valued = acct.positions.map((p) => {
    const bq = board?.quotes[p.symbol];
    const spec = getSpec(p.symbol);
    if (!bq || !spec) return { p, price: null, pnl: '0' };
    // Each position is valued on the quotes of the account type it opened under, at the client's own spread if they have one.
    const price = closePriceFor(p.side, accountQuote(bq, p.accountType, custom.has(p.symbol) ? specs[p.symbol] : null));
    try {
      return { p, price, pnl: pnlUsd({ spec, side: p.side, lots: p.lots, openPrice: p.openPrice, closePrice: price, rates }).toFixed(8) };
    } catch {
      return { p, price, pnl: '0' };
    }
  });
  const m = accountMetrics(acct.balance, valued.map((x) => ({ margin: x.p.margin, pnl: x.pnl, swap: x.p.swap })));
  const positions: LivePosition[] = valued.map((x) => ({ ...x.p, currentPrice: x.price, pnl: money(x.pnl) }));
  return {
    id: acct.id,
    number: acct.number,
    kind: acct.kind,
    label: acct.label,
    accountType: acct.accountType,
    currency: 'USD',
    leverage: acct.leverage,
    balance: money(m.balance),
    equity: money(m.equity),
    floatingPnl: money(m.floatingPnl),
    usedMargin: money(m.usedMargin),
    freeMargin: money(m.freeMargin),
    marginLevel: m.marginLevel ? m.marginLevel.toFixed(2) : null,
    marginCallLevel: acct.marginCallLevel,
    stopOutLevel: acct.stopOutLevel,
    positions,
    orders: acct.orders,
    createdAt: acct.createdAt,
  };
}

const sameQuote = (a: Quote | undefined, b: Quote) =>
  !!a && a.bid === b.bid && a.ask === b.ask && a.rawBid === b.rawBid && a.state === b.state && a.changePct === b.changePct && a.dayHigh === b.dayHigh && a.dayLow === b.dayLow;

/**
 * Bridges Convex's reactive queries into the app store: prices and feed states, live P/L, feed
 * status, notifications, connection state. Also sends the presence heartbeats that keep the
 * market feed running while the app is open.
 */
export function LiveSync() {
  const accountId = useApp((s) => s.accountId);
  const clientId = useApp((s) => s.clientId);
  const focus = useApp((s) => s.focus);
  const board = useQuery(api.market.board) as BoardView | undefined;
  const status = useQuery(api.market.status);
  const specs = useQuery(api.market.symbols);
  const { isAuthenticated } = useConvexAuth();
  const mine = isAuthenticated && accountId ? { accountId } : 'skip';
  const acct = useQuery(api.accounts.get, mine);
  const notes = useQuery(api.accounts.notifications, mine);

  const boardRef = useRef<BoardView | undefined>(undefined);
  const acctRef = useRef<AccountRow | null | undefined>(undefined);
  const offsetRef = useRef(0);
  const seenRef = useRef<Set<string> | null>(null);
  const applyRef = useRef<() => void>(() => {});

  // Prices, feed states and live P/L. States also age with time (stale / idle), so refresh each second.
  useEffect(() => {
    const apply = () => {
      const b = boardRef.current;
      const st = useApp.getState();
      if (b) {
        const now = Date.now() + offsetRef.current;
        const next: Record<string, Quote> = {};
        let changed = false;
        const type = acctRef.current?.accountType ?? 'standard';
        const custom = customSymbols(acctRef.current);
        for (const spec of Object.values(st.specs)) {
          const q = quoteFromBoard(spec, b, now, type, custom.has(spec.symbol) ? spec : null);
          if (!q) continue;
          const prev = st.quotes[spec.symbol];
          next[spec.symbol] = sameQuote(prev, q) ? prev! : q;
          if (next[spec.symbol] !== prev) changed = true;
        }
        if (changed || Object.keys(next).length !== Object.keys(st.quotes).length) st.setQuotes(next);
      }
      const a = acctRef.current;
      if (a) st.setAccount(snapshot(a, b, st.specs));
    };
    applyRef.current = apply;
    const timer = setInterval(apply, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!board) return;
    boardRef.current = board;
    offsetRef.current = board.serverNow - Date.now();
    const m1: Record<string, Candle> = {};
    for (const [s, q] of Object.entries(board.quotes)) if (q.m1) m1[s] = q.m1;
    useApp.getState().setM1(m1);
    applyRef.current();
  }, [board]);

  // The specs in the store carry the client's own spread, so prices, order tickets and the symbol's
  // pricing page all agree. Keyed by value: the account updates on every trade, its spread rarely.
  // Runs before the account effect below, so a new spread is in place when the account is valued.
  const spreadsKey = JSON.stringify(acct?.spreads ?? []);
  useEffect(() => {
    if (!specs) return;
    const own = new Map((JSON.parse(spreadsKey) as CustomSpread[]).map((c) => [c.symbol, c]));
    useApp.getState().setSpecs(
      specs.map((s) => {
        const c = own.get(s.symbol);
        return c ? withCustomSpread(s, c) : s;
      }),
    );
    applyRef.current();
  }, [specs, spreadsKey]);

  useEffect(() => {
    if (acct === undefined) return;
    acctRef.current = acct;
    if (acct === null && accountId) {
      // The account is gone or isn't this user's (e.g. data was reset): open the user's account again.
      void useBoot.getState().openAccount();
      return;
    }
    applyRef.current();
    if (acct) useBoot.getState().markReady();
  }, [acct, accountId]);

  useEffect(() => {
    if (status) useApp.getState().setStatus(status);
  }, [status]);

  // Notifications: unread badge, and a toast for anything new the market did.
  useEffect(() => {
    if (!notes) return;
    useApp.getState().setUnread(notes.unread);
    const seen = seenRef.current;
    if (seen) {
      for (const n of notes.items) {
        if (seen.has(n.id) || n.read || USER_INITIATED.has(n.kind)) continue;
        const tone = TONE[n.kind];
        toast({ tone, title: n.title, body: n.body });
        void Haptics.notificationAsync(
          tone === 'error' || tone === 'warn' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
        );
      }
    }
    seenRef.current = new Set(notes.items.map((n) => n.id));
  }, [notes]);

  useEffect(() => {
    seenRef.current = null;
  }, [accountId]);

  // Connection state for the offline banner.
  useEffect(() => {
    const set = useApp.getState().setConn;
    set(convex.connectionState().isWebSocketConnected ? 'online' : 'connecting');
    return convex.subscribeToConnectionState((cs) => set(cs.isWebSocketConnected ? 'online' : 'offline'));
  }, []);

  // Presence: heartbeat while in the foreground (and right away when the focused symbol changes).
  useEffect(() => {
    if (!clientId) return;
    let active = AppState.currentState === 'active';
    const beat = () => {
      if (!active) return;
      void convex
        .mutation(api.presence.heartbeat, { clientId, accountId: accountId ?? undefined, focus: useApp.getState().focus, appVersion: APP_VERSION })
        .catch(() => {});
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    const sub = AppState.addEventListener('change', (next) => {
      const nowActive = next === 'active';
      if (nowActive === active) return;
      active = nowActive;
      if (active) beat();
      else void convex.mutation(api.presence.leave, { clientId }).catch(() => {});
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [clientId, accountId, focus]);

  return null;
}
