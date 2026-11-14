/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dec, serverMinutes } from "@protrade/shared";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { hmacSha256Hex } from "./lib/billing";
import { createAccount } from "./lib/engine";
import { istDay } from "./lib/ids";
import { ALICE, BOB, asAdmin, claim, expectCode, key, pinMarketOpen, seedBoard, stubAdminEnv, symbolSettings, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
const DAY = 86_400_000;
const WEBHOOK_SECRET = "whsec_test";

const ledgerSum = async (t: T, accountId: Id<"accounts">) =>
  (await t.run(async (ctx) => ctx.db.query("ledger").withIndex("by_account", (q) => q.eq("accountId", accountId)).collect()))
    .reduce((s, r) => s.plus(r.amount), dec(0))
    .toFixed(2);

const account = (t: T, id: Id<"accounts">) => t.run(async (ctx) => (await ctx.db.get(id))!);

async function paidPayment(t: T, accountId: Id<"accounts">, opts: { amount?: number; days?: number; paymentId?: string } = {}) {
  const now = Date.now();
  return await t.run(async (ctx) => {
    const acc = (await ctx.db.get(accountId))!;
    const days = opts.days ?? 30;
    await ctx.db.patch(accountId, { proUntil: Math.max(acc.proUntil ?? 0, now) + days * DAY, firstPaidAt: acc.firstPaidAt ?? now });
    return await ctx.db.insert("payments", {
      accountId,
      plan: days > 300 ? "year" : "month",
      amount: opts.amount ?? 19_900,
      currency: "INR",
      orderId: `order_${opts.paymentId ?? "1"}`,
      status: "paid",
      paymentId: opts.paymentId ?? "pay_1",
      method: "upi",
      paidAt: now,
      days,
    });
  });
}

const positionIdOf = (res: unknown) => (res as { position: { id: string } }).position.id;

describe("admin actions", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("writes an audit row with before, after and the reason in the same transaction", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as, id } = await asAdmin(t, "support");
    await expectCode(as.mutation(api.admin.users.block, { accountId: acc, reason: " " }), "INVALID");
    await as.mutation(api.admin.users.block, { accountId: acc, reason: "Chargeback abuse" });
    const rows = await t.run(async (ctx) => ctx.db.query("adminAudit").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      adminId: id,
      adminEmail: "support@protrade.test",
      adminRole: "support",
      action: "account.block",
      targetType: "account",
      targetId: acc,
      before: { status: "ACTIVE" },
      after: { status: "BLOCKED" },
      reason: "Chargeback abuse",
    });
    expect((await account(t, acc)).status).toBe("BLOCKED");
  });

  it("stops a blocked account from trading and from buying Pro", async () => {
    const t = setupTest(modules);
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.users.block, { accountId: acc, reason: "Fraud review" });
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() })).toMatchObject({ ok: false, code: "ACCOUNT_BLOCKED" });
    expect(await alice.action(api.billing.createOrder, { accountId: acc, plan: "month" })).toMatchObject({ ok: false, message: expect.stringMatching(/blocked/) });
    expect((await alice.query(api.accounts.get, { accountId: acc }))?.status).toBe("BLOCKED");
  });

  it("caps Support: $100,000 virtual per adjustment and 30 days of Pro", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "support");
    await expectCode(as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "100000.01", reason: "test" }), "FORBIDDEN");
    await as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "100000", reason: "test" });
    expect((await account(t, acc)).balance).toBe("110000.00");
    await expectCode(as.mutation(api.admin.users.grantPro, { accountId: acc, days: 31, reason: "test" }), "FORBIDDEN");
    await as.mutation(api.admin.users.grantPro, { accountId: acc, days: 30, reason: "test" });
    const owner = (await asAdmin(t, "owner")).as;
    await owner.mutation(api.admin.users.grantPro, { accountId: acc, days: 365, reason: "partner" });
  });

  it("keeps virtual adjustments inside $0 and the max virtual balance, labelled in the ledger", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "owner");
    await expectCode(as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "-10000.01", reason: "test" }), "INVALID");
    await expectCode(as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "9990000.01", reason: "test" }), "INVALID");
    await expectCode(as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "abc", reason: "test" }), "INVALID");
    await as.mutation(api.admin.users.adjustBalance, { accountId: acc, amount: "-250.50", reason: "Duplicate credit" });
    const last = await t.run(async (ctx) => ctx.db.query("ledger").withIndex("by_account", (q) => q.eq("accountId", acc)).order("desc").first());
    expect(last).toMatchObject({ type: "ADMIN_ADJUSTMENT", amount: "-250.50", balanceAfter: "9749.50", refId: null });
    expect(last?.note).toMatch(/Virtual adjustment by support: Duplicate credit/);
    expect(await ledgerSum(t, acc)).toBe("9749.50");
  });

  it("masks phones and audits every reveal", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "finance");
    const row = await as.query(api.admin.users.get, { accountId: acc });
    expect(row?.row.phone).toBe("+91 98•••••210");
    expect(await as.mutation(api.admin.users.revealPhone, { accountId: acc })).toBe(ALICE.phoneNumber);
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").collect());
    expect(audit.map((a) => a.action)).toEqual(["account.reveal_phone"]);
  });

  it("grants and revokes Pro without going below now", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    const { proUntil } = await as.mutation(api.admin.users.grantPro, { accountId: acc, days: 10, reason: "goodwill" });
    expect(proUntil).toBeGreaterThan(Date.now() + 9 * DAY);
    const res = await as.mutation(api.admin.users.revokePro, { accountId: acc, days: 400, reason: "mistake" });
    expect(res.proUntil).toBeLessThanOrEqual(Date.now());
    expect(res.proUntil).toBeGreaterThan(Date.now() - 5_000);
    const n = await t.run(async (ctx) => ctx.db.query("notifications").withIndex("by_account", (q) => q.eq("accountId", acc)).collect());
    expect(n.some((x) => x.kind === "pro_granted")).toBe(true);
  });

  it("erases a user: phone gone, money records kept under the account number", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    await paidPayment(t, acc);
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.users.erase, { accountId: acc, confirmNumber: "x", reason: "DPDP request" }), "FORBIDDEN");
    const { as } = await asAdmin(t, "owner");
    const number = (await account(t, acc)).number;
    await expectCode(as.mutation(api.admin.users.erase, { accountId: acc, confirmNumber: "123", reason: "DPDP request" }), "INVALID");
    await as.mutation(api.admin.users.erase, { accountId: acc, confirmNumber: number, reason: "DPDP request" });
    const after = await account(t, acc);
    expect(after.phone).toBeUndefined();
    expect(after.erasedAt).toBeDefined();
    expect(after.status).toBe("BLOCKED");
    expect(await t.run(async (ctx) => ctx.db.query("payments").collect())).toHaveLength(1);
  });

  it("closes positions and cancels orders with a reason", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const placed = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "1", idempotencyKey: key() });
    expect(placed.ok).toBe(true);
    const pending = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy_limit", lots: "1", price: "1.09000", idempotencyKey: key() });
    expect(pending.ok).toBe(true);
    const { as } = await asAdmin(t, "support");
    const positionId = positionIdOf(placed) as Id<"positions">;
    await expectCode(as.mutation(api.admin.users.forceClose, { accountId: acc, positionId, reason: "" }), "INVALID");
    const res = await as.mutation(api.admin.users.forceClose, { accountId: acc, positionId, reason: "Stuck position" });
    expect(res.closePrice).toBe("1.10000");
    expect((await t.run(async (ctx) => ctx.db.query("trades").first()))?.reason).toBe("admin");
    await as.mutation(api.admin.users.cancelOrder, { accountId: acc, orderId: (pending as { order: { id: string } }).order.id as Id<"orders">, reason: "Requested by user" });
    expect(await t.run(async (ctx) => ctx.db.query("orders").collect())).toHaveLength(0);
    expect((await account(t, acc)).tradeCount).toBe(1);
  });
});

