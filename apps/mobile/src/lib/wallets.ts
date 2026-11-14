import { useConvexAuth, useQuery } from 'convex/react';
import { ACCOUNT_TYPE_INFO, MAX_TRADING_WALLETS, type WalletSummary } from '@protrade/shared';
import { useBoot } from './bootstrap';
import { api } from './convex';
import { save } from './storage';
import { useApp } from './store';

// A user holds one fiat wallet — the cash hub deposits land in and withdrawals leave from — plus up
// to MAX_TRADING_WALLETS trading wallets they open themselves. Money moves between them by transfer.
// `accountId` in the store is the trading wallet currently being traded; the fiat wallet is found
// from this list rather than being held separately, so it can never drift out of date.

const NONE: WalletSummary[] = [];

/** Every wallet the signed-in user has, fiat first. Empty while loading or signed out. */
export function useWallets(): WalletSummary[] {
  const phase = useBoot((s) => s.phase);
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.accounts.wallets, isAuthenticated && phase === 'ready' ? {} : 'skip') ?? NONE;
}

export const fiatOf = (wallets: WalletSummary[]) => wallets.find((w) => w.kind === 'fiat') ?? null;
export const tradingOf = (wallets: WalletSummary[]) => wallets.filter((w) => w.kind !== 'fiat');
export const canOpenWallet = (wallets: WalletSummary[]) => tradingOf(wallets).length < MAX_TRADING_WALLETS;

/**
 * What to call a wallet on screen: the name the user gave it, else "Fiat Wallet" for the cash hub
 * and the account type plus the last digits of the number for a trading wallet.
 */
export function walletLabel(w: Pick<WalletSummary, 'kind' | 'label' | 'number' | 'accountType'>): string {
  if (w.label) return w.label;
  if (w.kind === 'fiat') return 'Fiat Wallet';
  const type = w.accountType ? ACCOUNT_TYPE_INFO[w.accountType].name : 'Standard';
  return `${type} · ${w.number.slice(-4)}`;
}

/** Switches which trading wallet the app is trading on, and remembers it for the next launch. */
export async function switchWallet(id: string) {
  const app = useApp.getState();
  if (app.accountId === id) return;
  app.setAccount(null);
  app.setIds(id, app.clientId);
  await save('accountId', id);
}
