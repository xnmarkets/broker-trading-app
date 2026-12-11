/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALICE, BOB, asAdmin, claim, expectCode, stubAdminEnv } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
const UTR = "412345678901";

type T = ReturnType<typeof setupTest>;
/** A stored PNG standing in for the payment screenshot. */
const stored = (t: T, type: string) =>
  t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71])], { type }));
    // convex-test doesn't record the content type; set it like real uploads do.
    await (ctx.db as unknown as { patch: (id: string, v: object) => Promise<void> }).patch(id, { contentType: type });
    return id;
  });
const shot = (t: T) => stored(t, "image/png");

describe("direct UPI", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => vi.unstubAllEnvs());

  it("creates an order with a upi:// link to the merchant VPA", async () => {
    const t = setupTest(modules);
    const accountId = await claim(t);
    const plans = await t.query(api.billing.plans, {});
    expect(plans.enabled).toBe(true);
    expect(plans.upi?.vpa).toBe("paytm.sly34ap@pty");
    const res = await t.withIdentity(ALICE).action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!res.ok) throw new Error(res.message);
    expect(res.orderId).toMatch(/^XN[A-Z2-9]{8}$/);
    expect(res.link).toContain("upi://pay?pa=paytm.sly34ap%40pty");
    expect(res.link).toContain(`am=${(res.amount / 100).toFixed(2)}`);
    expect(res.link).toContain(`tr=${res.orderId}`);
    const st = await t.withIdentity(ALICE).query(api.billing.status, { accountId });
    expect(st.upiOrders[0]).toMatchObject({ orderId: res.orderId, state: "awaiting_utr" });
  });

  it("UTR → admin approve activates Pro once; a UTR can't be reused", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const order = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!order.ok) throw new Error(order.message);

    expect((await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: "123", proof: await shot(t) })).ok).toBe(false);
    expect(await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: `4123 4567 8901`, proof: await shot(t) })).toEqual({ ok: true });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders[0]!.state).toBe("review");

    // Bob can't claim the same UTR on his own order.
    const bobAcc = await claim(t, BOB);
    const bobOrder = await t.withIdentity(BOB).action(api.billing.createUpiOrder, { accountId: bobAcc, plan: "month" });
    if (!bobOrder.ok) throw new Error(bobOrder.message);
    expect((await t.withIdentity(BOB).mutation(api.billing.submitUtr, { accountId: bobAcc, orderId: bobOrder.orderId, utr: UTR, proof: await shot(t) })).ok).toBe(false);
    // Nor submit to Alice's order.
    expect((await t.withIdentity(BOB).mutation(api.billing.submitUtr, { accountId: bobAcc, orderId: order.orderId, utr: "999999999999", proof: await shot(t) })).ok).toBe(false);

    const { as: viewer } = await asAdmin(t, "viewer");
    const queue = await viewer.query(api.admin.payments.upiQueue, { view: "review" });
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ utr: UTR, provider: "upi", orderId: order.orderId });
    await expectCode(viewer.mutation(api.admin.payments.upiApprove, { paymentId: queue[0]!.id }), "FORBIDDEN");

    const { as: finance } = await asAdmin(t, "finance");
    await finance.mutation(api.admin.payments.upiApprove, { paymentId: queue[0]!.id });
    const st = await alice.query(api.billing.status, { accountId });
    expect(st.proUntil).toBeGreaterThan(Date.now());
    expect(st.receipts[0]).toMatchObject({ paymentId: UTR, method: "upi", status: "paid" });
    expect(st.upiOrders).toHaveLength(0);
    await expectCode(finance.mutation(api.admin.payments.upiApprove, { paymentId: queue[0]!.id }), "INVALID");
  });

  it("reject shows the reason and lets the user correct the UTR", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const order = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!order.ok) throw new Error(order.message);
    await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: UTR, proof: await shot(t) });
    const { as } = await asAdmin(t, "admin");
    const [row] = await as.query(api.admin.payments.upiQueue, { view: "review" });
    await as.mutation(api.admin.payments.upiReject, { paymentId: row!.id, reason: "UTR not found in statement" });
    const st = await alice.query(api.billing.status, { accountId });
    expect(st.proUntil).toBeNull();
    expect(st.upiOrders[0]).toMatchObject({ state: "rejected", reason: "UTR not found in statement" });
    expect(await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: "512345678901", proof: await shot(t) })).toEqual({ ok: true });
    expect((await as.query(api.admin.payments.upiQueue, { view: "review" }))[0]!.utr).toBe("512345678901");
  });

  it("deposit over UPI: pay ₹X, credited at the rate only after admin approval", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const before = await t.run(async (ctx) => (await ctx.db.get(accountId as never) as { balance: string }).balance);
    // The minimum is $25: ₹2,125 at ₹85 = $1.
    const info = await alice.query(api.billing.depositInfo, {});
    expect(info).toMatchObject({ minUsd: 25, minInr: 2125, minWithdrawUsd: 50 });
    expect(await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "2124" })).toMatchObject({ ok: false, message: "The minimum deposit is $25 (₹2,125)." });
    const order = await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "5000" });
    if (!order.ok) throw new Error(order.message);
    // ₹5,000 at the default ₹85 = $1 → $58.82 (rounded down); the UPI amount is exactly ₹5,000.
    expect(order).toMatchObject({ amount: 500_000, credit: "58.82" });
    expect(order.link).toContain("am=5000.00");
    expect(order.link).toContain("tn=XN%20Deposit%20");
    await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: UTR, proof: await shot(t) });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders[0]).toMatchObject({ plan: "funds", state: "review", credit: "58.82" });
    const { as } = await asAdmin(t, "finance");
    const [row] = await as.query(api.admin.payments.upiQueue, { view: "review" });
    await as.mutation(api.admin.payments.upiApprove, { paymentId: row!.id });
    const after = await t.run(async (ctx) => (await ctx.db.get(accountId as never) as { balance: string }).balance);
    expect(Number(after) - Number(before)).toBeCloseTo(58.82, 2);
  });

  it("crypto deposit: admin sets a USDT address; tx hash + screenshot → review → 1 USDT = $1", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const HASH = "a".repeat(64);
    expect((await alice.query(api.billing.depositInfo, {})).crypto).toBeNull();
    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "100", txHash: HASH, proof: await shot(t) })).toMatchObject({ ok: false });

    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.payments.setCryptoDeposit, { crypto: { network: "TRC20", address: "0x123" } }), "INVALID");
    const crypto = { network: "TRC20", address: "TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy" };
    await as.mutation(api.admin.payments.setCryptoDeposit, { crypto });
    expect((await alice.query(api.billing.depositInfo, {})).crypto).toEqual(crypto);
    // Saving App settings must keep it.
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
    expect((await alice.query(api.billing.depositInfo, {})).crypto).toEqual(crypto);

    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "10", txHash: HASH, proof: await shot(t) })).toMatchObject({ ok: false, message: "The minimum deposit is 25 USDT." });
    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "100", txHash: "abc", proof: await shot(t) })).toMatchObject({ ok: false });
    const res = await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "100.50", txHash: `0x${HASH.toUpperCase()}`, proof: await shot(t) });
    expect(res.ok).toBe(true);
    // The same transaction can't be submitted twice.
    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "100.50", txHash: HASH, proof: await shot(t) })).toMatchObject({ ok: false });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders[0]).toMatchObject({ plan: "funds", state: "review", credit: "100.50", method: "crypto", utr: HASH });

    const before = await t.run(async (ctx) => (await ctx.db.get(accountId as never) as { balance: string }).balance);
    const { as: finance } = await asAdmin(t, "finance");
    const [row] = await finance.query(api.admin.payments.upiQueue, { view: "review" });
    expect(row).toMatchObject({ method: "crypto", credit: "100.50" });
    await finance.mutation(api.admin.payments.upiApprove, { paymentId: row!.id });
    const after = await t.run(async (ctx) => (await ctx.db.get(accountId as never) as { balance: string }).balance);
    expect(Number(after) - Number(before)).toBeCloseTo(100.5, 2);
    const paid = await t.run(async (ctx) => ctx.db.get(row!.id));
    expect(paid).toMatchObject({ status: "paid", method: "crypto" });
    const entry = await t.run(async (ctx) => ctx.db.query("ledger").order("desc").first());
    expect(entry?.note).toBe("Deposit via crypto (USDT)");
  });

  it("an admin sets the deposit rate; new deposits use it", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    expect((await alice.query(api.billing.depositInfo, {})).inrPerUsd).toBe("85");
    const { as: finance } = await asAdmin(t, "finance");
    await expectCode(finance.mutation(api.admin.payments.setDepositRate, { inrPerUsd: "90" }), "FORBIDDEN");
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.payments.setDepositRate, { inrPerUsd: "0" }), "INVALID");
    await as.mutation(api.admin.payments.setDepositRate, { inrPerUsd: "100" });
    expect((await alice.query(api.billing.depositInfo, {})).inrPerUsd).toBe("100");
    const order = await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "5000" });
    expect(order).toMatchObject({ ok: true, amount: 500_000, credit: "50.00" });
    expect(await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "5" })).toMatchObject({ ok: false });
  });

  it("tapping Pay again reuses the waiting order; a different amount replaces it", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const a = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    const b = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!a.ok || !b.ok) throw new Error("order failed");
    expect(b.orderId).toBe(a.orderId);
    const c = await alice.action(api.billing.createUpiOrder, { accountId, plan: "year" });
    if (!c.ok) throw new Error(c.message);
    expect(c.orderId).not.toBe(a.orderId);
    // A deposit is a separate card and doesn't close the Pro one.
    await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "5000" });
    const open = (await alice.query(api.billing.status, { accountId })).upiOrders;
    expect(open.map((o) => [o.plan, o.state])).toEqual([
      ["funds", "awaiting_utr"],
      ["year", "awaiting_utr"],
    ]);
  });

  it("needs an image screenshot with the UTR", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const order = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!order.ok) throw new Error(order.message);
    const pdf = await stored(t, "application/pdf");
    expect(await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: UTR, proof: pdf })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: UTR, proof: await shot(t) })).toEqual({ ok: true });
    const { as } = await asAdmin(t, "finance");
    const [row] = await as.query(api.admin.payments.upiQueue, { view: "review" });
    expect(row!.proofUrl).toEqual(expect.any(String));
  });

  it("an admin changes the UPI ID; new links use it and App settings saves keep it", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.payments.setUpi, { vpa: "8349418367@ybl", payee: "XN Markets" }), "FORBIDDEN");
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.payments.setUpi, { vpa: "not-a-upi-id", payee: "XN Markets" }), "INVALID");
    await as.mutation(api.admin.payments.setUpi, { vpa: "8349418367@ybl", payee: "XN Markets", reason: "PhonePe accepts it" });
    expect(await as.query(api.admin.payments.upiSettings, {})).toEqual({ vpa: "8349418367@ybl", payee: "XN Markets", source: "admin", qrUrl: null, bank: null, inrPerUsd: "85", withdrawInrPerUsd: "85", withdrawRateSet: false, crypto: null, cryptoQrUrl: null });
    expect((await alice.query(api.billing.plans, {})).upi?.vpa).toBe("8349418367@ybl");
    const order = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!order.ok) throw new Error(order.message);
    expect(order.link).toContain("pa=8349418367%40ybl");
    // Saving App settings replaces the config document; the UPI ID must survive it.
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
    expect((await as.query(api.admin.payments.upiSettings, {})).vpa).toBe("8349418367@ybl");
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").filter((q) => q.eq(q.field("action"), "config.upi")).collect());
    expect(audit).toHaveLength(1);
  });

  it("an admin uploads, replaces and removes the payment QR; the app gets its URL", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const { as } = await asAdmin(t, "admin");
    const { as: viewer } = await asAdmin(t, "viewer");
    const qr = await stored(t, "image/png");
    await expectCode(viewer.mutation(api.admin.payments.setUpiQr, { storageId: qr }), "FORBIDDEN");
    await expectCode(as.mutation(api.admin.payments.setUpiQr, { storageId: await stored(t, "application/pdf") }), "INVALID");
    await as.mutation(api.admin.payments.setUpiQr, { storageId: qr });
    expect((await alice.query(api.billing.plans, {})).upi?.qrUrl).toEqual(expect.any(String));
    expect((await alice.query(api.billing.depositInfo, {})).qrUrl).toEqual(expect.any(String));
    await as.mutation(api.admin.payments.setUpiQr, { storageId: await stored(t, "image/jpeg") });
    expect(await t.run(async (ctx) => ctx.storage.getUrl(qr))).toBeNull(); // the old image is deleted
    await as.mutation(api.admin.payments.setUpiQr, { storageId: null });
    expect((await as.query(api.admin.payments.upiSettings, {})).qrUrl).toBeNull();
  });

  it("an admin uploads a crypto deposit QR; it survives App settings and goes when the address is removed", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const { as } = await asAdmin(t, "admin");
    const { as: viewer } = await asAdmin(t, "viewer");
    const qr = await stored(t, "image/png");
    // A QR needs an address to go with it.
    await expectCode(as.mutation(api.admin.payments.setCryptoQr, { storageId: qr }), "INVALID");
    await as.mutation(api.admin.payments.setCryptoDeposit, { crypto: { network: "TRC20", address: "TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy" } });
    await expectCode(viewer.mutation(api.admin.payments.setCryptoQr, { storageId: qr }), "FORBIDDEN");
    await expectCode(as.mutation(api.admin.payments.setCryptoQr, { storageId: await stored(t, "application/pdf") }), "INVALID");
    expect((await alice.query(api.billing.depositInfo, {})).cryptoQrUrl).toBeNull();
    await as.mutation(api.admin.payments.setCryptoQr, { storageId: qr });
    expect((await alice.query(api.billing.depositInfo, {})).cryptoQrUrl).toEqual(expect.any(String));
    expect((await as.query(api.admin.payments.upiSettings, {})).cryptoQrUrl).toEqual(expect.any(String));
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
    expect((await alice.query(api.billing.depositInfo, {})).cryptoQrUrl).toEqual(expect.any(String));
    // Replacing deletes the old image; removing the address removes the QR too.
    const next = await stored(t, "image/jpeg");
    await as.mutation(api.admin.payments.setCryptoQr, { storageId: next });
    expect(await t.run(async (ctx) => ctx.storage.getUrl(qr))).toBeNull();
    await as.mutation(api.admin.payments.setCryptoDeposit, { crypto: null });
    expect((await alice.query(api.billing.depositInfo, {})).cryptoQrUrl).toBeNull();
    expect(await t.run(async (ctx) => ctx.storage.getUrl(next))).toBeNull();
  });

  it("the user can close an unpaid or rejected card, but not one under review", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    const a = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!a.ok) throw new Error(a.message);
    expect(await alice.mutation(api.billing.dismissUpiOrder, { accountId, orderId: a.orderId })).toEqual({ ok: true });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders).toHaveLength(0);
    const b = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!b.ok) throw new Error(b.message);
    expect(b.orderId).not.toBe(a.orderId);
    await alice.mutation(api.billing.submitUtr, { accountId, orderId: b.orderId, utr: UTR, proof: await shot(t) });
    expect((await alice.mutation(api.billing.dismissUpiOrder, { accountId, orderId: b.orderId })).ok).toBe(false);
    const { as } = await asAdmin(t, "admin");
    const [row] = await as.query(api.admin.payments.upiQueue, { view: "review" });
    await as.mutation(api.admin.payments.upiReject, { paymentId: row!.id, reason: "UTR not found" });
    expect(await alice.mutation(api.billing.dismissUpiOrder, { accountId, orderId: b.orderId })).toEqual({ ok: true });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders).toHaveLength(0);
    expect((await t.withIdentity(BOB).mutation(api.billing.dismissUpiOrder, { accountId, orderId: b.orderId })).ok).toBe(false);
  });

  it("an admin sets bank account details; the app gets them; a NEFT reference is accepted", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const accountId = await claim(t);
    expect((await alice.query(api.billing.depositInfo, {})).bank).toBeNull();
    const bank = { holder: " XN Markets  Pvt Ltd ", accountNumber: "5010 0123 456789", ifsc: "hdfc0001234", bankName: "HDFC Bank", branch: "Andheri East, Mumbai" };
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.payments.setBankAccount, { bank }), "FORBIDDEN");
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.payments.setBankAccount, { bank: { ...bank, ifsc: "HDFC1234" } }), "INVALID");
    await expectCode(as.mutation(api.admin.payments.setBankAccount, { bank: { ...bank, accountNumber: "12AB" } }), "INVALID");
    await as.mutation(api.admin.payments.setBankAccount, { bank });
    const clean = { holder: "XN Markets Pvt Ltd", accountNumber: "50100123456789", ifsc: "HDFC0001234", bankName: "HDFC Bank", branch: "Andheri East, Mumbai" };
    expect((await as.query(api.admin.payments.upiSettings, {})).bank).toEqual(clean);
    expect((await alice.query(api.billing.depositInfo, {})).bank).toEqual(clean);
    expect((await alice.query(api.billing.plans, {})).upi?.bank).toEqual(clean);
    // Saving App settings replaces the config document; the bank account must survive it.
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
    expect((await alice.query(api.billing.depositInfo, {})).bank).toEqual(clean);

    // A bank transfer's NEFT reference (letters and digits) is accepted like a UTR.
    const order = await alice.action(api.billing.createUpiOrder, { accountId, plan: "month" });
    if (!order.ok) throw new Error(order.message);
    expect(await alice.mutation(api.billing.submitUtr, { accountId, orderId: order.orderId, utr: "hdfcn52025120912345", proof: await shot(t) })).toEqual({ ok: true });
    expect((await alice.query(api.billing.status, { accountId })).upiOrders[0]).toMatchObject({ state: "review", utr: "HDFCN52025120912345" });

    await as.mutation(api.admin.payments.setBankAccount, { bank: null });
    expect((await alice.query(api.billing.depositInfo, {})).bank).toBeNull();
  });

  it("UPI_VPA=off hides UPI", async () => {
    vi.stubEnv("UPI_VPA", "off");
    const t = setupTest(modules);
    expect((await t.query(api.billing.plans, {})).upi).toBeNull();
  });
});
