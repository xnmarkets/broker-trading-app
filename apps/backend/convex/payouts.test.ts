/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALICE, BOB, asAdmin, claim, pinMarketOpen, seedBoard, stubAdminEnv } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

const BANK = { holder: "  Alice   Example ", accountNumber: "1234 5678 9012", confirmAccountNumber: "123456789012", ifsc: "sbin0001234" };

beforeEach(() => {
  stubAdminEnv();
  pinMarketOpen();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("payout bank accounts", () => {
  it("checks the details, the confirmed account number, and duplicates", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.payouts.add, { ...BANK, confirmAccountNumber: "123456789013" })).toEqual({ ok: false, message: "The account numbers don’t match." });
    expect(await alice.mutation(api.payouts.add, { ...BANK, accountNumber: "12AB", confirmAccountNumber: "12AB" })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.payouts.add, { ...BANK, ifsc: "SBIN1234" })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.payouts.add, { ...BANK, holder: "A" })).toMatchObject({ ok: false });
    expect((await alice.mutation(api.payouts.add, BANK)).ok).toBe(true);
    expect(await alice.mutation(api.payouts.add, BANK)).toEqual({ ok: false, message: "This bank account is already saved." });

    const list = await alice.query(api.payouts.list, {});
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ holder: "Alice Example", accountNumber: "123456789012", ifsc: "SBIN0001234" });
    // Nobody else sees them, and nobody else can remove them.
    expect(await t.withIdentity(BOB).query(api.payouts.list, {})).toEqual([]);
    await t.withIdentity(BOB).mutation(api.payouts.remove, { id: list[0]!.id });
    expect(await alice.query(api.payouts.list, {})).toHaveLength(1);
    await alice.mutation(api.payouts.remove, { id: list[0]!.id });
    expect(await alice.query(api.payouts.list, {})).toEqual([]);
  });

  it("a withdrawal needs one of the user's own bank accounts, and names it", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50" })).toMatchObject({ ok: false, message: "Add a bank account to withdraw to." });

    const bob = await t.withIdentity(BOB).mutation(api.payouts.add, { ...BANK, holder: "Bob" });
    if (!bob.ok) throw new Error(bob.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId: bob.id })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });

    const mine = await alice.mutation(api.payouts.add, BANK);
    if (!mine.ok) throw new Error(mine.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId: mine.id })).toEqual({ ok: true });
    const row = await t.run(async (ctx) => ctx.db.query("ledger").order("desc").first());
    expect(row).toMatchObject({ type: "WITHDRAWAL", amount: "-50.00", refId: mine.id });
    expect(row?.note).toContain("Withdrawal to SBIN A/c ••9012");
  });

  it("a withdrawal needs an emailed code entered in the last 10 minutes (Clerk fva claim)", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const bank = await t.withIdentity(ALICE).mutation(api.payouts.add, BANK);
    if (!bank.ok) throw new Error(bank.message);
    const args = { accountId: acc, amount: "50", payoutAccountId: bank.id };
    const { fva: _fresh, ...noClaim } = ALICE;
    for (const who of [noClaim, { ...ALICE, fva: [11, -1] }, { ...ALICE, fva: [-1, -1] }]) {
      expect(await t.withIdentity(who).mutation(api.accounts.withdraw, args)).toMatchObject({ ok: false, code: "REVERIFY_REQUIRED" });
    }
    expect(await t.withIdentity({ ...ALICE, fva: [10, -1] }).mutation(api.accounts.withdraw, args)).toEqual({ ok: true });

    // Convex doesn't pass `fva` through: stepUp.confirm records the time instead.
    const record = (verifiedAt: number) =>
      t.run(async (ctx) => {
        const old = await ctx.db.query("stepUps").collect();
        for (const r of old) await ctx.db.delete(r._id);
        await ctx.db.insert("stepUps", { owner: ALICE.tokenIdentifier, verifiedAt });
      });
    await record(Date.now() - 11 * 60_000);
    expect(await t.withIdentity(noClaim).mutation(api.accounts.withdraw, args)).toMatchObject({ code: "REVERIFY_REQUIRED" });
    await record(Date.now() - 60_000);
    expect(await t.withIdentity(noClaim).mutation(api.accounts.withdraw, args)).toEqual({ ok: true });
  });

  it("a withdrawal can come straight from a trading wallet, up to its free margin", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const fiat = await claim(t);
    const alice = t.withIdentity(ALICE);
    const opened = await alice.mutation(api.accounts.createWallet, { type: "standard" });
    if (!opened.ok) throw new Error(opened.message);
    const moved = await alice.mutation(api.accounts.transfer, { fromAccountId: fiat, toAccountId: opened.id, amount: "200" });
    expect(moved).toMatchObject({ ok: true });
    const bank = await alice.mutation(api.payouts.add, BANK);
    if (!bank.ok) throw new Error(bank.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: opened.id, amount: "500", payoutAccountId: bank.id })).toMatchObject({ ok: false, code: "NOT_ENOUGH_MONEY" });
    expect(await alice.mutation(api.accounts.withdraw, { accountId: opened.id, amount: "60", payoutAccountId: bank.id })).toEqual({ ok: true });
    const w = await t.run(async (ctx) => ctx.db.get(opened.id as never));
    expect((w as { balance: string }).balance).toBe("140.00");
  });

  it("admins see the full bank details, including where each withdrawal went after the account is removed", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const saved = await alice.mutation(api.payouts.add, BANK);
    if (!saved.ok) throw new Error(saved.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "100", payoutAccountId: saved.id })).toEqual({ ok: true });
    await alice.mutation(api.payouts.remove, { id: saved.id });
    await alice.mutation(api.payouts.add, { ...BANK, accountNumber: "999988887777", confirmAccountNumber: "999988887777" });

    const { as } = await asAdmin(t, "finance");
    const r = await as.query(api.admin.users.payoutsOf, { accountId: acc });
    expect(r.accounts).toMatchObject([{ holder: "Alice Example", accountNumber: "999988887777", ifsc: "SBIN0001234" }]);
    expect(r.withdrawals).toHaveLength(1);
    expect(r.withdrawals[0]).toMatchObject({ amount: "100.00", payout: { holder: "Alice Example", accountNumber: "123456789012", ifsc: "SBIN0001234" } });
    expect(r.withdrawals[0]!.inr).toMatch(/^\d+\.\d{2}$/);
    // Not for app users.
    await expect(alice.query(api.admin.users.payoutsOf, { accountId: acc })).rejects.toThrow();
  });

  it("a withdrawal stays pending until an admin approves it; a rejected one returns the money", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const bank = await alice.mutation(api.payouts.add, BANK);
    if (!bank.ok) throw new Error(bank.message);
    const balance = async () => ((await t.run(async (ctx) => ctx.db.get(acc)))!).balance;

    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "100", payoutAccountId: bank.id })).toEqual({ ok: true });
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId: bank.id })).toEqual({ ok: true });
    // Held straight away so it can't be traded or withdrawn again.
    expect(await balance()).toBe("9850.00");
    let h = await alice.query(api.accounts.funding, {});
    expect(h.items.filter((i) => i.kind === "withdrawal").map((i) => i.status)).toEqual(["pending", "pending"]);
    expect(h.totals.withdrawals).toBe("0.00");

    const { as } = await asAdmin(t, "finance");
    const q = await as.query(api.admin.withdrawals.queue, { view: "review" });
    expect(q.map((r) => r.amount)).toEqual(["100.00", "50.00"]);
    // App users can't see or act on the queue.
    await expect(alice.query(api.admin.withdrawals.queue, { view: "review" })).rejects.toThrow();
    await expect(alice.mutation(api.admin.withdrawals.approve, { id: q[0]!.id })).rejects.toThrow();

    await as.mutation(api.admin.withdrawals.approve, { id: q[0]!.id });
    await as.mutation(api.admin.withdrawals.reject, { id: q[1]!.id, reason: "Bank details don't match the KYC name" });
    await expect(as.mutation(api.admin.withdrawals.approve, { id: q[1]!.id })).rejects.toThrow(/Already rejected/);
    await expect(as.mutation(api.admin.withdrawals.reject, { id: q[0]!.id, reason: "late" })).rejects.toThrow(/Already paid/);

    expect(await balance()).toBe("9900.00");
    expect(await as.query(api.admin.withdrawals.queue, { view: "review" })).toEqual([]);
    expect((await as.query(api.admin.withdrawals.queue, { view: "recent" })).map((r) => r.status).sort()).toEqual(["paid", "rejected"]);
    h = await alice.query(api.accounts.funding, {});
    const ws = h.items.filter((i) => i.kind === "withdrawal");
    expect(ws.map((i) => [i.amount, i.status])).toEqual([
      ["50.00", "failed"],
      ["100.00", "successful"],
    ]);
    expect(ws[0]!.note).toContain("Bank details don't match the KYC name");
    expect(h.totals.withdrawals).toBe("100.00");
  });
});

