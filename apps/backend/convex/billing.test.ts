/// <reference types="vite/client" />
import { approveKyc, setupTest } from "../test/setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { hmacSha256Hex } from "./lib/billing";

const modules = import.meta.glob("./**/*.*s");
const SECRET = "test_secret_123";
const WEBHOOK_SECRET = "whsec_456";
const DAY = 86_400_000;

type T = ReturnType<ReturnType<typeof setupTest>["withIdentity"]>;
const ALICE = { tokenIdentifier: "https://clerk.test|user_alice", subject: "user_alice" };
const BOB = { tokenIdentifier: "https://clerk.test|user_bob", subject: "user_bob" };

/** A fake Razorpay API: orders get sequential ids; payments are whatever the test registers. */
function fakeRazorpay() {
  const payments = new Map<string, Record<string, unknown>>();
  const orderPayments = new Map<string, string[]>();
  const calls: string[] = [];
  let n = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace("/v1", "");
    const method = init?.method ?? "GET";
    calls.push(`${method} ${path}`);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (method === "POST" && path === "/orders") {
      const body = JSON.parse(String(init!.body));
      return json({ id: `order_${++n}`, amount: body.amount, currency: body.currency, status: "created" });
    }
    let m = path.match(/^\/payments\/([^/]+)$/);
    if (m && method === "GET") return payments.has(m[1]!) ? json(payments.get(m[1]!)) : json({ error: { description: "not found" } }, 400);
    m = path.match(/^\/payments\/([^/]+)\/capture$/);
    if (m && method === "POST") {
      const p = { ...payments.get(m[1]!)!, status: "captured" };
      payments.set(m[1]!, p);
      return json(p);
    }
    m = path.match(/^\/orders\/([^/]+)\/payments$/);
    if (m) return json({ items: (orderPayments.get(m[1]!) ?? []).map((id) => payments.get(id)) });
    return json({ error: { description: "unexpected call" } }, 500);
  });
  return {
    fetchMock,
    calls,
    pay(orderId: string, id: string, fields: Record<string, unknown> = {}) {
      payments.set(id, { id, order_id: orderId, amount: 19_900, currency: "INR", status: "captured", method: "upi", ...fields });
      orderPayments.set(orderId, [...(orderPayments.get(orderId) ?? []), id]);
    },
  };
}

async function newAccount(t: T) {
  const id = (await t.mutation(api.accounts.claim, {})).id;
  await approveKyc(t, id);
  return id;
}

async function buy(t: T, accountId: string, plan: "month" | "year" = "month") {
  const res = await t.action(api.billing.createOrder, { accountId, plan });
  if (!res.ok) throw new Error(res.message);
  return res;
}

const sign = (orderId: string, paymentId: string) => hmacSha256Hex(SECRET, `${orderId}|${paymentId}`);