describe("symbol settings in the engine", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("pausing a symbol blocks new orders but still allows closing", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { XAUUSD: ["2650.00", "2650.50"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const open = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "XAUUSD", type: "buy", lots: "0.1", idempotencyKey: key() });
    expect(open.ok).toBe(true);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.markets.updateSymbol, { symbol: "XAUUSD", tradingPaused: true, settings: symbolSettings("XAUUSD"), note: "News", reason: "NFP release" });
    const blocked = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "XAUUSD", type: "sell", lots: "0.1", idempotencyKey: key() });
    expect(blocked).toMatchObject({ ok: false, code: "TRADING_PAUSED" });
    const close = await alice.mutation(api.trading.closePosition, { accountId: acc, positionId: positionIdOf(open) });
    expect(close.ok).toBe(true);
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").first());
    expect(audit).toMatchObject({ action: "symbol.pause", before: { tradingPaused: false }, after: { tradingPaused: true }, reason: "NFP release" });
  });

  it("applies commission, max leverage and spread overrides to new orders and quotes", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    const base = symbolSettings("EURUSD");
    await as.mutation(api.admin.markets.updateSymbol, {
      symbol: "EURUSD",
      tradingPaused: false,
      settings: { ...base, pricing: { ...base.pricing, standard: { spreadPoints: 20, commissionPerSide: "7.50" } }, maxLeverage: 10 },
      note: null,
      reason: "Risk review",
    });
    const alice = t.withIdentity(ALICE);
    // Max leverage 10: 0.5 lot × 100,000 × 1.10010 / 10 = $5,500.50 margin; opening commission 0.5 × $7.50.
    const res = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "0.5", idempotencyKey: key() });
    expect(res).toMatchObject({ ok: true, position: { commission: "3.75", margin: "5500.50" } });
    // A raw tick through ingest gets the overridden Standard spread: 20 points split across bid and
    // ask. Zero Spread keeps the market spread.
    await t.mutation(internal.feed.ingest, { runnerId: "test-runner", ticks: [{ symbol: "EURUSD", bid: "1.20000", ask: "1.20000", ts: Date.now() }], connected: true });
    const q = await t.run(async (ctx) => (await ctx.db.query("board").first())!.quotes.EURUSD!);
    expect([q.bid, q.ask]).toEqual(["1.19990", "1.20010"]);
    expect(q.tiers?.zero).toEqual({ bid: "1.20000", ask: "1.20000" });
  });

  it("news mode widens every account type to the news spread; trading hours close the symbol", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { XAUUSD: ["2400.00", "2400.10"] });
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.markets.setNewsMode, { symbol: "XAUUSD", minutes: 30, reason: "CPI release" });
    await t.mutation(internal.feed.ingest, { runnerId: "test-runner", ticks: [{ symbol: "XAUUSD", bid: "2400.00", ask: "2400.10", ts: Date.now() }], connected: true });
    const q = await t.run(async (ctx) => (await ctx.db.query("board").first())!.quotes.XAUUSD!);
    // Gold's news spread is 50 points ($0.50), around the 2400.05 mid.
    expect(q.tiers?.zero).toEqual({ bid: "2399.80", ask: "2400.30" });

    // Trading hours (server time) that exclude now: new orders are refused as market closed.
    const hhmm = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const nowMin = serverMinutes(Date.now());
    const from = nowMin + 120;
    const to = nowMin + 180;
    await as.mutation(api.admin.markets.updateSymbol, {
      symbol: "XAUUSD",
      tradingPaused: false,
      settings: symbolSettings("XAUUSD", { tradingHours: { from: hhmm(from), to: hhmm(to) } }),
      note: null,
      reason: "Shorter session",
    });
    const res = await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId: acc, symbol: "XAUUSD", type: "buy", lots: "0.01", idempotencyKey: key() });
    expect(res).toMatchObject({ ok: false, code: "MARKET_CLOSED" });
  });
});

