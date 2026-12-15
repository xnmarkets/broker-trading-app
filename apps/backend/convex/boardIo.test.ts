/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardQuote } from "@protrade/shared";
import { api, internal } from "./_generated/api";
import { packQuote, unpackQuote } from "./lib/boardCodec";
import { findBoard } from "./lib/market";
import { ALICE, WED_NOON, claim, key, seedBoard, stubAdminEnv, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
const tick = (t: T, bid: string, ask: string, connected = true) =>
  t.mutation(internal.feed.ingest, { runnerId: "test-runner", ticks: [{ symbol: "EURUSD", bid, ask, ts: Date.now() }], connected });
const board = async (t: T) => (await t.run((ctx) => findBoard(ctx)))!;

describe("board codec", () => {
  const full: BoardQuote = {
    bid: "1.1", ask: "1.2", tiers: { zero: { bid: "1.3", ask: "1.4" }, raw: { bid: "1.5", ask: "1.6" } }, rawBid: "1.7", rawAsk: "1.8",
    ts: 1765843212345, at: 1765843212400, streamed: true, prevClose: "1.9", dayKey: "2026-12-16", dayHigh: "2.0", dayLow: "2.1",
    m1: { time: 1765843200, open: "2.2", high: "2.3", low: "2.4", close: "2.5" },
  };
  it("round-trips full and minimal quotes at under half the size", () => {
    const min: BoardQuote = { bid: "1", ask: "2", ts: 3, at: 4, streamed: false };
    expect(unpackQuote(packQuote(full))).toEqual(full);
    expect(unpackQuote(packQuote(min))).toEqual(min);
    expect(packQuote(full).length).toBeLessThan(JSON.stringify(full).length / 2);
  });
});

describe("board writes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(WED_NOON);
    stubAdminEnv();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("writes every price change at once, but an unchanged price only every few seconds", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10002"] });
    await tick(t, "1.10000", "1.10002");
    const at = (await board(t)).quotes.EURUSD!.at;

    vi.advanceTimersByTime(300);
    await tick(t, "1.10000", "1.10002");
    expect((await board(t)).quotes.EURUSD!.at).toBe(at);

    vi.advanceTimersByTime(300);
    await tick(t, "1.10001", "1.10003");
    expect((await board(t)).quotes.EURUSD!).toMatchObject({ at: at + 600, rawBid: "1.10001" });

    vi.advanceTimersByTime(3_000);
    await tick(t, "1.10001", "1.10003");
    expect((await board(t)).quotes.EURUSD!.at).toBe(at + 3_600);
    expect((await board(t)).feed.heartbeatAt).toBe(at + 3_600);
  });

  it("stays live and tradable through a long flat price", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10002"] });
    const accountId = await claim(t);
    for (let i = 0; i < 200; i++) {
      vi.advanceTimersByTime(300);
      await tick(t, "1.10000", "1.10002");
    }
    const res = await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() });
    expect(res).toMatchObject({ ok: true });
  });

  it("status follows the connection and live symbols", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10002"] });
    expect(await t.query(api.market.status, {})).toMatchObject({ connected: true, liveSymbols: ["EURUSD"] });
    await tick(t, "1.10000", "1.10002", false);
    const s = await t.query(api.market.status, {});
    expect(s.connected).toBe(false);
    expect(s.liveSymbols).toEqual(Object.keys((await board(t)).live).sort());
    await t.mutation(internal.feed.finish, { runnerId: "test-runner", handoff: false });
    expect((await t.query(api.market.status, {})).liveSymbols).toEqual([]);
  });
});
