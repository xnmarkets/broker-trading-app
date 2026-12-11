/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALICE, BOB, asAdmin, claim, expectCode, stubAdminEnv } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof setupTest>;

const shot = (t: T) =>
  t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));
    await (ctx.db as unknown as { patch: (id: string, v: object) => Promise<void> }).patch(id, { contentType: "image/png" });
    return id;
  });

describe("per-client deposit & withdrawal limits", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => vi.unstubAllEnvs());

  it("defaults apply until an admin sets the client's own limits", async () => {
    const t = setupTest(modules);
    const accountId = await claim(t);
    const alice = t.withIdentity(ALICE);
    const info = await alice.query(api.billing.depositInfo, { accountId });
    expect(info).toMatchObject({ minUsd: 25, minInr: 2125, maxInr: 100_000, minWithdrawUsd: 50, maxWithdrawUsd: null, cryptoMinUsd: 25, cryptoMaxUsd: 100_000 });
    expect(info.tradingMinUsd).toEqual({ standard: 0, zero: 1000, raw: 1500 });
    const { as } = await asAdmin(t, "admin");
    const lim = await as.query(api.admin.limits.get, { accountId: accountId as never });
    expect(lim?.overrides).toEqual({});
  });

  it("an admin's limits change what the client may deposit, and only for that client", async () => {
    const t = setupTest(modules);
    const accountId = await claim(t);
    const bobAcc = await claim(t, BOB);
    const alice = t.withIdentity(ALICE);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.payments.setCryptoDeposit, { crypto: { network: "TRC20", address: "TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy" } });
    await as.mutation(api.admin.limits.set, {
      accountId: accountId as never,
      limits: { upiMinUsd: 100, upiMaxInr: 20_000, cryptoMinUsd: 50, cryptoMaxUsd: 500, withdrawMaxUsd: 1000, zeroMinUsd: 200 },
      reason: "VIP client",
    });

    const info = await alice.query(api.billing.depositInfo, { accountId });
    expect(info).toMatchObject({ minUsd: 100, minInr: 8500, maxInr: 20_000, cryptoMinUsd: 50, cryptoMaxUsd: 500, maxWithdrawUsd: 1000, minWithdrawUsd: 50 });
    expect(info.tradingMinUsd).toEqual({ standard: 0, zero: 200, raw: 1500 });

    // UPI: below the new minimum, above the new maximum, then inside.
    expect(await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "5000" })).toMatchObject({ ok: false, message: "The minimum deposit is $100 (₹8,500)." });
    expect(await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "20001" })).toMatchObject({ ok: false, message: "The maximum deposit is ₹20,000." });
    expect((await alice.action(api.billing.createUpiDepositOrder, { accountId, amount: "10000" })).ok).toBe(true);

    // Crypto.
    const HASH = "b".repeat(64);
    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "40", txHash: HASH, proof: await shot(t) })).toMatchObject({ ok: false, message: "The minimum deposit is 50 USDT." });
    expect(await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "600", txHash: HASH, proof: await shot(t) })).toMatchObject({ ok: false, message: "The maximum deposit is 500 USDT." });
    expect((await alice.mutation(api.billing.submitCryptoDeposit, { accountId, amount: "100", txHash: HASH, proof: await shot(t) })).ok).toBe(true);

    // Bob still has the defaults.
    const bob = await t.withIdentity(BOB).query(api.billing.depositInfo, { accountId: bobAcc });
    expect(bob).toMatchObject({ minUsd: 25, maxInr: 100_000, cryptoMaxUsd: 100_000, maxWithdrawUsd: null });
    // And can't read Alice's limits through her account id.
    expect(await t.withIdentity(BOB).query(api.billing.depositInfo, { accountId })).toMatchObject({ minUsd: 25, maxInr: 100_000 });

    // Saving an empty set goes back to the defaults; both changes are audited.
    await as.mutation(api.admin.limits.set, { accountId: accountId as never, limits: {}, reason: "Back to normal" });
    expect(await alice.query(api.billing.depositInfo, { accountId })).toMatchObject({ minUsd: 25, maxInr: 100_000, cryptoMaxUsd: 100_000, maxWithdrawUsd: null });
    const audit = await t.run(async (ctx) => (await ctx.db.query("adminAudit").collect()).filter((a) => a.action === "account.set_deposit_limits"));
    expect(audit).toHaveLength(2);
  });

  it("rejects bad values and needs the users.limits permission", async () => {
    const t = setupTest(modules);
    const accountId = (await claim(t)) as never;
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { cryptoMinUsd: 600, cryptoMaxUsd: 500 }, reason: "Test" }), "INVALID");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { withdrawMinUsd: 100, withdrawMaxUsd: 50 }, reason: "Test" }), "INVALID");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { upiMinUsd: 2000 }, reason: "Test" }), "INVALID"); // $2,000 = ₹1,70,000, above the ₹1,00,000 maximum
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { upiMaxInr: 0 }, reason: "Test" }), "INVALID");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { upiMaxInr: 100.5 }, reason: "Test" }), "INVALID");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: { zeroMinUsd: -1 }, reason: "Test" }), "INVALID");
    await expectCode(as.mutation(api.admin.limits.set, { accountId, limits: {}, reason: "" }), "INVALID");
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.limits.set, { accountId, limits: { zeroMinUsd: 10 }, reason: "Test" }), "FORBIDDEN");
  });

  it("app-wide limits apply to every user; a client's own limits still win", async () => {
    const t = setupTest(modules);
    const accountId = await claim(t);
    const bobAcc = await claim(t, BOB);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.limits.setPlatform, { limits: { upiMinUsd: 50, withdrawMaxUsd: 5000, zeroMinUsd: 500 }, reason: "New policy" });

    for (const [who, acc] of [[ALICE, accountId], [BOB, bobAcc]] as const) {
      const info = await t.withIdentity(who).query(api.billing.depositInfo, { accountId: acc });
      expect(info).toMatchObject({ minUsd: 50, minInr: 4250, maxWithdrawUsd: 5000 });
      expect(info.tradingMinUsd).toEqual({ standard: 0, zero: 500, raw: 1500 });
    }
    // Without an account (older app builds) the app-wide values still show.
    expect(await t.withIdentity(ALICE).query(api.billing.depositInfo, {})).toMatchObject({ minUsd: 50, maxWithdrawUsd: 5000 });
    expect(await t.withIdentity(BOB).action(api.billing.createUpiDepositOrder, { accountId: bobAcc, amount: "4000" })).toMatchObject({ ok: false, message: "The minimum deposit is $50 (₹4,250)." });

    // Alice gets her own UPI minimum; the rest stays app-wide.
    await as.mutation(api.admin.limits.set, { accountId: accountId as never, limits: { upiMinUsd: 30 }, reason: "Regular client" });
    expect(await t.withIdentity(ALICE).query(api.billing.depositInfo, { accountId })).toMatchObject({ minUsd: 30, maxWithdrawUsd: 5000 });
    const lim = await as.query(api.admin.limits.get, { accountId: accountId as never });
    expect(lim?.defaults.upiMinUsd).toBe(50);

    // A client limit is checked against the app-wide ones: a min above the app-wide max is refused.
    await expectCode(as.mutation(api.admin.limits.set, { accountId: accountId as never, limits: { withdrawMinUsd: 6000 }, reason: "Test" }), "INVALID");

    // Saving App settings keeps the limits; clearing them goes back to the built-in defaults.
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: !cfg.couponsEnabled } });
    expect((await as.query(api.admin.limits.platform, {})).overrides).toEqual({ upiMinUsd: 50, withdrawMaxUsd: 5000, zeroMinUsd: 500 });
    await as.mutation(api.admin.limits.setPlatform, { limits: {}, reason: "Back to defaults" });
    expect(await t.withIdentity(BOB).query(api.billing.depositInfo, { accountId: bobAcc })).toMatchObject({ minUsd: 25, maxWithdrawUsd: null });

    // Only settings.manage may change them.
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.limits.setPlatform, { limits: { upiMinUsd: 10 }, reason: "Test" }), "FORBIDDEN");
  });
});
