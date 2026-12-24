import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction, internalQuery } from "./_generated/server";
import { clerk, clerkConfigured } from "./admin/clerk";
import { clerkIdOf } from "./lib/ids";

// Deposit / withdrawal emails, sent through Resend (https://resend.com). The money mutation is the
// source of truth: it schedules `send` (lib/email.ts), so a Resend or Clerk outage never blocks or
// rolls back a deposit or a withdrawal. The address is the user's primary email in Clerk; users who
// signed up by phone only get no email (the in-app notification still reaches them).
// New withdrawal requests are also emailed to the admin address set on Payments → Withdrawals.
//
// Env (Convex dashboard → Settings → Environment Variables):
//   RESEND_API_KEY - from resend.com → API Keys. Unset = no emails are sent.
//   EMAIL_FROM     - e.g. "XN Markets <noreply@yourdomain.com>", on a domain verified in Resend.

/** Resend's test sender: only delivers to the Resend account's own address. Set EMAIL_FROM for real use. */
const TEST_FROM = "XN Markets <onboarding@resend.dev>";
const ATTEMPTS = 3;
/** PNG, not SVG: Gmail and Outlook don't show SVG images. Served by the website (apps/web/public/email). */
const LOGO_URL = "https://www.xn-markets.com/email/xn-logo.png";

/** The Clerk user to email for a wallet, or null for demo / seeded / erased / pre-login wallets. */
export const recipient = internalQuery({
  args: { accountId: v.id("accounts") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { accountId }) => {
    const acc = await ctx.db.get(accountId);
    if (!acc || acc.demo || acc.seeded || acc.erasedAt || !acc.owner) return null;
    return clerkIdOf(acc.owner);
  },
});

type ClerkUser = {
  primary_email_address_id: string | null;
  email_addresses: Array<{ id: string; email_address: string }>;
};

/** Sends one email to the owner of a wallet. Returns what happened, for the logs. */
export const send = internalAction({
  args: {
    accountId: v.id("accounts"),
    /** Unique per email (e.g. "withdrawal-paid/<ledger id>"): Resend drops a repeat with the same key. */
    key: v.string(),
    subject: v.string(),
    /** Paragraphs of the body, plain text. */
    lines: v.array(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { accountId, key, subject, lines }): Promise<string> => {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) return "skipped: RESEND_API_KEY not set";
    if (!clerkConfigured("app")) return "skipped: CLERK_APP_SECRET_KEY not set";
    const userId: string | null = await ctx.runQuery(internal.emails.recipient, { accountId });
    if (!userId) return "skipped: no user to email";

    let to: string | undefined;
    try {
      const u = await clerk<ClerkUser>("app", "GET", `/users/${userId}`);
      to = (u.email_addresses.find((e) => e.id === u.primary_email_address_id) ?? u.email_addresses[0])?.email_address;
    } catch (e) {
      console.warn(`email ${key}: Clerk lookup failed: ${(e as Error).message}`);
      return `failed: ${(e as Error).message}`;
    }
    if (!to) return "skipped: user has no email address";

    return await deliver(apiKey, to, key, subject, lines, "This is an automated message about your account.");
  },
});

/** Sends one email to an admin address (lib/email.ts emailWithdrawalAlert). Returns what happened, for the logs. */
export const sendToAdmin = internalAction({
  args: { to: v.string(), key: v.string(), subject: v.string(), lines: v.array(v.string()) },
  returns: v.string(),
  handler: async (_ctx, { to, key, subject, lines }): Promise<string> => {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) return "skipped: RESEND_API_KEY not set";
    return await deliver(apiKey, to, key, subject, lines, "This is an automated message for XN Markets admins.");
  },
});

/** Hands one email to Resend, retrying outages and rate limits. */
async function deliver(apiKey: string, to: string, key: string, subject: string, lines: string[], footer: string): Promise<string> {
  const body = JSON.stringify({
    from: env.EMAIL_FROM?.trim() || TEST_FROM,
    to: [to],
    subject,
    text: [...lines, "", "— XN Markets", footer].join("\n\n"),
    html: html(subject, lines, footer),
  });
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": key.slice(0, 256) },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return "sent";
      const msg = `${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`;
      // 4xx other than rate limiting won't get better on a retry (bad key, unverified domain, ...).
      if (res.status !== 429 && res.status < 500) {
        console.warn(`email ${key}: Resend refused: ${msg}`);
        return `failed: ${msg}`;
      }
      if (attempt === ATTEMPTS) {
        console.warn(`email ${key}: Resend failed: ${msg}`);
        return `failed: ${msg}`;
      }
    } catch (e) {
      if (attempt === ATTEMPTS) {
        console.warn(`email ${key}: ${(e as Error).message}`);
        return `failed: ${(e as Error).message}`;
      }
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
  return "failed";
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function html(subject: string, lines: string[], footer: string) {
  const paras = lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#1f2937">${esc(l)}</p>`).join("");
  return (
    `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">` +
    `<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">` +
    `<img src="${LOGO_URL}" width="96" height="71" alt="XN Markets" style="display:block;margin:0 0 22px;border:0;border-radius:10px">` +
    `<h1 style="margin:0 0 18px;font-size:20px;color:#111827">${esc(subject)}</h1>${paras}` +
    `<p style="margin:24px 0 0;font-size:12px;color:#6b7280">XN Markets · ${footer}</p>` +
    `</div></body></html>`
  );
}
