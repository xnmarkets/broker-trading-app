import { dec, type SymbolSpec } from '@protrade/shared';

/** "$12,345.67" (sign-aware), from a decimal string. Display-only rounding. */
export function usd(v: string | number | null | undefined, opts: { sign?: boolean; dp?: number } = {}): string {
  if (v === null || v === undefined || v === '') return '—';
  const d = dec(v);
  const dp = opts.dp ?? 2;
  const abs = d.abs().toFixed(dp);
  const [int, frac] = abs.split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = `$${grouped}${frac ? `.${frac}` : ''}`;
  if (d.isNegative() && !d.isZero()) return `−${body}`;
  if (opts.sign && d.gt(0)) return `+${body}`;
  return body;
}

export function pct(v: string | number | null | undefined, sign = true): string {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  const s = Math.abs(n).toFixed(2);
  if (n < 0) return `−${s}%`;
  return `${sign && n > 0 ? '+' : ''}${s}%`;
}

/** Group an integer part with thousands separators, keeping the fractional digits as-is. */
export function groupPrice(p: string): string {
  const [i, f] = p.split('.');
  const g = i!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return f !== undefined ? `${g}.${f}` : g;
}

/**
 * Splits a price for broker-style display: "1.08" + "45" (pips, emphasized) + "3" (pipette).
 * Only FX-style quotes (3 or 5 digits) get the split; others return everything in `head`.
 */
export function splitPrice(price: string, spec: Pick<SymbolSpec, 'digits'>): { head: string; big: string; tail: string } {
  if (spec.digits !== 5 && spec.digits !== 3) return { head: groupPrice(price), big: '', tail: '' };
  return { head: price.slice(0, -3), big: price.slice(-3, -1), tail: price.slice(-1) };
}

export const lotsLabel = (l: string) => dec(l).toString();

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export function dateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function clock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function dayLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const t = new Date(now);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, t)) return 'Today';
  const y = new Date(now - 86_400_000);
  if (sameDay(d, y)) return 'Yesterday';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
