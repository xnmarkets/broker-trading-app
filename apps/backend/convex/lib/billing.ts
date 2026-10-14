import { env } from "../_generated/server";

// XN Markets Pro: a pass bought with real money (Razorpay) that unlocks app features. It never adds
// virtual funds and nothing is ever paid out; virtual balances have no monetary value.

/** The original two plans; they seed the `plans` table (lib/plans.ts). */
export const PRO_PLANS = {
  month: { label: "Pro · 1 month", days: 30, amount: 19_900 },
  year: { label: "Pro · 12 months", days: 365, amount: 149_900 },
} as const;


const DAY_MS = 86_400_000;

export function billingConfig() {
  const keyId = env.RAZORPAY_KEY_ID?.trim() ?? "";
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim() ?? "";
  return {
    keyId,
    keySecret,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "",
    enabled: keyId !== "" && keySecret !== "",
    testMode: keyId.startsWith("rzp_test_"),
  };
}

export type BillingConfig = ReturnType<typeof billingConfig>;

/** Buying while Pro is active adds the days on top; otherwise they start now. */
export const extendPro = (current: number | undefined, now: number, days: number) => Math.max(current ?? 0, now) + days * DAY_MS;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Nov 2026", in India time. */
export function formatDay(ms: number): string {
  const d = new Date(ms + 5.5 * 3600_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const encoder = new TextEncoder();

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison for signatures. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checkout's success callback signs `order_id|payment_id` with the key secret. */
export async function checkoutSignatureValid(secret: string, orderId: string, paymentId: string, signature: string) {
  return safeEqual(await hmacSha256Hex(secret, `${orderId}|${paymentId}`), signature);
}

export interface RzpOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

export interface RzpPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method?: string | null;
  /** Razorpay's fee and the GST on it (paise), once captured. */
  fee?: number | null;
  tax?: number | null;
  amount_refunded?: number;
  refund_status?: string | null;
  captured?: boolean;
  created_at?: number;
  error_description?: string | null;
}

export interface RzpRefund {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: "pending" | "processed" | "failed";
  created_at?: number;
}

export async function razorpay<T>(
  cfg: Pick<BillingConfig, "keyId" | "keySecret">,
  method: "GET" | "POST",
  path: string,
  body?: object,
  headers: Record<string, string> = {},
): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`${cfg.keyId}:${cfg.keySecret}`)}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
  if (!res.ok) throw new Error(`Razorpay ${method} ${path}: ${res.status} ${json.error?.description ?? ""}`.trim());
  return json as T;
}

/** Payment fields never stored: Razorpay keeps card, UPI and bank details; we keep only the method. */
const SENSITIVE = new Set(["card", "card_id", "vpa", "bank", "wallet_id", "email", "contact", "acquirer_data", "token_id", "upi"]);

/** A copy of a Razorpay payload with card / UPI / bank / contact details removed. */
export function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.has(k) ? "[removed]" : scrub(v);
    return out;
  }
  return value;
}

/** Razorpay dashboard links (the dashboard switches test / live itself). */
export const rzpDashboard = {
  payment: (id: string) => `https://dashboard.razorpay.com/app/payments/${id}`,
  order: (id: string) => `https://dashboard.razorpay.com/app/orders/${id}`,
  refund: (id: string) => `https://dashboard.razorpay.com/app/refunds/${id}`,
};
