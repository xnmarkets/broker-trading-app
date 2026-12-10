import { useConvexAuth, useQuery } from 'convex/react';
import { Alert } from 'react-native';
import { ACCOUNT_TYPE_INFO, MAX_TRADING_WALLETS, type WalletSummary } from '@protrade/shared';
import { useBoot } from './bootstrap';
import { api, convex } from './convex';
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
/** Live trading wallets; the demo wallet is kept apart from them. */
export const tradingOf = (wallets: WalletSummary[]) => wallets.filter((w) => w.kind !== 'fiat' && !w.demo);
/** Live trading wallets the user can trade on: archived ones are left out. */
export const activeTradingOf = (wallets: WalletSummary[]) => tradingOf(wallets).filter((w) => !w.archived);
export const demoOf = (wallets: WalletSummary[]) => wallets.find((w) => w.demo) ?? null;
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

/** True while the app is trading on the demo wallet. */
export function useIsDemo(): boolean {
  const wallets = useWallets();
  const accountId = useApp((s) => s.accountId);
  return wallets.find((w) => w.id === accountId)?.demo ?? false;
}

/** Switches between the live and demo accounts. Opens the demo wallet the first time. */
export async function switchMode(mode: 'live' | 'demo', wallets: WalletSummary[]): Promise<void> {
  if (mode === 'demo') {
    const res = await convex.mutation(api.accounts.openDemo, {});
    if (!res.ok) throw new Error(res.message);
    await switchWallet(res.id);
  } else {
    const live = activeTradingOf(wallets)[0] ?? tradingOf(wallets)[0];
    if (!live) throw new Error('No live account found');
    await switchWallet(live.id);
  }
}

/**
 * Guards a live-only feature (deposit, withdraw, transfer, KYC, Pro). In demo it asks the user to
 * switch to live and returns false; on live it returns true and the caller carries on.
 */
export function requireLive(isDemo: boolean, wallets: WalletSummary[], feature: string): boolean {
  if (!isDemo) return true;
  Alert.alert('You’re on the demo account', `${feature} is only available on your live account. Switch to live?`, [
    { text: 'Stay on demo', style: 'cancel' },
    { text: 'Switch to live', onPress: () => void switchMode('live', wallets).catch((e: Error) => Alert.alert('Couldn’t switch', e.message)) },
  ]);
  return false;
}