describe("outage: close all at the last valid price", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("closes buys at the bid and sells at the ask, cancels orders, books the ledger, and is idempotent", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10020"] });
    const a = await claim(t, ALICE);
    const b = await claim(t, BOB);
    await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId: a, symbol: "EURUSD", type: "buy", lots: "1", idempotencyKey: key() });
    await t.withIdentity(BOB).mutation(api.trading.placeOrder, { accountId: b, symbol: "EURUSD", type: "sell", lots: "1", idempotencyKey: key() });
    await t.withIdentity(BOB).mutation(api.trading.placeOrder, { accountId: b, symbol: "EURUSD", type: "sell_limit", lots: "1", price: "1.11000", idempotencyKey: key() });
    // The feed goes stale: last valid quote 1.10100 / 1.10120, two minutes old.
    await seedBoard(t, { EURUSD: ["1.10100", "1.10120"] }, Date.now() - 120_000);
    const { as } = await asAdmin(t, "admin");
    const preview = await as.query(api.admin.markets.outagePreview, { symbol: "EURUSD" });
    expect(preview).toMatchObject({ positions: 2, users: 2, pendingOrders: 1 });
    const res = await as.mutation(api.admin.markets.closeAllAtLastPrice, { symbol: "EURUSD", reason: "AllTick outage" });
    expect(res).toMatchObject({ closed: 2, cancelled: 1, continuing: false });
    const trades = await t.run(async (ctx) => ctx.db.query("trades").collect());
    const buy = trades.find((x) => x.side === "buy")!;
    const sell = trades.find((x) => x.side === "sell")!;
    expect([buy.closePrice, buy.reason]).toEqual(["1.10100", "outage"]);
    expect([sell.closePrice, sell.reason]).toEqual(["1.10120", "outage"]);
    expect(buy.profit).toBe("80.00"); // bought at 1.10020, closed at 1.10100
    expect(sell.profit).toBe("-120.00"); // sold at 1.10000, closed at 1.10120
    for (const id of [a, b]) expect(await ledgerSum(t, id)).toBe((await account(t, id)).balance);
    const again = await as.mutation(api.admin.markets.closeAllAtLastPrice, { symbol: "EURUSD", reason: "AllTick outage" });
    expect(again).toMatchObject({ closed: 0, cancelled: 0 });
    const notes = await t.run(async (ctx) => ctx.db.query("notifications").collect());
    expect(notes.filter((n) => n.title.includes("outage"))).toHaveLength(2);
  });
});

