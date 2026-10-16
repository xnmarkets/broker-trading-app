import { formatDistanceToNowStrict } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

// Formatting for the admin: ₹ with Indian grouping, virtual USD, IST dates, masked ids.

export const IST = "Asia/Kolkata";

/** "1,49,900" — Indian digit grouping. */
export function indian(n: number, fraction = 0): string {
  return n.toLocaleString("en-IN", { minimumFractionDigits: fraction, maximumFractionDigits: fraction });
}

/** Paise → "₹1,499" (decimals only when there are paise). */
export function inr(paise: number, opts: { compact?: boolean } = {}): string {
  const rupees = paise / 100;
  if (opts.compact && Math.abs(rupees) >= 1_00_000) {
    return `₹${(rupees / 1_00_000).toLocaleString("en-IN", { maximumFractionDigits: 2 })}L`;
  }
  const hasPaise = Math.round(paise) % 100 !== 0;
  return `${rupees < 0 ? "−" : ""}₹${indian(Math.abs(rupees), hasPaise ? 2 : 0)}`;
}

/** Virtual USD: "$12,345.67". Always paired with the "virtual" tag in the UI. */
export function usd(value: string | number, opts: { sign?: boolean; compact?: boolean } = {}): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const body =
    opts.compact && abs >= 1_000_000
      ? `${(abs / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`
      : opts.compact && abs >= 10_000
        ? `${(abs / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
        : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = n < 0 ? "−" : opts.sign && n > 0 ? "+" : "";
  return `${sign}$${body}`;
}

export function num(n: number, digits = 0): string {
  return n.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** "14 Oct 2026, 17:46 IST" */
export function dateTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  return `${formatInTimeZone(ms, IST, "d MMM yyyy, HH:mm")} IST`;
}

/** "14 Oct 2026" */
export function date(ms: number | null | undefined): string {
  if (!ms) return "—";
  return formatInTimeZone(ms, IST, "d MMM yyyy");
}

/** "2 min ago" */
export function ago(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "never";
  if (Math.abs(now - ms) < 45_000) return "just now";
  const s = formatDistanceToNowStrict(ms, { addSuffix: true });
  return s.replace(" minutes", " min").replace(" minute", " min").replace(" seconds", " s").replace(" hours", " h").replace(" hour", " h");
}

/** "2026-10-14" for the IST day containing ms. */
export const istDay = (ms: number) => formatInTimeZone(ms, IST, "yyyy-MM-dd");
/** UTC ms of 00:00 IST on an IST day. */
export const istDayStart = (day: string) => Date.parse(`${day}T00:00:00.000+05:30`);
export const DAY_MS = 86_400_000;

export function pct(n: number, digits = 1): string {
  return `${n.toLocaleString("en-IN", { maximumFractionDigits: digits })}%`;
}

/** Change vs. a previous value as a percentage; null when there's no base. */
export function delta(cur: number, prev: number | null | undefined): number | null {
  if (prev === null || prev === undefined || prev === 0) return cur === 0 ? 0 : null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export const shortId = (id: string, keep = 6) => (id.length > keep * 2 + 1 ? `${id.slice(0, keep)}…${id.slice(-4)}` : id);

export const PLAN_LABEL: Record<string, string> = { month: "1 month", year: "12 months", funds: "Demo funds" };
export const planLabel = (code: string) => PLAN_LABEL[code] ?? code;

export const METHOD_LABEL: Record<string, string> = { upi: "UPI", card: "Card", netbanking: "Netbanking", wallet: "Wallet", emi: "EMI", other: "Other" };
export const methodLabel = (m: string | null | undefined) => (m ? (METHOD_LABEL[m] ?? m) : "—");

export const rzp = {
  payment: (id: string) => `https://dashboard.razorpay.com/app/payments/${id}`,
  order: (id: string) => `https://dashboard.razorpay.com/app/orders/${id}`,
  refund: (id: string) => `https://dashboard.razorpay.com/app/refunds/${id}`,
};
