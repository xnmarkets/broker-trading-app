import { useQuery } from 'convex/react';
import { api } from './convex';
import { useApp } from './store';
import { useNow } from './useNow';

/** XN Markets Pro for this device's account: a paid pass for app features. It does not add funds. */
export function usePro() {
  const accountId = useApp((s) => s.accountId);
  const status = useQuery(api.billing.status, accountId ? { accountId } : 'skip');
  const proUntil = status?.proUntil ?? null;
  const now = useNow();
  return {
    loading: status === undefined,
    active: proUntil !== null && proUntil > now,
    proUntil,
    receipts: status?.receipts ?? [],
    upiOrders: status?.upiOrders ?? [],
  };
}

/** "₹1,499" from paise. */
export function inr(paise: number): string {
  const rupees = paise / 100;
  const [int, frac] = rupees.toFixed(2).split('.') as [string, string];
  // Indian grouping: the last three digits, then pairs (1,49,900).
  const grouped = int.length <= 3 ? int : `${int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${int.slice(-3)}`;
  return `₹${grouped}${frac === '00' ? '' : `.${frac}`}`;
}