describe("refunds (mocked Razorpay)", () => {
  let calls: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }>;
  let fail = false;

  beforeEach(() => {
    stubAdminEnv();
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    calls = [];
    fail = false;
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname.replace("/v1", "");
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({ path, body, headers: (init?.headers ?? {}) as Record<string, string> });
        if (fail) return new Response(JSON.stringify({ error: { description: "The amount is invalid" } }), { status: 400 });
        const m = path.match(/^\/payments\/([^/]+)\/refund$/);
        if (m) return new Response(JSON.stringify({ id: `rfnd_${++n}`, payment_id: m[1], amount: body.amount, currency: "INR", status: "processed" }));
        return new Response(JSON.stringify({ error: { description: "unexpected" } }), { status: 500 });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("full refund with revoke: Razorpay, payment, Pro expiry and audit all update", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const payment = await paidPayment(t, acc, { days: 30 });
    await paidPayment(t, acc, { days: 30, paymentId: "pay_2" }); // 60 days of Pro in total
    const before = (await account(t, acc)).proUntil!;
    const { as } = await asAdmin(t, "finance");
    const res = await as.action(api.admin.payments.refund, { paymentId: payment, amount: 19_900, reason: "Bought twice", proAction: "revoke", idempotencyKey: "refund-key-1" });
    expect(res.status).toBe("processed");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/payments/pay_1/refund");
    expect(calls[0]!.headers["X-Refund-Idempotency"]).toBe("refund-key-1");
    const p = await t.run(async (ctx) => (await ctx.db.get(payment))!);
    expect(p).toMatchObject({ status: "refunded", amountRefunded: 19_900, daysRevoked: 30 });
    expect((await account(t, acc)).proUntil).toBe(before - 30 * DAY);
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").collect());
    expect(audit[0]).toMatchObject({ action: "payment.refund", targetId: payment, reason: "Bought twice", after: { proAction: "revoke", daysRevoked: 30 } });
  });

  it("partial refund keeping Pro, and never more than what was paid", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const payment = await paidPayment(t, acc);
    const before = (await account(t, acc)).proUntil!;
    const { as } = await asAdmin(t, "admin");
    await as.action(api.admin.payments.refund, { paymentId: payment, amount: 10_000, reason: "Goodwill", proAction: "keep", idempotencyKey: "refund-key-a" });
    expect(await t.run(async (ctx) => (await ctx.db.get(payment))!)).toMatchObject({ status: "partially_refunded", amountRefunded: 10_000 });
    expect((await account(t, acc)).proUntil).toBe(before);
    await expectCode(as.action(api.admin.payments.refund, { paymentId: payment, amount: 10_000, reason: "Again", proAction: "keep", idempotencyKey: "refund-key-b" }), "INVALID");
    await as.action(api.admin.payments.refund, { paymentId: payment, amount: 9_900, reason: "Rest", proAction: "keep", idempotencyKey: "refund-key-c" });
    expect(await t.run(async (ctx) => (await ctx.db.get(payment))!)).toMatchObject({ status: "refunded", amountRefunded: 19_900 });
  });

  it("a double click with the same key refunds once", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const payment = await paidPayment(t, acc);
    const { as } = await asAdmin(t, "owner");
    const args = { paymentId: payment, amount: 19_900, reason: "Duplicate", proAction: "keep" as const, idempotencyKey: "same-key-123" };
    const r1 = await as.action(api.admin.payments.refund, args);
    const r2 = await as.action(api.admin.payments.refund, args);
    expect(r1.refundId).toBe(r2.refundId);
    expect(calls).toHaveLength(1);
    expect(await t.run(async (ctx) => ctx.db.query("refunds").collect())).toHaveLength(1);
  });

  it("a Razorpay failure marks the refund failed, raises an alert and leaves the payment alone", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const payment = await paidPayment(t, acc);
    fail = true;
    const { as } = await asAdmin(t, "finance");
    const res = await as.action(api.admin.payments.refund, { paymentId: payment, amount: 19_900, reason: "Test", proAction: "revoke", idempotencyKey: "fail-key-1" });
    expect(res.status).toBe("failed");
    expect(await t.run(async (ctx) => (await ctx.db.get(payment))!)).toMatchObject({ status: "paid" });
    expect((await t.run(async (ctx) => ctx.db.query("alerts").collect())).map((a) => a.kind)).toEqual(["refund_failed"]);
  });
});

