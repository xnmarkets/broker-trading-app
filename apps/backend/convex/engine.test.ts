/// <reference types="vite/client" />
import { setupTest } from "../test/setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dec } from "@protrade/shared";
import { api, internal } from "./_generated/api";

const modules = import.meta.glob("./**/*.*s");
const WED_NOON = Date.UTC(2026, 8, 30, 12, 0, 0);
const RUNNER = "test-runner";

/** A test client signed in as one user. */
type T = ReturnType<ReturnType<typeof setupTest>["withIdentity"]>;
const ALICE = { tokenIdentifier: "https://clerk.test|user_alice", subject: "user_alice", phoneNumber: "+919800000001" };
const BOB = { tokenIdentifier: "https://clerk.test|user_bob", subject: "user_bob" };

/** Board with marked-up client quotes that are live right now. */
async function seed(t: T, quotes: Record<string, [string, string]>) {
  const now = Date.now();
  await t.run(async (ctx) => {
    const q: Record<string, { bid: string; ask: string; ts: number; at: number; streamed: boolean }> = {};
    const live: Record<string, number> = {};
    for (const [s, [bid, ask]] of Object.entries(quotes)) {
      q[s] = { bid, ask, ts: now, at: now, streamed: true };
      live[s] = now - 60_000;
    }
    await ctx.db.insert("board", {
      quotes: q,
      live,
      recent: [],
      feed: {
        provider: "mock",
        plan: "simulated",
        maxLive: null,
        runnerId: RUNNER,
        heartbeatAt: now,
        connected: true,
        outage: false,
        nextMaintenanceAt: 0,
      },
    });
  });
}

/** A raw provider tick through the real ingest path (markup, candles, triggers, stop-out). */
const tick = (t: T, symbol: string, bid: string, ask: string) =>
  t.mutation(internal.feed.ingest, { runnerId: RUNNER, ticks: [{ symbol, bid, ask, ts: Date.now() }], connected: true });

let keys = 0;
const order = (t: T, accountId: string, req: Record<string, unknown>) =>
  t.mutation(api.trading.placeOrder, {
    accountId,
    symbol: "EURUSD",
    type: "buy",
    lots: "1",
    idempotencyKey: `test-key-${++keys}`,
    ...req,
  } as never);

async function ledgerSum(t: T, accountId: string) {
  const rows = await t.query(api.accounts.ledger, { accountId });
  return rows.reduce((a, r) => a.plus(r.amount), dec(0)).toFixed(2);
}

let t: T;
let acct: string;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(WED_NOON);
  t = setupTest(modules).withIdentity(ALICE);
  // Client (already marked-up) prices. EURUSD markup is 3 points, gold 10.
  await seed(t, {
    EURUSD: ["1.10000", "1.10010"],
    USDJPY: ["150.000", "150.020"],
    XAUUSD: ["2400.00", "2400.40"],
  });
  acct = (await t.mutation(api.accounts.claim, {})).id;
});

afterEach(() => vi.useRealTimers());

describe("accounts", () => {
  it("opens with the demo balance, recorded in the ledger", async () => {
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.balance).toBe("10000.00");
    expect(await ledgerSum(t, acct)).toBe("10000.00");
  });

  it("returns null for unknown or malformed ids", async () => {
    expect(await t.query(api.accounts.get, { accountId: "not-an-id" })).toBeNull();
  });

  it("adds funds and resets", async () => {
    await t.mutation(internal.accounts.addFunds, { accountId: acct, amount: "2500.50" });
    expect((await t.query(api.accounts.get, { accountId: acct }))?.balance).toBe("12500.50");
    await order(t, acct, {});
    await t.mutation(api.accounts.reset, { accountId: acct });
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.balance).toBe("10000.00");
    expect(a?.positions).toHaveLength(0);
    expect(await ledgerSum(t, acct)).toBe("10000.00");
  });

  it("withdraws up to free margin", async () => {
    await t.mutation(api.accounts.withdraw, { accountId: acct, amount: "2500.25" });
    expect((await t.query(api.accounts.get, { accountId: acct }))?.balance).toBe("7499.75");
    expect(await ledgerSum(t, acct)).toBe("7499.75");
    expect(await t.mutation(api.accounts.withdraw, { accountId: acct, amount: "0" })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await t.mutation(api.accounts.withdraw, { accountId: acct, amount: "7500" })).toMatchObject({ ok: false, code: "NOT_ENOUGH_MONEY" });
    await order(t, acct, { lots: "1" });
    // Margin held by the open position can't be withdrawn.
    expect(await t.mutation(api.accounts.withdraw, { accountId: acct, amount: "7000" })).toMatchObject({ ok: false, code: "NOT_ENOUGH_MONEY" });
    expect((await t.mutation(api.accounts.withdraw, { accountId: acct, amount: "1000" })).ok).toBe(true);
  });
});

