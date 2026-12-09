import { env } from "../_generated/server";

// Direct UPI payments: the app opens a upi://pay intent to our merchant VPA, the user pays in any
// UPI app and enters the UTR, and an admin confirms it against the merchant statement. No gateway,
// so nothing here is verified automatically.

/**
 * Where payments go. An admin sets it in the admin panel (Payments → UPI review), stored on
 * appConfig. Until then UPI_VPA on Convex, then this default, apply. UPI_VPA="off" hides UPI.
 */
const DEFAULT_VPA = "paytm.sly34ap@pty";
const DEFAULT_PAYEE = "XN Markets";

/** Rupees per $1 credited on a deposit, until an admin sets one (appConfig.inrPerUsd). */
export const DEFAULT_INR_PER_USD = "85";
/** A rate like 85 or 84.50, between 1 and 1000. */
export const RATE_RE = /^\d{1,4}(\.\d{1,2})?$/;

export function depositRate(app: { inrPerUsd?: string }): string {
  const r = app.inrPerUsd;
  return r && RATE_RE.test(r) && Number(r) >= 1 && Number(r) <= 1000 ? r : DEFAULT_INR_PER_USD;
}

/**
 * Rupees paid out per $1 withdrawn (appConfig.withdrawInrPerUsd). Until an admin sets its own,
 * withdrawals use the deposit rate.
 */
export function withdrawRate(app: { inrPerUsd?: string; withdrawInrPerUsd?: string }): string {
  const r = app.withdrawInrPerUsd;
  return r && RATE_RE.test(r) && Number(r) >= 1 && Number(r) <= 1000 ? r : depositRate(app);
}

/** The rupee value of a dollar amount at a rate, rounded down to the paisa. */
export function usdToInr(usd: string, rate: string): string {
  return (Math.floor(Number(usd) * Number(rate) * 100 + 1e-6) / 100).toFixed(2);
}

/** Unsubmitted UPI orders expire after this long. */
export const UPI_ORDER_TTL_MS = 24 * 3600_000;

export type UpiConfig = { vpa: string; payee: string };

/** A UPI ID looks like name@bank. */
export const VPA_RE = /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,63}$/;

/** The UPI ID settings stored on appConfig (see getAppConfig). */
export type UpiSettings = { upiVpa?: string; upiPayee?: string };

export function upiSource(app: UpiSettings): "admin" | "env" | "default" {
  return app.upiVpa ? "admin" : env.UPI_VPA ? "env" : "default";
}

export function upiConfig(app: UpiSettings): UpiConfig | null {
  if (env.UPI_VPA?.trim() === "off") return null;
  const vpa = (app.upiVpa || env.UPI_VPA || DEFAULT_VPA).trim();
  if (!VPA_RE.test(vpa)) return null;
  return { vpa, payee: (app.upiPayee || env.UPI_PAYEE_NAME || DEFAULT_PAYEE).trim() || DEFAULT_PAYEE };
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
