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
});
