/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { findBoard } from "./lib/market";
import { PRESENCE_TTL_MS } from "./lib/config";
import { ALICE, asAdmin, claim, expectCode, pinMarketOpen, stubAdminEnv } from "../test/admin";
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

describe("the simulated feed never runs on production", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  /** Without ALLTICK_TOKEN the provider is "mock", which is fine off production. */
  it("streams simulated prices off production", async () => {
    const t = setupTest(modules);
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });
    const board = await t.run(async (ctx) => findBoard(ctx));
    expect(board!.feed.provider).toBe("mock");
    expect(board!.feed.runnerId).not.toBeNull();
  });

  it("clears a leftover outage flag when the real feed starts", async () => {
    vi.stubEnv("APP_ENV", "prod");
    const t = setupTest(modules);
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });
    expect((await t.run((ctx) => findBoard(ctx)))!.feed.outage).toBe(true);
    vi.stubEnv("ALLTICK_TOKEN", "test-token");
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });
    const board = (await t.run((ctx) => findBoard(ctx)))!;
    expect(board.feed).toMatchObject({ provider: "alltick", outage: false });
    expect((await t.query(api.market.status, {})).outage).toBe(false);
  });

  it("keeps the simulated feed's outage switch when the feed restarts", async () => {
    const t = setupTest(modules);
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });
    await t.mutation(api.market.setOutage, { on: true });
    await t.run(async (ctx) => {
      const b = (await ctx.db.query("board").first())!;
      await ctx.db.patch(b._id, { feed: { ...b.feed, heartbeatAt: 0 } });
    });
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });
    expect((await t.run((ctx) => findBoard(ctx)))!.feed.outage).toBe(true);
  });

  it("halts trading instead of inventing prices when production has no feed token", async () => {
    vi.stubEnv("APP_ENV", "prod");
    const t = setupTest(modules);
    await t.mutation(api.presence.heartbeat, { clientId: "c1", focus: ["EURUSD"] });

    const board = await t.run(async (ctx) => findBoard(ctx));
    // No runner, so no quotes are ever published.
    expect(board!.feed.runnerId).toBeNull();
    expect(board!.feed.outage).toBe(true);
    expect(board!.quotes).toEqual({});

    // And it is visible to the admins rather than failing silently.
    const alerts = await t.run(async (ctx) => ctx.db.query("alerts").collect());
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: "feed_simulated_on_prod", resolvedAt: null });

    // Trading is refused outright.
    const accountId = await claim(t);
    const res = await t.withIdentity(ALICE).mutation(api.trading.placeOrder, {
      accountId,
      symbol: "EURUSD",
      type: "buy",
      lots: "0.1",
      idempotencyKey: "prod-feed-guard",
    });
    expect(res).toMatchObject({ ok: false });
  });
});
