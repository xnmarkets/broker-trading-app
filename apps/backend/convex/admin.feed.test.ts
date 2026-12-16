/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { ALICE, asAdmin, claim, expectCode, key, pinMarketOpen, seedBoard, stubAdminEnv, type T } from "../test/admin";
import { setupTest } from "../test/setup";
import { chooseLive, findBoard } from "./lib/market";

const modules = import.meta.glob("./**/*.*s");

/** Admins must be able to trade and close for clients who don't have the app open. */
describe("the admin console keeps the price feed running", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const runnerOf = async (t: T) => (await t.run((ctx) => findBoard(ctx)))!.feed.runnerId!;
  const ingest = async (t: T, bid = "2400.00", ask = "2400.20") =>
    t.mutation(internal.feed.ingest, { runnerId: await runnerOf(t), ticks: [{ symbol: "XAUUSD", bid, ask, ts: Date.now() }], connected: true });

  it("without anyone watching the feed stops (the reported bug's cause)", async () => {
    const t = setupTest(modules);
    await seedBoard(t, {});
    expect((await ingest(t)).keep).toBe(false);
  });

  it("an admin heartbeat alone keeps it streaming, with the admin's symbol first", async () => {
    const t = setupTest(modules);
    await seedBoard(t, {});
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.presence.heartbeat, { focus: ["BTCUSD", "NOPE"] });
    const res = await ingest(t);
    expect(res.keep).toBe(true);
    expect(res.live[0]).toBe("BTCUSD");
    // Leaving lets it wind down again.
    await as.mutation(api.admin.presence.leave, {});
    expect((await ingest(t)).keep).toBe(false);
  });

  it("restarts a stopped feed, then the admin can place and close-all for an offline client", async () => {
    const t = setupTest(modules);
    await seedBoard(t, {});
    const acc = await claim(t);
    // The client was in the app, then left: the feed released its runner.
    await t.withIdentity(ALICE).mutation(api.presence.heartbeat, { clientId: "c1", accountId: acc, focus: ["XAUUSD"] });
    await t.mutation(api.presence.leave, { clientId: "c1" });
    await t.run(async (ctx) => {
      const b = (await ctx.db.query("board").first())!;
      await ctx.db.patch(b._id, { live: {}, feed: { ...b.feed, runnerId: null, connected: false } });
    });
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.presence.heartbeat, { focus: ["XAUUSD"] });
    expect(await runnerOf(t)).not.toBeNull();
    expect((await ingest(t)).keep).toBe(true);
    const placed = await as.mutation(api.admin.trading.placeOrder, {
      accountId: acc,
      symbol: "XAUUSD",
      type: "buy",
      lots: "0.1",
      price: null,
      sl: null,
      tp: null,
      expiresAt: null,
      expectedPrice: null,
      idempotencyKey: key(),
      reason: "Client asked by phone",
    });
    expect(placed).toMatchObject({ ok: true, kind: "position" });
    const closed = await as.mutation(api.admin.users.forceCloseAll, { accountId: acc, reason: "Client asked by phone" });
    expect(closed).toMatchObject({ closed: 1, skipped: [] });
  });

  it("is not counted as a client online, and app users can't send it", async () => {
    const t = setupTest(modules);
    const { as } = await asAdmin(t, "viewer");
    await as.mutation(api.admin.presence.heartbeat, { focus: [] });
    expect((await as.query(api.admin.live.online, { now: Date.now() })).clients).toEqual([]);
    await expectCode(t.withIdentity(ALICE).mutation(api.admin.presence.heartbeat, { focus: [] }), "FORBIDDEN");
  });

  it("chooseLive gives admin symbols the first slots", () => {
    expect(chooseLive({ admin: ["BTCUSD"], exposed: ["A", "B", "C", "D", "E"].map(() => "EURUSD"), focus: [], recent: [], maxLive: 2, available: ["BTCUSD", "EURUSD", "XAUUSD"] })).toEqual(["BTCUSD", "EURUSD"]);
  });
});