describe("webhook log", () => {
  beforeEach(() => {
    stubAdminEnv();
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  const post = async (t: T, payload: object, valid = true) => {
    const body = JSON.stringify(payload);
    return await t.fetch("/razorpay/webhook", {
      method: "POST",
      body,
      headers: { "x-razorpay-signature": valid ? await hmacSha256Hex(WEBHOOK_SECRET, body) : "bad" },
    });
  };

  it("logs every event (card data stripped), processes valid ones, alerts on bad signatures, and replays", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    await t.run(async (ctx) =>
      ctx.db.insert("payments", { accountId: acc, plan: "month", amount: 19_900, currency: "INR", orderId: "order_w", status: "created", paymentId: null, method: null, paidAt: null, days: 30 }),
    );
    const event = {
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_w", order_id: "order_w", amount: 19_900, currency: "INR", status: "captured", method: "card", card: { last4: "1111", network: "Visa" }, email: "a@b.c" } } },
    };
    expect((await post(t, event, false)).status).toBe(400);
    expect((await post(t, event)).status).toBe(200);
    const rows = await t.run(async (ctx) => ctx.db.query("webhookEvents").collect());
    expect(rows.map((r) => [r.signatureValid, r.result])).toEqual([
      [false, "rejected: invalid signature"],
      [true, "activated Pro"],
    ]);
    expect(rows[1]!.payload).not.toContain("1111");
    expect(rows[1]!.payload).not.toContain("a@b.c");
    expect((await t.run(async (ctx) => ctx.db.query("alerts").collect())).map((a) => a.kind)).toEqual(["webhook_invalid_signature"]);
    const { as } = await asAdmin(t, "finance");
    const replay = await as.action(api.admin.payments.replayWebhook, { id: rows[1]!._id });
    expect(replay.result).toBe("already active");
    await expectCode(as.action(api.admin.payments.replayWebhook, { id: rows[0]!._id }), "FORBIDDEN");
    expect((await account(t, acc)).proUntil!).toBeLessThan(Date.now() + 31 * DAY);
  });

  it("refund.processed for a refund made in the Razorpay dashboard is recorded", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const payment = await paidPayment(t, acc, { paymentId: "pay_dash" });
    await post(t, { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_dash", payment_id: "pay_dash", amount: 5_000, currency: "INR", status: "processed" } } } });
    const refunds = await t.run(async (ctx) => ctx.db.query("refunds").collect());
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ razorpayRefundId: "rfnd_dash", amount: 5_000, status: "processed", proAction: "keep" });
    expect(await t.run(async (ctx) => (await ctx.db.get(payment))!)).toMatchObject({ status: "partially_refunded", amountRefunded: 5_000 });
  });
});

