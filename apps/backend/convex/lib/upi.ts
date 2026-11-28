import { env } from "../_generated/server";

// Direct UPI payments: the app opens a upi://pay intent to our merchant VPA, the user pays in any
// UPI app and enters the UTR, and an admin confirms it against the merchant statement. No gateway,
// so nothing here is verified automatically.

/** Merchant VPA (Paytm for Business). UPI_VPA on Convex overrides it; set it to "off" to hide UPI. */
const DEFAULT_VPA = "paytm.sly34ap@pty";
const DEFAULT_PAYEE = "XN Markets";

/** Unsubmitted UPI orders expire after this long. */
export const UPI_ORDER_TTL_MS = 24 * 3600_000;

export type UpiConfig = { vpa: string; payee: string };

export function upiConfig(): UpiConfig | null {
  const vpa = (env.UPI_VPA ?? DEFAULT_VPA).trim();
  if (!vpa || vpa === "off" || !/^[\w.-]+@[\w.-]+$/.test(vpa)) return null;
  return { vpa, payee: (env.UPI_PAYEE_NAME ?? DEFAULT_PAYEE).trim() || DEFAULT_PAYEE };
}

/** The upi://pay link the app opens. `ref` goes in both tr and tn so it shows on the merchant statement. */
export function upiLink(cfg: UpiConfig, paise: number, ref: string, what: "Pro" | "Deposit" = "Pro"): string {
  const q = new URLSearchParams({ pa: cfg.vpa, pn: cfg.payee, am: (paise / 100).toFixed(2), cu: "INR", tr: ref, tn: `XN ${what} ${ref}` });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

/** Short reference the user and admin can read: "XN" + 8 characters, no look-alikes (0/O, 1/I). */
export function upiRef(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `XN${Array.from(bytes, (b) => abc[b % abc.length]).join("")}`;
}

/** Payment screenshots: images only, up to 10 MB. */
export const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;

/** UTRs (UPI reference numbers) are 12 digits. */
export function normalizeUtr(raw: string): string | null {
  const u = raw.replace(/\s/g, "");
  return /^\d{12}$/.test(u) ? u : null;
}
