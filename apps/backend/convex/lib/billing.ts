import { env } from "../_generated/server";

// ProTrade Pro: a pass bought with real money (Razorpay) that unlocks app features. It never adds
// virtual funds and nothing is ever paid out; virtual balances have no monetary value.

export const PRO_PLANS = {
  month: { label: "Pro · 1 month", days: 30, amount: 19_900 },
  year: { label: "Pro · 12 months", days: 365, amount: 149_900 },
} as const;

export type ProPlanId = keyof typeof PRO_PLANS;
export const PRO_PLAN_IDS = Object.keys(PRO_PLANS) as ProPlanId[];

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
}

export async function razorpay<T>(cfg: Pick<BillingConfig, "keyId" | "keySecret">, method: "GET" | "POST", path: string, body?: object): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`${cfg.keyId}:${cfg.keySecret}`)}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
  if (!res.ok) throw new Error(`Razorpay ${method} ${path}: ${res.status} ${json.error?.description ?? ""}`.trim());
  return json as T;
}
