/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { PRESENCE_TTL_MS } from "./lib/config";
import { ALICE, asAdmin, claim, expectCode, stubAdminEnv } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

describe("admin.live.online", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => vi.unstubAllEnvs());

  it("lists who has the app open, signed in or not, and drops clients that went quiet", async () => {
    const t = setupTest(modules);
    const accountId = await claim(t);
    const alice = t.withIdentity(ALICE);
    await alice.mutation(api.presence.heartbeat, { clientId: "c-alice", accountId, focus: ["XAUUSD"], appVersion: "1.2.0" });
    await t.mutation(api.presence.heartbeat, { clientId: "c-guest", focus: [] });
    // A client whose last heartbeat is older than the TTL is offline.
    await t.run(async (ctx) => {
      await ctx.db.insert("presence", { clientId: "c-old", accountId: null, focus: [], seenAt: Date.now() - PRESENCE_TTL_MS - 5_000 });
    });

    const { as } = await asAdmin(t, "viewer");
    const res = await as.query(api.admin.live.online, { now: Date.now() });
    expect(res.capped).toBe(false);
    expect(res.clients.map((c) => c.clientId).sort()).toEqual(["c-alice", "c-guest"]);
    const a = res.clients.find((c) => c.clientId === "c-alice")!;
    expect(a).toMatchObject({ accountId, focus: ["XAUUSD"], appVersion: "1.2.0", status: "ACTIVE", pro: false, openPositions: 0 });
    expect(a.phone).toMatch(/•/);
    expect(a.onlineSince).toBeTypeOf("number");
    expect(res.clients.find((c) => c.clientId === "c-guest")!.accountId).toBeNull();
  });

  it("keeps the session start across heartbeats and restarts it after the app was away", async () => {
    const t = setupTest(modules);
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: [] });
    const since = async () => (await t.run(async (ctx) => ctx.db.query("presence").withIndex("by_client", (q) => q.eq("clientId", "c1")).unique()))!.onlineSince;
    const first = await since();
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: [] });
    expect(await since()).toBe(first);
    await t.mutation(api.presence.leave, { clientId: "c1" });
    await new Promise((r) => setTimeout(r, 5));
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: [] });
    expect(await since()).toBeGreaterThan(first!);
  });

  it("rejects app users", async () => {
    const t = setupTest(modules);
    await expectCode(t.withIdentity(ALICE).query(api.admin.live.online, { now: Date.now() }), "FORBIDDEN");
  });
});
