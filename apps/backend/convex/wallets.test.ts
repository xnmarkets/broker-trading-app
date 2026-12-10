/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TRADING_WALLETS } from "@protrade/shared";
import { api, internal } from "./_generated/api";
import { ALICE, BOB, key, seedBoard, stubAdminEnv, type T } from "../test/admin";
import { addPayoutAccount, approveKyc, fund, setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

/** Signs a user in, which opens their fiat wallet and their first trading wallet. */
const signIn = async (t: T, who = ALICE) => {
  const id = (await t.withIdentity(who).mutation(api.accounts.claim, {})).id;
  // New live wallets start empty; fund the first trading wallet like a deposit + transfer would.
  await fund(t, id);
  return id;
};

const walletsOf = async (t: T, who = ALICE) => await t.withIdentity(who).query(api.accounts.wallets, {});

beforeEach(() => stubAdminEnv());
afterEach(() => vi.unstubAllEnvs());

describe("wallets", () => {
  it("opens a fiat wallet and a trading wallet on sign-up, fiat first and empty", async () => {
    const t = setupTest(modules);
    const trading = await signIn(t);
    const list = await walletsOf(t);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ kind: "fiat", label: "Fiat Wallet", balance: "0.00", accountType: null });
    expect(list[1]).toMatchObject({ kind: "trading", id: trading });
    // The starting demo balance lands on the trading wallet, so a new user can trade right away.
    expect(list[1]!.balance).toBe("10000.00");
  });

  it("shows only the signed-in user's own wallets", async () => {
    const t = setupTest(modules);
    await signIn(t, ALICE);
    await signIn(t, BOB);
    const alice = await walletsOf(t, ALICE);
    const bob = await walletsOf(t, BOB);
    expect(alice).toHaveLength(2);
    expect(bob).toHaveLength(2);
    expect(alice.map((w) => w.id).some((id) => bob.map((b) => b.id).includes(id))).toBe(false);
  });

  it("opens extra trading wallets up to the cap, which the fiat wallet doesn't count against", async () => {
    const t = setupTest(modules);
    await signIn(t);
    const alice = t.withIdentity(ALICE);
    // One trading wallet already exists from sign-up.
    for (let i = 1; i < MAX_TRADING_WALLETS; i++) {
      expect(await alice.mutation(api.accounts.createWallet, { label: `Wallet ${i}` })).toMatchObject({ ok: true });
    }
    const full = await walletsOf(t);
    expect(full.filter((w) => w.kind === "trading")).toHaveLength(MAX_TRADING_WALLETS);
    expect(full.filter((w) => w.kind === "fiat")).toHaveLength(1);
    expect(await alice.mutation(api.accounts.createWallet, {})).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  });

  it("new wallets start empty and inherit the owner's verification", async () => {
    const t = setupTest(modules);
    const first = await signIn(t);
    await approveKyc(t, first);
    const made = await t.withIdentity(ALICE).mutation(api.accounts.createWallet, { label: "Swing" });
    expect(made).toMatchObject({ ok: true });
    const list = await walletsOf(t);
    const fresh = list.find((w) => w.label === "Swing")!;
    expect(fresh.balance).toBe("0.00");
    expect(await t.withIdentity(ALICE).query(api.kyc.status, { accountId: fresh.id })).toMatchObject({ status: "approved" });
  });

  it("renames a wallet, and an empty name falls back to the generated label", async () => {
    const t = setupTest(modules);
    const id = await signIn(t);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.accounts.renameWallet, { accountId: id, label: "  Scalping  " })).toEqual({ ok: true });
    expect((await walletsOf(t)).find((w) => w.id === id)?.label).toBe("Scalping");
    expect(await alice.mutation(api.accounts.renameWallet, { accountId: id, label: "" })).toEqual({ ok: true });
    expect((await walletsOf(t)).find((w) => w.id === id)?.label).toBeNull();
    expect(await alice.mutation(api.accounts.renameWallet, { accountId: id, label: "x".repeat(41) })).toMatchObject({ ok: false });
  });

  it("archives an idle wallet so it can't trade or receive money, and enables it again", async () => {
    const t = setupTest(modules);
    const first = await signIn(t);
    await approveKyc(t, first);
    const alice = t.withIdentity(ALICE);
    // The only live wallet can't be archived.
    expect(await alice.mutation(api.accounts.archiveWallet, { accountId: first })).toMatchObject({ ok: false, message: expect.stringContaining("only live wallet") });
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;
    expect(await alice.mutation(api.accounts.archiveWallet, { accountId: fiat.id })).toMatchObject({ ok: false });

    const made = await alice.mutation(api.accounts.createWallet, {});
    if (!made.ok) throw new Error(made.message);
    expect(await alice.mutation(api.accounts.archiveWallet, { accountId: first })).toEqual({ ok: true });
    const listed = (await walletsOf(t)).find((w) => w.id === first)!;
    expect(listed).toMatchObject({ archived: true, openPositions: 0 });

    // No new trades, nothing in; money can still come out.
    const order = await alice.mutation(api.trading.placeOrder, { accountId: first, symbol: "EURUSD", type: "buy", lots: "0.01", sl: null, tp: null, idempotencyKey: key() });
    expect(order).toMatchObject({ ok: false, message: expect.stringContaining("archived") });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: made.id, toAccountId: first, amount: "1" })).toMatchObject({ ok: false, message: expect.stringContaining("archived") });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: first, toAccountId: made.id, amount: "100" })).toEqual({ ok: true });
    // Nobody else can touch it.
    expect(await t.withIdentity(BOB).mutation(api.accounts.restoreWallet, { accountId: first })).toMatchObject({ ok: false, code: "NOT_FOUND" });

    expect(await alice.mutation(api.accounts.restoreWallet, { accountId: first })).toEqual({ ok: true });
    expect((await walletsOf(t)).find((w) => w.id === first)!.archived).toBe(false);
  });
});