describe("crypto withdrawals", () => {
  const USDT = { network: "TRC20", address: "TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy", confirmAddress: "TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy" };
  let order = 0;
  /** A credited deposit on `accountId`: by crypto (credit in USDT) or by UPI. */
  const deposit = (t: ReturnType<typeof setupTest>, accountId: string, method: "crypto" | "upi", credit: string) =>
    t.run(async (ctx) => {
      await ctx.db.insert("payments", {
        accountId: accountId as never,
        plan: "funds",
        amount: Math.round(Number(credit) * 8500),
        currency: "INR",
        orderId: `order_${++order}`,
        status: "paid",
        paymentId: null,
        method,
        paidAt: Date.now(),
        credit,
        provider: "upi",
      });
    });

  it("checks the address, the confirmation and duplicates", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.payouts.addCrypto, { ...USDT, confirmAddress: "TX" })).toEqual({ ok: false, message: "The addresses don’t match." });
    expect(await alice.mutation(api.payouts.addCrypto, { ...USDT, address: "0x12", confirmAddress: "0x12" })).toMatchObject({ ok: false });
    expect((await alice.mutation(api.payouts.addCrypto, USDT)).ok).toBe(true);
    expect(await alice.mutation(api.payouts.addCrypto, USDT)).toEqual({ ok: false, message: "This address is already saved." });
    expect(await t.withIdentity(BOB).query(api.payouts.listCrypto, {})).toEqual([]);
    expect(await alice.query(api.payouts.listCrypto, {})).toHaveLength(1);
  });

  it("UPI-only depositors withdraw to a bank account only", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    await deposit(t, acc, "upi", "100.00");
    expect(await alice.query(api.payouts.routes, {})).toEqual({ bank: true, crypto: false, cryptoMax: null });
    const w = await alice.mutation(api.payouts.addCrypto, USDT);
    if (!w.ok) throw new Error(w.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", cryptoPayoutId: w.id })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  });

  it("crypto-only depositors withdraw to a USDT address only, any amount", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    await deposit(t, acc, "crypto", "60.00");
    expect(await alice.query(api.payouts.routes, {})).toEqual({ bank: false, crypto: true, cryptoMax: null });
    const bank = await alice.mutation(api.payouts.add, BANK);
    if (!bank.ok) throw new Error(bank.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId: bank.id })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    const w = await alice.mutation(api.payouts.addCrypto, USDT);
    if (!w.ok) throw new Error(w.message);
    // More than was deposited is fine: it's all crypto money (profits included).
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "80", cryptoPayoutId: w.id })).toEqual({ ok: true });
    const row = await t.run(async (ctx) => ctx.db.query("ledger").order("desc").first());
    expect(row).toMatchObject({ type: "WITHDRAWAL", amount: "-80.00", withdrawal: "pending", cryptoPayout: { network: "TRC20", address: USDT.address } });
    expect(row?.inr).toBeUndefined();
    // The admin queue shows the address.
    const { as } = await asAdmin(t, "finance");
    const [q] = await as.query(api.admin.withdrawals.queue, { view: "review" });
    expect(q).toMatchObject({ amount: "80.00", payout: null, cryptoPayout: { network: "TRC20", address: USDT.address } });
  });

  it("mixed depositors: USDT up to what they deposited in USDT, the rest to the bank", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    await deposit(t, acc, "upi", "100.00");
    await deposit(t, acc, "crypto", "70.00");
    expect(await alice.query(api.payouts.routes, {})).toEqual({ bank: true, crypto: true, cryptoMax: "70.00" });
    const w = await alice.mutation(api.payouts.addCrypto, USDT);
    if (!w.ok) throw new Error(w.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "71", cryptoPayoutId: w.id })).toMatchObject({ ok: false, message: expect.stringContaining("up to $70.00") });
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", cryptoPayoutId: w.id })).toEqual({ ok: true });
    expect((await alice.query(api.payouts.routes, {})).cryptoMax).toBe("20.00");
    // A rejected crypto withdrawal gives the allowance back.
    const { as } = await asAdmin(t, "finance");
    const [q] = await as.query(api.admin.withdrawals.queue, { view: "review" });
    await as.mutation(api.admin.withdrawals.reject, { id: q!.id, reason: "Wrong network" });
    expect((await alice.query(api.payouts.routes, {})).cryptoMax).toBe("70.00");
    // The bank stays open for any amount.
    const bank = await alice.mutation(api.payouts.add, BANK);
    if (!bank.ok) throw new Error(bank.message);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "120", payoutAccountId: bank.id })).toEqual({ ok: true });
  });
});