describe("market orders", () => {
  it("buy fills at ask, charges commission, reserves margin", async () => {
    const r = await order(t, acct, { lots: "1" });
    expect(r.ok && r.kind === "position" && r.position.openPrice).toBe("1.10010");
    expect(r.ok && r.kind === "position" && r.position.margin).toBe("1100.10");
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.balance).toBe("9997.00");
    expect(await ledgerSum(t, acct)).toBe("9997.00");
  });

  it("sell fills at bid", async () => {
    const r = await order(t, acct, { type: "sell", lots: "0.5" });
    expect(r.ok && r.kind === "position" && r.position.openPrice).toBe("1.10000");
  });

  it("rejects when margin exceeds free margin", async () => {
    const r = await order(t, acct, { symbol: "XAUUSD", lots: "5" });
    expect(!r.ok && r.code).toBe("NOT_ENOUGH_MONEY");
  });

  it("validates volume and stops", async () => {
    expect((await order(t, acct, { lots: "0.015" })).ok).toBe(false);
    const r = await order(t, acct, { sl: "1.10500" });
    expect(!r.ok && r.code).toBe("INVALID_STOPS");
  });

  it("is idempotent per key", async () => {
    const r1 = await order(t, acct, { idempotencyKey: "same-key-123" });
    const r2 = await order(t, acct, { idempotencyKey: "same-key-123" });
    expect(r2).toEqual(r1);
    expect((await t.query(api.accounts.get, { accountId: acct }))?.positions).toHaveLength(1);
  });

  it("closes at bid and books P/L through the ledger; double close fails", async () => {
    const r = await order(t, acct, { lots: "1" });
    if (!r.ok || r.kind !== "position") throw new Error("no fill");
    await tick(t, "EURUSD", "1.10112", "1.10120"); // client bid 1.10110 after markup
    const c = await t.mutation(api.trading.closePosition, { accountId: acct, positionId: r.position.id });
    expect(c.ok && c.trade.profit).toBe("100.00");
    expect(await ledgerSum(t, acct)).toBe("10097.00");
    const again = await t.mutation(api.trading.closePosition, { accountId: acct, positionId: r.position.id });
    expect(again.ok).toBe(false);
  });

  it("can't touch another account's position", async () => {
    const bob = t.withIdentity(BOB);
    const other = (await bob.mutation(api.accounts.claim, {})).id;
    const r = await order(t, acct, {});
    if (!r.ok || r.kind !== "position") throw new Error("no fill");
    // Bob with his own account, Alice's position:
    const c = await bob.mutation(api.trading.closePosition, { accountId: other, positionId: r.position.id });
    expect(!c.ok && c.code).toBe("NOT_FOUND");
    // Bob naming Alice's account:
    const d = await bob.mutation(api.trading.closePosition, { accountId: acct, positionId: r.position.id });
    expect(!d.ok && d.code).toBe("NOT_FOUND");
  });
});

describe("stale prices", () => {
  it("blocks trading when the feed goes quiet and resumes on fresh ticks", async () => {
    vi.advanceTimersByTime(21_000); // past the runner TTL (12 s) and EURUSD's 20 s stale limit
    const r = await order(t, acct, {});
    expect(!r.ok && r.code).toBe("NOT_STREAMING");
    await tick(t, "EURUSD", "1.10002", "1.10008");
    expect((await order(t, acct, {})).ok).toBe(true);
  });
});

describe("SL / TP and pending orders", () => {
  it("buy SL closes at the bid when price falls through it", async () => {
    await order(t, acct, { lots: "1", sl: "1.09900", tp: "1.10500" });
    await tick(t, "EURUSD", "1.09897", "1.09903"); // client bid 1.09895
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.positions).toHaveLength(0);
    const [trade] = await t.query(api.accounts.trades, { accountId: acct });
    expect(trade?.reason).toBe("sl");
    expect(trade?.closePrice).toBe("1.09895");
    expect(trade?.profit).toBe("-115.00");
    const notes = await t.query(api.accounts.notifications, { accountId: acct });
    expect(notes.items.some((n) => n.kind === "sl_hit")).toBe(true);
    expect(await ledgerSum(t, acct)).toBe(a?.balance);
  });

  it("buy limit triggers when the ask reaches the price", async () => {
    const r = await order(t, acct, { type: "buy_limit", price: "1.09500", lots: "0.1" });
    expect(r.ok && r.kind).toBe("order");
    await tick(t, "EURUSD", "1.09600", "1.09610");
    expect((await t.query(api.accounts.get, { accountId: acct }))?.positions).toHaveLength(0);
    await tick(t, "EURUSD", "1.09488", "1.09498"); // client ask 1.09500
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.orders).toHaveLength(0);
    expect(a?.positions[0]?.openPrice).toBe("1.09500");
  });

  it("expires pending orders", async () => {
    await order(t, acct, { type: "sell_stop", price: "1.09000", expiresAt: Date.now() + 60_000 });
    vi.advanceTimersByTime(61_000);
    await t.mutation(internal.trading.expire, {});
    expect((await t.query(api.accounts.get, { accountId: acct }))?.orders).toHaveLength(0);
  });
});

describe("margin call and stop-out", () => {
  it("warns at the margin call level, then stops out the most-losing position", async () => {
    await t.mutation(internal.accounts.addFunds, { accountId: acct, amount: "5000" });
    expect((await order(t, acct, { symbol: "XAUUSD", lots: "3" })).ok).toBe(true);
    expect((await order(t, acct, { type: "sell", lots: "1" })).ok).toBe(true);

    await tick(t, "XAUUSD", "2375.05", "2375.35"); // client 2375.00: equity ≈ 88 % of margin
    let notes = await t.query(api.accounts.notifications, { accountId: acct });
    expect(notes.items.some((n) => n.kind === "margin_call")).toBe(true);
    expect((await t.query(api.accounts.get, { accountId: acct }))?.positions).toHaveLength(2);

    await tick(t, "XAUUSD", "2355.05", "2355.35"); // client 2355.00: far below 50 %
    const trades = await t.query(api.accounts.trades, { accountId: acct });
    expect(trades.find((x) => x.reason === "stop_out")?.symbol).toBe("XAUUSD");
    const a = await t.query(api.accounts.get, { accountId: acct });
    expect(a?.positions.map((p) => p.symbol)).toEqual(["EURUSD"]);
    expect(await ledgerSum(t, acct)).toBe(a?.balance);
    notes = await t.query(api.accounts.notifications, { accountId: acct });
    expect(notes.items.some((n) => n.kind === "stop_out")).toBe(true);
  });
});