describe("transfers between a user's own wallets", () => {
  it("moves funds both ways and books both halves of the ledger", async () => {
    const t = setupTest(modules);
    const trading = await signIn(t);
    const alice = t.withIdentity(ALICE);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;

    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: fiat.id, amount: "2500" })).toEqual({ ok: true });
    let list = await walletsOf(t);
    expect(list.find((w) => w.id === fiat.id)?.balance).toBe("2500.00");
    expect(list.find((w) => w.id === trading)?.balance).toBe("7500.00");

    // And back the other way.
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: fiat.id, toAccountId: trading, amount: "500.50" })).toEqual({ ok: true });
    list = await walletsOf(t);
    expect(list.find((w) => w.id === fiat.id)?.balance).toBe("1999.50");
    expect(list.find((w) => w.id === trading)?.balance).toBe("8000.50");

    const ledger = await alice.query(api.accounts.ledger, { accountId: fiat.id });
    expect(ledger.map((e) => e.type)).toEqual(["TRANSFER_OUT", "TRANSFER_IN"]);
    // Both halves of one transfer share a transfer id, so they can be matched up later.
    const out = await alice.query(api.accounts.ledger, { accountId: trading });
    const inbound = ledger.find((e) => e.type === "TRANSFER_IN")!;
    expect(out.some((e) => e.type === "TRANSFER_OUT" && e.refId === inbound.refId)).toBe(true);
  });

  it("refuses more than the wallet has, a zero or negative amount, and the same wallet twice", async () => {
    const t = setupTest(modules);
    const trading = await signIn(t);
    const alice = t.withIdentity(ALICE);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;

    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: fiat.id, toAccountId: trading, amount: "1" })).toMatchObject({
      ok: false,
      code: "NOT_ENOUGH_MONEY",
    });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: fiat.id, amount: "0" })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: fiat.id, amount: "-5" })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: trading, amount: "10" })).toMatchObject({ ok: false });
    // Nothing moved.
    expect((await walletsOf(t)).find((w) => w.id === trading)?.balance).toBe("10000.00");
  });

  it("never moves funds into someone else's wallet", async () => {
    const t = setupTest(modules);
    const aliceTrading = await signIn(t, ALICE);
    const bobTrading = await signIn(t, BOB);
    expect(
      await t.withIdentity(ALICE).mutation(api.accounts.transfer, { fromAccountId: aliceTrading, toAccountId: bobTrading, amount: "100" }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect((await walletsOf(t, BOB)).find((w) => w.id === bobTrading)?.balance).toBe("10000.00");
  });

  it("leaves the margin of open positions behind", async () => {
    const t = setupTest(modules);
    // Crypto trades around the clock, so this doesn't depend on when the suite runs.
    await seedBoard(t, { BTCUSD: ["30000.00", "30001.00"] });
    const trading = await signIn(t);
    await approveKyc(t, trading);
    const alice = t.withIdentity(ALICE);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;

    expect(await alice.mutation(api.trading.placeOrder, { accountId: trading, symbol: "BTCUSD", type: "buy", lots: "1", idempotencyKey: key() })).toMatchObject({
      ok: true,
    });
    const after = (await walletsOf(t)).find((w) => w.id === trading)!;
    // Margin is locked up, so "available" is well under the balance.
    expect(Number(after.available)).toBeLessThan(Number(after.balance));
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: fiat.id, amount: after.balance })).toMatchObject({
      ok: false,
      code: "NOT_ENOUGH_MONEY",
    });
    expect(await alice.mutation(api.accounts.transfer, { fromAccountId: trading, toAccountId: fiat.id, amount: after.available })).toEqual({ ok: true });
  });

  it("closes every open position on the wallet in one go", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { BTCUSD: ["30000.00", "30001.00"], ETHUSD: ["2000.00", "2000.50"] });
    const trading = await signIn(t);
    await approveKyc(t, trading);
    const alice = t.withIdentity(ALICE);
    for (const symbol of ["BTCUSD", "ETHUSD", "BTCUSD"]) {
      expect(await alice.mutation(api.trading.placeOrder, { accountId: trading, symbol, type: "buy", lots: "0.1", idempotencyKey: key() })).toMatchObject({
        ok: true,
      });
    }
    expect((await alice.query(api.accounts.get, { accountId: trading }))!.positions).toHaveLength(3);

    // Just one symbol first.
    expect(await alice.mutation(api.trading.closeAll, { accountId: trading, symbol: "ETHUSD" })).toMatchObject({ ok: true, closed: 1, skipped: 0 });
    expect((await alice.query(api.accounts.get, { accountId: trading }))!.positions).toHaveLength(2);

    expect(await alice.mutation(api.trading.closeAll, { accountId: trading })).toMatchObject({ ok: true, closed: 2, skipped: 0 });
    expect((await alice.query(api.accounts.get, { accountId: trading }))!.positions).toHaveLength(0);
    // Closing nothing is not an error.
    expect(await alice.mutation(api.trading.closeAll, { accountId: trading })).toMatchObject({ ok: true, closed: 0 });
  });

  it("won't close another user's positions", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { BTCUSD: ["30000.00", "30001.00"] });
    const aliceWallet = await signIn(t, ALICE);
    const bobWallet = await signIn(t, BOB);
    await approveKyc(t, bobWallet);
    expect(
      await t.withIdentity(BOB).mutation(api.trading.placeOrder, { accountId: bobWallet, symbol: "BTCUSD", type: "buy", lots: "0.1", idempotencyKey: key() }),
    ).toMatchObject({ ok: true });
    expect(await t.withIdentity(ALICE).mutation(api.trading.closeAll, { accountId: bobWallet })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect((await t.withIdentity(BOB).query(api.accounts.get, { accountId: bobWallet }))!.positions).toHaveLength(1);
    expect(aliceWallet).not.toBe(bobWallet);
  });

  it("won't let the fiat wallet trade", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { BTCUSD: ["30000.00", "30001.00"] });
    const trading = await signIn(t);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;
    await approveKyc(t, trading);
    await approveKyc(t, fiat.id);
    expect(
      await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId: fiat.id, symbol: "BTCUSD", type: "buy", lots: "0.1", idempotencyKey: key() }),
    ).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  });
});