describe("billing", () => {
  let rzp: ReturnType<typeof fakeRazorpay>;

  beforeEach(() => {
    vi.stubEnv("PAID_DEPOSITS_ENABLED", "true");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", SECRET);
    rzp = fakeRazorpay();
    vi.stubGlobal("fetch", rzp.fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("computes HMAC-SHA256 like Razorpay", async () => {
    expect(await hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("reports plans and test mode, without the secret", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const p = await t.query(api.billing.plans, {});
    expect(p).toMatchObject({ enabled: true, testMode: true, keyId: "rzp_test_abc" });
    expect(p.plans.map((x) => [x.id, x.amount])).toEqual([["month", 19_900], ["year", 149_900]]);
    expect(JSON.stringify(p)).not.toContain(SECRET);
  });

  it("activates Pro after a verified payment, once", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const order = await buy(t, accountId);
    expect(order).toMatchObject({ amount: 19_900, currency: "INR", keyId: "rzp_test_abc" });
    rzp.pay(order.orderId, "pay_1");

    const before = Date.now();
    const res = await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_1", signature: await sign(order.orderId, "pay_1") });
    expect(res.ok).toBe(true);
    const proUntil = res.ok ? res.proUntil : 0;
    expect(proUntil).toBeGreaterThanOrEqual(before + 30 * DAY);
    expect(proUntil).toBeLessThan(before + 30 * DAY + 60_000);

    // Confirming again (or a webhook for the same payment) doesn't add more days.
    const again = await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_1", signature: await sign(order.orderId, "pay_1") });
    expect(again).toEqual({ ok: true, proUntil });

    const status = await t.query(api.billing.status, { accountId });
    expect(status.proUntil).toBe(proUntil);
    expect(status.receipts).toHaveLength(1);
    expect(status.receipts[0]).toMatchObject({ plan: "month", amount: 19_900, paymentId: "pay_1", method: "upi" });
    const notes = await t.query(api.accounts.notifications, { accountId });
    expect(notes.items.filter((n) => n.kind === "pro_activated")).toHaveLength(1);
    // Pro never touches the virtual balance.
    expect((await t.query(api.accounts.get, { accountId }))!.balance).toBe("10000.00");
  });

  it("credits demo funds after a verified deposit payment, once", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    expect(await t.action(api.billing.createDepositOrder, { accountId, amount: "50" })).toMatchObject({ ok: false });
    expect(await t.action(api.billing.createDepositOrder, { accountId, amount: "10.5" })).toMatchObject({ ok: false });
    const order = await t.action(api.billing.createDepositOrder, { accountId, amount: "5000" });
    if (!order.ok) throw new Error(order.message);
    expect(order).toMatchObject({ amount: 5_000, currency: "INR", keyId: "rzp_test_abc" });
    rzp.pay(order.orderId, "pay_d1", { amount: 5_000 });

    const sig = await sign(order.orderId, "pay_d1");
    expect((await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_d1", signature: sig })).ok).toBe(true);
    expect((await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_d1", signature: sig })).ok).toBe(true);

    expect((await t.query(api.accounts.get, { accountId }))!.balance).toBe("15000.00");
    const ledger = await t.query(api.accounts.ledger, { accountId });
    expect(ledger[0]).toMatchObject({ type: "DEPOSIT", amount: "5000.00", refId: "pay_d1" });
    expect(ledger.filter((e) => e.type === "DEPOSIT")).toHaveLength(2);
    // A deposit never grants Pro, and isn't listed as a Pro receipt.
    const status = await t.query(api.billing.status, { accountId });
    expect(status).toMatchObject({ proUntil: null, receipts: [] });
  });

  it("won't take a deposit for someone else's account", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const a = await newAccount(t);
    await newAccount(t.withIdentity(BOB));
    expect(await t.withIdentity(BOB).action(api.billing.createDepositOrder, { accountId: a, amount: "1000" })).toEqual({ ok: false, message: "Account not found." });
  });

  it("rejects a forged signature", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const order = await buy(t, accountId);
    rzp.pay(order.orderId, "pay_1");
    const res = await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_1", signature: "0".repeat(64) });
    expect(res.ok).toBe(false);
    expect((await t.query(api.billing.status, { accountId })).proUntil).toBeNull();
  });

  it("won't let another user confirm, sync or buy for an account", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const bob = t.withIdentity(BOB);
    const a = await newAccount(t);
    const b = await newAccount(bob);
    const order = await buy(t, a);
    rzp.pay(order.orderId, "pay_1");
    const signature = await sign(order.orderId, "pay_1");
    // Bob with his own account id, Alice's order:
    expect((await bob.action(api.billing.confirm, { accountId: b, orderId: order.orderId, paymentId: "pay_1", signature })).ok).toBe(false);
    // Bob naming Alice's account:
    expect((await bob.action(api.billing.confirm, { accountId: a, orderId: order.orderId, paymentId: "pay_1", signature })).ok).toBe(false);
    expect(await bob.action(api.billing.sync, { accountId: a })).toEqual({ activated: 0 });
    expect((await bob.action(api.billing.createOrder, { accountId: a, plan: "month" })).ok).toBe(false);
    expect((await bob.query(api.billing.status, { accountId: a })).proUntil).toBeNull();
    expect((await t.query(api.billing.status, { accountId: a })).proUntil).toBeNull();
  });

  it("captures an authorized payment before activating", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const order = await buy(t, accountId);
    rzp.pay(order.orderId, "pay_9", { status: "authorized" });
    const res = await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_9", signature: await sign(order.orderId, "pay_9") });
    expect(res.ok).toBe(true);
    expect(rzp.calls).toContain("POST /payments/pay_9/capture");
  });

  it("ignores a payment for the wrong amount", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const order = await buy(t, accountId);
    rzp.pay(order.orderId, "pay_2", { amount: 100 });
    const res = await t.action(api.billing.confirm, { accountId, orderId: order.orderId, paymentId: "pay_2", signature: await sign(order.orderId, "pay_2") });
    expect(res.ok).toBe(false);
    expect((await t.query(api.billing.status, { accountId })).proUntil).toBeNull();
  });

  it("stacks a second purchase on top of the remaining time", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const first = await buy(t, accountId, "month");
    rzp.pay(first.orderId, "pay_a");
    const r1 = await t.action(api.billing.confirm, { accountId, orderId: first.orderId, paymentId: "pay_a", signature: await sign(first.orderId, "pay_a") });
    const second = await buy(t, accountId, "year");
    rzp.pay(second.orderId, "pay_b", { amount: 149_900 });
    const r2 = await t.action(api.billing.confirm, { accountId, orderId: second.orderId, paymentId: "pay_b", signature: await sign(second.orderId, "pay_b") });
    expect(r1.ok && r2.ok).toBe(true);
    if (r1.ok && r2.ok) expect(r2.proUntil - r1.proUntil).toBe(365 * DAY);
  });

  it("sync activates a payment the app never confirmed", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const order = await buy(t, accountId);
    expect(await t.action(api.billing.sync, { accountId })).toEqual({ activated: 0 });
    rzp.pay(order.orderId, "pay_3");
    expect(await t.action(api.billing.sync, { accountId })).toEqual({ activated: 1 });
    expect((await t.query(api.billing.status, { accountId })).proUntil).not.toBeNull();
    // Nothing left to sync.
    expect(await t.action(api.billing.sync, { accountId })).toEqual({ activated: 0 });
  });

  it("limits how many orders an account can open per hour", async () => {
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    for (let i = 0; i < 10; i++) await buy(t, accountId);
    const res = await t.action(api.billing.createOrder, { accountId, plan: "month" });
    expect(res.ok).toBe(false);
  });

  it("refuses orders when Razorpay keys are missing", async () => {
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    const t = setupTest(modules).withIdentity(ALICE);
    const accountId = await newAccount(t);
    const res = await t.action(api.billing.createOrder, { accountId, plan: "month" });
    expect(res.ok).toBe(false);
    expect(rzp.calls).toHaveLength(0);
  });

  describe("checkout redirect callback", () => {
    const form = (t: T, fields: Record<string, string>) =>
      t.fetch("/razorpay/callback", {
        method: "POST",
        body: new URLSearchParams(fields).toString(),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

    beforeEach(() => vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site"));

    it("verifies the posted result and redirects to the done page", async () => {
      const t = setupTest(modules).withIdentity(ALICE);
      const accountId = await newAccount(t);
      const order = await buy(t, accountId);
      expect(order.callbackUrl).toBe("https://example.convex.site/razorpay/callback");
      rzp.pay(order.orderId, "pay_r");
      const res = await form(t, {
        razorpay_order_id: order.orderId,
        razorpay_payment_id: "pay_r",
        razorpay_signature: await sign(order.orderId, "pay_r"),
      });
      expect(res.status).toBe(303);
      expect(res.headers.get("Location")).toBe("https://example.convex.site/razorpay/done?status=paid");
      expect((await t.query(api.billing.status, { accountId })).proUntil).not.toBeNull();
    });

    it("passes Razorpay's failure reason on", async () => {
      const t = setupTest(modules).withIdentity(ALICE);
      const res = await form(t, { "error[code]": "BAD_REQUEST_ERROR", "error[description]": "Payment failed" });
      const to = new URL(res.headers.get("Location")!);
      expect(to.searchParams.get("status")).toBe("failed");
      expect(to.searchParams.get("message")).toBe("Payment failed");
    });

    it("doesn't activate on a forged post", async () => {
      const t = setupTest(modules).withIdentity(ALICE);
      const accountId = await newAccount(t);
      const order = await buy(t, accountId);
      rzp.pay(order.orderId, "pay_f");
      const res = await form(t, { razorpay_order_id: order.orderId, razorpay_payment_id: "pay_f", razorpay_signature: "f".repeat(64) });
      expect(new URL(res.headers.get("Location")!).searchParams.get("status")).toBe("pending");
      expect((await t.query(api.billing.status, { accountId })).proUntil).toBeNull();
    });
  });

  describe("webhook", () => {
    const post = (t: T, body: string, signature: string) =>
      t.fetch("/razorpay/webhook", { method: "POST", body, headers: { "x-razorpay-signature": signature } });

    it("activates Pro for a signed payment.captured event", async () => {
      vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
      const t = setupTest(modules).withIdentity(ALICE);
      const accountId = await newAccount(t);
      const order = await buy(t, accountId);
      const body = JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: { id: "pay_w", order_id: order.orderId, amount: 19_900, currency: "INR", status: "captured", method: "card" } } },
      });
      const res = await post(t, body, await hmacSha256Hex(WEBHOOK_SECRET, body));
      expect(res.status).toBe(200);
      expect((await t.query(api.billing.status, { accountId })).receipts[0]).toMatchObject({ paymentId: "pay_w", method: "card" });
    });

    it("rejects a bad signature", async () => {
      vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
      const t = setupTest(modules).withIdentity(ALICE);
      const accountId = await newAccount(t);
      const order = await buy(t, accountId);
      const body = JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: { id: "pay_x", order_id: order.orderId, amount: 19_900, currency: "INR", status: "captured" } } },
      });
      const res = await post(t, body, await hmacSha256Hex("wrong", body));
      expect(res.status).toBe(400);
      expect((await t.query(api.billing.status, { accountId })).proUntil).toBeNull();
    });

    it("is off until a webhook secret is set", async () => {
      const t = setupTest(modules).withIdentity(ALICE);
      const res = await post(t, "{}", "x");
      expect(res.status).toBe(503);
    });
  });
});