describe("broadcasts", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("fans out in batches of 200 and reports progress", async () => {
    vi.useFakeTimers();
    const t = setupTest(modules);
    await t.run(async (ctx) => {
      for (let i = 0; i < 450; i++) await createAccount(ctx);
    });
    const { as } = await asAdmin(t, "admin");
    const id = await as.mutation(api.admin.messages.createBroadcast, { title: "New markets", body: "Silver is coming soon.", route: "/markets", segment: { kind: "all" } });
    let batches = 0;
    await t.finishAllScheduledFunctions(() => {
      batches++;
      vi.runAllTimers();
    });
    expect(batches).toBeGreaterThanOrEqual(3);
    const b = await t.run(async (ctx) => (await ctx.db.get(id))!);
    expect(b).toMatchObject({ status: "done", sentCount: 450, targetCount: 450, scanned: 450 });
    const notes = (await t.run(async (ctx) => ctx.db.query("notifications").collect())).filter((n) => n.kind === "admin_message");
    expect(notes).toHaveLength(450);
    expect(notes[0]).toMatchObject({ title: "New markets", route: "/markets", broadcastId: id });
    const list = await as.query(api.admin.messages.broadcasts, { paginationOpts: { numItems: 10, cursor: null } });
    expect(list.page[0]?.progress).toBe(1);
  });

  it("support can message one user but not broadcast", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "support");
    await as.mutation(api.admin.users.sendMessage, { accountId: acc, title: "Hi", body: "We fixed your issue.", route: "/settings" });
    await expectCode(as.mutation(api.admin.messages.createBroadcast, { title: "Hi", body: "All", route: null, segment: { kind: "all" } }), "FORBIDDEN");
    const n = await t.withIdentity(ALICE).query(api.accounts.notifications, { accountId: acc });
    expect(n.items.find((x) => x.kind === "admin_message")).toMatchObject({ title: "Hi", route: "/settings" });
  });
});