describe("wallet transaction history", () => {
  /** A Razorpay order that never completed, so it exists only as a payment row. */
  const stubDeposit = async (t: T, accountId: string, status: "created" | "failed", credit: string) =>
    await t.run(async (ctx) => {
      await ctx.db.insert("payments", {
        accountId: accountId as never,
        plan: "funds",
        amount: Number(credit),
        currency: "INR",
        orderId: `order_${status}_${credit}`,
        status,
        paymentId: null,
        method: status === "failed" ? "upi" : null,
        paidAt: null,
        credit,
      });
    });

  it("lists every deposit and withdrawal across the user's wallets, with what they add up to", async () => {
    const t = setupTest(modules);
    const trading = await signIn(t);
    const alice = t.withIdentity(ALICE);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;

    // Money in: the starting balance on the trading wallet, then a credit on the fiat wallet.
    await t.mutation(internal.accounts.addFunds, { accountId: fiat.id, amount: "400" });
    const payoutAccountId = await addPayoutAccount(alice);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: fiat.id, amount: "150", payoutAccountId })).toEqual({ ok: true });

    const history = await alice.query(api.accounts.funding, {});
    // The starting balance and admin "Funds added" credits are virtual: listed, but not money paid in.
    // The withdrawal waits for an admin, so it is pending and not yet in the total withdrawn.
    expect(history.totals).toEqual({ deposits: "0.00", withdrawals: "0.00" });
    expect(history.items.map((e) => [e.kind, e.amount, e.status])).toEqual([
      ["withdrawal", "150.00", "pending"],
      ["deposit", "400.00", "successful"],
      ["deposit", "10000.00", "successful"],
    ]);
    // Newest first, and each row says which wallet it moved through.
    expect(history.items[0]!.walletNumber).toBe(fiat.number);
    expect(history.items.at(-1)!.walletNumber).toBe((await walletsOf(t)).find((w) => w.id === trading)!.number);
  });

  it("shows a deposit that is still being paid for, and one whose payment failed, without counting either", async () => {
    const t = setupTest(modules);
    await signIn(t);
    const fiat = (await walletsOf(t)).find((w) => w.kind === "fiat")!;
    await stubDeposit(t, fiat.id, "created", "500");
    await stubDeposit(t, fiat.id, "failed", "250");

    const history = await t.withIdentity(ALICE).query(api.accounts.funding, {});
    const byStatus = Object.fromEntries(history.items.map((e) => [e.status, e]));
    expect(byStatus.pending).toMatchObject({ kind: "deposit", amount: "500.00" });
    expect(byStatus.failed).toMatchObject({ kind: "deposit", amount: "250.00", method: "upi" });
    // Neither one moved any money, so neither counts towards the total.
    expect(history.totals.deposits).toBe("0.00");
  });

  it("never shows another user's transactions, and shows nothing when signed out", async () => {
    const t = setupTest(modules);
    await signIn(t, ALICE);
    await signIn(t, BOB);
    const bobFiat = (await walletsOf(t, BOB)).find((w) => w.kind === "fiat")!;
    await t.mutation(internal.accounts.addFunds, { accountId: bobFiat.id, amount: "777" });

    const alice = await t.withIdentity(ALICE).query(api.accounts.funding, {});
    expect(alice.items.some((e) => e.amount === "777.00")).toBe(false);
    expect(alice.items.every((e) => e.walletNumber !== bobFiat.number)).toBe(true);
    expect(await t.query(api.accounts.funding, {})).toEqual({ totals: { deposits: "0.00", withdrawals: "0.00" }, items: [] });
  });
});
