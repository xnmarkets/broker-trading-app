/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALICE, stubAdminEnv, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
const as = (t: T) => t.withIdentity(ALICE);

beforeEach(() => stubAdminEnv());
afterEach(() => vi.unstubAllEnvs());

describe("demo account", () => {
  it("opens one funded demo wallet, kept apart from live wallets", async () => {
    const t = setupTest(modules);
    const live = (await as(t).mutation(api.accounts.claim, {})).id;
    const a = await as(t).mutation(api.accounts.openDemo, {});
    const b = await as(t).mutation(api.accounts.openDemo, {});
    expect(a.ok && b.ok && a.id === b.id).toBe(true);
    const list = await as(t).query(api.accounts.wallets, {});
    const demo = list.find((w) => w.demo)!;
    expect(demo).toMatchObject({ kind: "trading", balance: "10000.00", label: "Demo" });
    expect(list.filter((w) => w.demo)).toHaveLength(1);
    // Signing in again lands on the live wallet, not the demo one.
    expect((await as(t).mutation(api.accounts.claim, {})).id).toBe(live);
  });

  it("refuses live-only money moves on the demo wallet", async () => {
    const t = setupTest(modules);
    const live = (await as(t).mutation(api.accounts.claim, {})).id;
    const r = await as(t).mutation(api.accounts.openDemo, {});
    if (!r.ok) throw new Error(r.message);
    expect(await as(t).mutation(api.accounts.withdraw, { accountId: r.id, amount: "10" })).toMatchObject({ ok: false, code: "LIVE_ONLY" });
    expect(await as(t).mutation(api.accounts.transfer, { fromAccountId: r.id, toAccountId: live, amount: "10" })).toMatchObject({ ok: false, code: "LIVE_ONLY" });
    expect(await as(t).mutation(api.accounts.transfer, { fromAccountId: live, toAccountId: r.id, amount: "10" })).toMatchObject({ ok: false, code: "LIVE_ONLY" });
  });
});
