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

/** Default smallest deposit, in dollars credited; the rupee minimum follows the deposit rate. An admin can set a client's own (lib/clientLimits.ts). */
export const DEPOSIT_MIN_USD = 25;
/** Default smallest withdrawal, in dollars. An admin can set a client's own (lib/clientLimits.ts). */
export const WITHDRAW_MIN_USD = 50;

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

/**
 * UTRs: UPI and IMPS references are 12 digits; NEFT and RTGS references (bank transfers to the
 * account details) are 16–22 letters and digits, e.g. SBIN425123456789.
 */
export function normalizeUtr(raw: string): string | null {
  const u = raw.replace(/\s/g, "").toUpperCase();
  return /^\d{12}$/.test(u) || /^[A-Z0-9]{16,22}$/.test(u) ? u : null;
}

/** Bank account users can pay into instead of UPI (NEFT / IMPS / RTGS), set by an admin. */
export type BankAccount = { holder: string; accountNumber: string; ifsc: string; bankName: string; branch: string };

/** IFSC: 4 letters, a zero, then 6 letters or digits (e.g. SBIN0001234). */
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Indian bank account numbers are 9–18 digits. */
export const ACCOUNT_NO_RE = /^\d{9,18}$/;

/** Cleans and checks bank details; returns the error to show, or the cleaned details. */
export function cleanBankAccount(b: BankAccount): { ok: true; bank: BankAccount } | { ok: false; message: string } {
  const text = (s: string) => s.trim().replace(/\s+/g, " ");
  const bank: BankAccount = {
    holder: text(b.holder),
    accountNumber: b.accountNumber.replace(/\s/g, ""),
    ifsc: b.ifsc.replace(/\s/g, "").toUpperCase(),
    bankName: text(b.bankName),
    branch: text(b.branch),
  };
  if (bank.holder.length < 2 || bank.holder.length > 80) return { ok: false, message: "Account holder name: 2–80 characters." };
  if (!ACCOUNT_NO_RE.test(bank.accountNumber)) return { ok: false, message: "Account number: 9–18 digits." };
  if (!IFSC_RE.test(bank.ifsc)) return { ok: false, message: "IFSC looks like SBIN0001234 (11 characters)." };
  if (bank.bankName.length < 2 || bank.bankName.length > 80) return { ok: false, message: "Bank name: 2–80 characters." };
  if (bank.branch.length < 2 || bank.branch.length > 120) return { ok: false, message: "Branch: 2–120 characters." };
  return { ok: true, bank };
}

/** A bank account a user withdraws to: just what a NEFT / IMPS payout needs. */
export type PayoutAccount = { holder: string; accountNumber: string; ifsc: string };

/** Cleans and checks a user's payout account; the account number must be typed twice and match. */
export function cleanPayoutAccount(
  b: PayoutAccount & { confirmAccountNumber: string },
): { ok: true; account: PayoutAccount } | { ok: false; message: string } {
  const account: PayoutAccount = {
    holder: b.holder.trim().replace(/\s+/g, " "),
    accountNumber: b.accountNumber.replace(/\s/g, ""),
    ifsc: b.ifsc.replace(/\s/g, "").toUpperCase(),
  };
  if (account.holder.length < 2 || account.holder.length > 80) return { ok: false, message: "Account holder name: 2–80 characters." };
  if (!ACCOUNT_NO_RE.test(account.accountNumber)) return { ok: false, message: "Account number: 9–18 digits." };
  if (b.confirmAccountNumber.replace(/\s/g, "") !== account.accountNumber) return { ok: false, message: "The account numbers don’t match." };
  if (!IFSC_RE.test(account.ifsc)) return { ok: false, message: "IFSC looks like SBIN0001234 (11 characters)." };
  return { ok: true, account };
}

/** "HDFC A/c ••6789": how a payout account is named in notes and notices. */
export function payoutLabel(a: PayoutAccount): string {
  return `${a.ifsc.slice(0, 4)} A/c ••${a.accountNumber.slice(-4)}`;
}

// ---------------- crypto (USDT) deposits ----------------
// The user sends USDT to the address an admin set, then submits the amount, the transaction hash and
// a screenshot. Like UPI, nothing is verified automatically: an admin checks the hash on the chain
// explorer and approves it in the same review queue. 1 USDT credits $1.

/** Networks an admin can pick for the deposit address. */
export const CRYPTO_NETWORKS = ["TRC20", "BEP20", "ERC20"] as const;

/** Checks and tidies the crypto deposit address an admin enters. */
export function cleanCryptoDeposit(c: { network: string; address: string }): { ok: true; crypto: { network: string; address: string } } | { ok: false; message: string } {
  const network = c.network.trim().toUpperCase();
  const address = c.address.trim();
  if (!(CRYPTO_NETWORKS as readonly string[]).includes(network)) return { ok: false, message: `Network must be one of ${CRYPTO_NETWORKS.join(", ")}.` };
  const valid = network === "TRC20" ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address) : /^0x[0-9a-fA-F]{40}$/.test(address);
  if (!valid) return { ok: false, message: network === "TRC20" ? "A TRC20 address starts with T and is 34 characters." : "A BEP20 / ERC20 address starts with 0x and is 42 characters." };
  return { ok: true, crypto: { network, address } };
}

/** Checks and tidies a USDT address (with its network) a user withdraws to. Same rules as the deposit address. */
export function cleanCryptoAddress(c: { network: string; address: string }): { ok: true; wallet: { network: string; address: string } } | { ok: false; message: string } {
  const r = cleanCryptoDeposit(c);
  return r.ok ? { ok: true, wallet: r.crypto } : r;
}

/** "USDT TRC20 TLsV…uhUzy": how a crypto payout address is named in notes and notices. */
export function cryptoPayoutLabel(w: { network: string; address: string }): string {
  return `USDT ${w.network} ${w.address.slice(0, 4)}…${w.address.slice(-5)}`;
}

/** A transaction hash: 64 hex characters, with or without 0x. Stored lowercase with 0x stripped, so a repeat is caught. */
export function normalizeTxHash(raw: string): string | null {
  const h = raw.trim().replace(/^0x/i, "").toLowerCase();
  return /^[0-9a-f]{64}$/.test(h) ? h : null;
}