describe("daily stats roll-up", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("counts one IST day of sign-ups, activity, trading, revenue, refunds and risk", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const a = await claim(t, ALICE);
    const b = await claim(t, BOB);
    const alice = t.withIdentity(ALICE);
    await alice.mutation(api.presence.heartbeat, { clientId: "c1", accountId: a, focus: [], appVersion: "1.0.0" });
    const placed = await alice.mutation(api.trading.placeOrder, { accountId: a, symbol: "EURUSD", type: "buy", lots: "0.5", idempotencyKey: key() });
    await alice.mutation(api.trading.closePosition, { accountId: a, positionId: positionIdOf(placed) });
    await alice.mutation(api.trading.placeOrder, { accountId: a, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() });
    const pay = await paidPayment(t, b, { amount: 149_900, days: 365, paymentId: "pay_y" });
    await t.run(async (ctx) => {
      await ctx.db.patch(pay, { fee: 2998, tax: 540 });
      await ctx.db.insert("riskEvents", { accountId: a, kind: "margin_call", marginLevel: "90", symbol: null, at: Date.now() });
      await ctx.db.insert("refunds", {
        paymentId: pay,
        accountId: b,
        razorpayRefundId: "rfnd_x",
        amount: 50_000,
        status: "processed",
        reason: "x",
        proAction: "keep",
        daysRevoked: 0,
        adminId: null,
        createdAt: Date.now(),
        processedAt: Date.now(),
        idempotencyKey: "k",
        error: null,
      });
    });
    const day = istDay(Date.now());
    await t.action(internal.admin.stats.rollupDay, { day });
    const row = await t.run(async (ctx) => ctx.db.query("dailyStats").withIndex("by_day", (q) => q.eq("day", day)).unique());
    expect(row).toMatchObject({
      signups: 2,
      dau: 1,
      mau: 1,
      ordersPlaced: 2,
      tradesClosed: 1,
      volumeLots: 0.5,
      proPurchases: 1,
      revenue: 149_900,
      refunds: 50_000,
      marginCalls: 1,
      stopOuts: 0,
      openPositions: 1,
      fees: 2998,
      tax: 540,
      revenueByPlan: { year: 149_900 },
      revenueByMethod: { upi: 149_900 },
    });
    expect(row!.notionalUsd).toBeGreaterThan(50_000);
    // Re-running replaces the row instead of adding another.
    await t.action(internal.admin.stats.rollupDay, { day });
    expect(await t.run(async (ctx) => ctx.db.query("dailyStats").collect())).toHaveLength(1);
    // The dashboard reads totals from aggregates and the roll-up.
    const { as } = await asAdmin(t, "owner");
    const now = Date.now();
    const k = await as.query(api.admin.dashboard.kpis, { from: now - DAY, to: now + 1, prevFrom: now - 2 * DAY, prevTo: now - DAY });
    expect(k.users).toMatchObject({ total: 2, signups: 2, blocked: 0, dau: 1 });
    expect(k.trading).toMatchObject({ ordersPlaced: 2, tradesClosed: 1 });
  });

  it("counts people, not wallets: extra wallets never inflate the user totals", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    // Signing up already opens two rows: the trading wallet and the fiat cash hub.
    await claim(t, ALICE);
    await alice.mutation(api.accounts.createWallet, { label: "Swing" });
    await alice.mutation(api.accounts.createWallet, { label: "Scalping" });
    const rows = await t.run(async (ctx) => ctx.db.query("accounts").collect());
    expect(rows).toHaveLength(4);

    const { as } = await asAdmin(t, "owner");
    const now = Date.now();
    const k = await as.query(api.admin.dashboard.kpis, { from: now - DAY, to: now + 1, prevFrom: now - 2 * DAY, prevTo: now - DAY });
    expect(k.users).toMatchObject({ total: 1, signups: 1 });

    // Blocking the person must likewise count once, however many wallets carry the flag.
    await as.mutation(api.admin.users.block, { accountId: rows.find((r) => r.kind === "trading" && r.opened !== true)!._id, reason: "test" });
    const after = await as.query(api.admin.dashboard.kpis, { from: now - DAY, to: now + 1, prevFrom: now - 2 * DAY, prevTo: now - DAY });
    expect(after.users).toMatchObject({ total: 1, blocked: 1 });
  });
});
