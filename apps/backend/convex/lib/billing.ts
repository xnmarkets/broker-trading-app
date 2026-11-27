// XN Markets Pro: a pass bought with real money (direct UPI) that unlocks app features. Payments
// go straight to our merchant VPA (lib/upi.ts) and an admin confirms each one; there's no gateway.

/** The original two plans; they seed the `plans` table (lib/plans.ts). */
export const PRO_PLANS = {
  month: { label: "Pro · 1 month", days: 30, amount: 19_900 },
  year: { label: "Pro · 12 months", days: 365, amount: 149_900 },
} as const;

const DAY_MS = 86_400_000;

/** Buying while Pro is active adds the days on top; otherwise they start now. */
export const extendPro = (current: number | undefined, now: number, days: number) => Math.max(current ?? 0, now) + days * DAY_MS;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Nov 2026", in India time. */
export function formatDay(ms: number): string {
  const d = new Date(ms + 5.5 * 3600_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
