/// <reference types="vite/client" />
import { setupTest } from "../test/setup";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { createAccount } from "./lib/engine";

const modules = import.meta.glob("./**/*.*s");
const ALICE = { tokenIdentifier: "https://clerk.test|user_alice", subject: "user_alice", phoneNumber: "+919800000001", fva: [0, -1] };
const BOB = { tokenIdentifier: "https://clerk.test|user_bob", subject: "user_bob", fva: [0, -1] };

describe("accounts and sign-in", () => {
  it("needs a signed-in user to open an account", async () => {
    const t = setupTest(modules);
    await expect(t.mutation(api.accounts.claim, {})).rejects.toThrow(/Sign in/);
  });

  it("gives each user one account, the same on every call", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const a1 = (await alice.mutation(api.accounts.claim, {})).id;
    const a2 = (await alice.mutation(api.accounts.claim, {})).id;
    const b = (await t.withIdentity(BOB).mutation(api.accounts.claim, {})).id;
    expect(a1).toBe(a2);
    expect(b).not.toBe(a1);
    const acc = await t.run(async (ctx) => await ctx.db.get(a1));
    // A live wallet starts empty: the practice starting balance is for the demo wallet only.
    expect(acc).toMatchObject({ owner: ALICE.tokenIdentifier, phone: ALICE.phoneNumber, balance: "0.00" });
  });

  it("moves a pre-login device account to the first user who signs in on it", async () => {
    const t = setupTest(modules);
    const device = await t.run(async (ctx) => await createAccount(ctx));
    const alice = (await t.withIdentity(ALICE).mutation(api.accounts.claim, { deviceAccountId: device })).id;
    expect(alice).toBe(device);
    // Already owned: Bob gets a fresh account instead.
    const bob = (await t.withIdentity(BOB).mutation(api.accounts.claim, { deviceAccountId: device })).id;
    expect(bob).not.toBe(device);
  });

  it("keeps an existing account when the device also has an old one", async () => {
    const t = setupTest(modules);
    const alice = t.withIdentity(ALICE);
    const mine = (await alice.mutation(api.accounts.claim, {})).id;
    const device = await t.run(async (ctx) => await createAccount(ctx));
    expect((await alice.mutation(api.accounts.claim, { deviceAccountId: device })).id).toBe(mine);
  });

  it("hides another user's account and refuses changes to it", async () => {
    const t = setupTest(modules);
    const a = (await t.withIdentity(ALICE).mutation(api.accounts.claim, {})).id;
    const bob = t.withIdentity(BOB);
    expect(await bob.query(api.accounts.get, { accountId: a })).toBeNull();
    expect(await bob.query(api.accounts.ledger, { accountId: a })).toEqual([]);
    expect(await bob.query(api.accounts.trades, { accountId: a })).toEqual([]);
    expect((await bob.query(api.accounts.notifications, { accountId: a })).items).toEqual([]);
    expect(await bob.mutation(api.accounts.withdraw, { accountId: a, amount: "100" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await bob.mutation(api.accounts.reset, { accountId: a })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await bob.mutation(api.accounts.setLeverage, { accountId: a, leverage: 50 })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    const placed = await bob.mutation(api.trading.placeOrder, { accountId: a, symbol: "EURUSD", type: "buy", lots: "1", idempotencyKey: "bob-key-1" });
    expect(placed).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("shows nothing to a signed-out request", async () => {
    const t = setupTest(modules);
    const a = (await t.withIdentity(ALICE).mutation(api.accounts.claim, {})).id;
    expect(await t.query(api.accounts.get, { accountId: a })).toBeNull();
    expect((await t.query(api.billing.status, { accountId: a })).proUntil).toBeNull();
  });
});
