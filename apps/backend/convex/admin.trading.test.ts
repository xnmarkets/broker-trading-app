/// <reference types="vite/client" />
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ALICE, WED_NOON, asAdmin, claim, expectCode, pinMarketOpen, seedBoard, stubAdminEnv, key, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
type Order = FunctionArgs<typeof api.admin.trading.placeOrder>;

describe("admin trade execution", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const tick = (t: T, bid: string, ask: string, symbol = "XAUUSD") =>
    t.mutation(internal.feed.ingest, { runnerId: "test-runner", ticks: [{ symbol, bid, ask, ts: Date.now() }], connected: true });

  async function setup() {
    const t = setupTest(modules);
    await seedBoard(t, {});
    await tick(t, "2400.00", "2400.20"); // Standard: 2399.85 / 2400.35
    await tick(t, "1.10000", "1.10002", "EURUSD");
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    const place = (o: Partial<Order> = {}) =>
      as.mutation(api.admin.trading.placeOrder, {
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
        ...o,
      });
    return { t, acc, as, place };
  }

  it("executes market buys and sells with SL / TP and returns the order ID and execution price", async () => {
    const { t, acc, as, place } = await setup();
    const buy = await place({ sl: "2390", tp: "2420", expectedPrice: "2400.30" });
    expect(buy).toMatchObject({ ok: true, kind: "position", price: "2400.35", lots: "0.10", sl: "2390.00", tp: "2420.00", at: WED_NOON });
    const sell = await place({ type: "sell", sl: "2410", tp: "2380" });
    expect(sell).toMatchObject({ ok: true, kind: "position", price: "2399.85" });
    const eur = await place({ symbol: "EURUSD", lots: "0.5" });
    expect(eur).toMatchObject({ ok: true, symbol: "EURUSD", lots: "0.50" });
    if (!buy.ok) throw new Error();
    expect(buy.orderId).toMatch(/^\d+$/);
    const p = (await t.run((ctx) => ctx.db.query("positions").collect())).find((x) => x.ticket === buy.orderId)!;
    expect(p).toMatchObject({ accountId: acc, side: "buy", openPrice: "2400.35", sl: "2390.00", tp: "2420.00", margin: buy.margin, commission: buy.commission });
    // Logged like any fill, shown on the position's page with the admin and the reason.
    const detail = (await as.query(api.admin.positions.get, { ticket: buy.orderId }))!;
    expect(detail.executions[0]).toMatchObject({ action: "open", price: "2400.35", requestedPrice: "2400.30", slippage: "0.05" });
    expect(detail.audit[0]).toMatchObject({ action: "trade.open", adminEmail: "admin@protrade.test", reason: "Client asked by phone" });
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.some((n) => n.accountId === acc && n.title === "Order placed by support")).toBe(true);
    // The client sees it in their app, and can close it.
    const mine = (await t.withIdentity(ALICE).query(api.accounts.get, { accountId: acc }))!;
    expect(mine.positions).toHaveLength(3);
    expect(await t.withIdentity(ALICE).mutation(api.trading.closePosition, { accountId: acc, positionId: p._id })).toMatchObject({ ok: true });
  });

  it("places all four pending types, which fill later under the same order ID", async () => {
    const { t, place } = await setup();
    const ids: string[] = [];
    for (const [type, price] of [["buy_limit", "2390"], ["sell_limit", "2410"], ["buy_stop", "2415"], ["sell_stop", "2385"]] as const) {
      const r = await place({ type, price });
      expect(r).toMatchObject({ ok: true, kind: "order", type, price: `${price}.00`, margin: null });
      if (r.ok) ids.push(r.orderId);
    }
    expect(await t.run((ctx) => ctx.db.query("orders").collect())).toHaveLength(4);
    await tick(t, "2389.00", "2389.20");
    const open = await t.run((ctx) => ctx.db.query("positions").collect());
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ ticket: ids[0], side: "buy", openPrice: "2389.35" });
    // Expired orders don't fill.
    const r = await place({ type: "buy_limit", price: "2380", expiresAt: WED_NOON + 60_000 });
    expect(r.ok).toBe(true);
    expect(await place({ type: "buy_limit", price: "2380", expiresAt: WED_NOON - 1 })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  });

  it("applies the engine’s checks and changes nothing when it refuses", async () => {
    const { t, place } = await setup();
    const cases: Array<[Partial<Order>, string]> = [
      [{ lots: "0" }, "INVALID_VOLUME"],
      [{ lots: "0.015" }, "INVALID_VOLUME"],
      [{ lots: "abc" }, "INVALID_VOLUME"],
      [{ lots: "51" }, "INVALID_VOLUME"],
      [{ symbol: "NOPE" }, "INVALID_SYMBOL"],
      [{ symbol: "GBPUSD" }, "PRICES_UNAVAILABLE"],
      [{ sl: "2500" }, "INVALID_STOPS"],
      [{ tp: "2300" }, "INVALID_STOPS"],
      [{ sl: "x" }, "INVALID_STOPS"],
      [{ type: "buy_limit" }, "INVALID_PRICE"],
      [{ type: "buy_limit", price: "2450" }, "INVALID_PRICE"],
    ];
    for (const [o, code] of cases) expect(await place(o), JSON.stringify(o)).toMatchObject({ ok: false, code });
    await t.run(async (ctx) => {
      const a = (await ctx.db.query("accounts").collect()).find((x) => x.kind !== "fiat")!;
      await ctx.db.patch(a._id, { balance: "5.00" });
    });
    expect(await place({ lots: "10" })).toMatchObject({ ok: false, code: "NOT_ENOUGH_MONEY" });
    expect(await t.run((ctx) => ctx.db.query("positions").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("orders").collect())).toEqual([]);
    expect((await t.run((ctx) => ctx.db.query("adminAudit").collect())).filter((a) => a.action.startsWith("trade."))).toEqual([]);
  });

  it("sending the same order twice opens it once", async () => {
    const { t, place } = await setup();
    const idempotencyKey = key();
    const a = await place({ idempotencyKey });
    const b = await place({ idempotencyKey });
    expect(b).toEqual(a);
    expect(await t.run((ctx) => ctx.db.query("positions").collect())).toHaveLength(1);
    expect((await t.run((ctx) => ctx.db.query("adminAudit").collect())).filter((x) => x.action === "trade.open")).toHaveLength(1);
  });

  it("refuses accounts that can’t trade, and says why in the account list", async () => {
    const { t, acc, as, place } = await setup();
    const patch = (p: Record<string, unknown>) => t.run((ctx) => ctx.db.patch(acc, p));
    const why = async () => (await as.query(api.admin.trading.accounts, { accountId: acc }))!.accounts.find((a) => a.id === acc)!.blocked;
    expect(await why()).toBeNull();
    for (const [p, undo, text] of [
      [{ status: "BLOCKED" }, { status: "ACTIVE" }, "blocked"],
      [{ archived: true }, { archived: undefined }, "archived"],
      [{ tradingDisabled: true }, { tradingDisabled: undefined }, "switched off"],
    ] as const) {
      await patch(p);
      expect(await why()).toMatch(text);
      const r = await place();
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(text);
      await patch(undo);
    }
    await t.run(async (ctx) => {
      for (const a of await ctx.db.query("accounts").collect()) await ctx.db.patch(a._id, { kycStatus: "none" });
    });
    expect(await why()).toMatch("KYC");
    expect((await place()).ok).toBe(false);
    const fiat = (await t.run((ctx) => ctx.db.query("accounts").collect())).find((a) => a.kind === "fiat")!;
    expect((await place({ accountId: fiat._id })).ok).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("positions").collect())).toEqual([]);
  });

  it("lists every trading account of the client from any of them, and fills on the client’s own spread", async () => {
    const { t, acc, as, place } = await setup();
    const demo = await t.withIdentity(ALICE).mutation(api.accounts.openDemo, {});
    if (!demo.ok) throw new Error(demo.message);
    const fiat = (await t.run((ctx) => ctx.db.query("accounts").collect())).find((a) => a.kind === "fiat")!;
    await as.mutation(api.admin.spreads.setClient, { accountId: acc, rules: [{ symbol: "XAUUSD", mode: "fixed", unit: "points", value: 10 }], reason: "VIP" });
    const list = (await as.query(api.admin.trading.accounts, { accountId: fiat._id }))!;
    expect(list.accounts.map((a) => a.id).sort()).toEqual([acc, demo.id].sort());
    expect(list.spreads.map((s) => s.symbol)).toEqual(["XAUUSD"]);
    expect(await place({ accountId: demo.id as Id<"accounts"> })).toMatchObject({ ok: true, price: "2400.15" });
  });

  it("needs a reason and the trading.execute permission", async () => {
    const { t, acc, place } = await setup();
    await expectCode(place({ reason: " " }), "INVALID");
    for (const role of ["support", "finance", "viewer"] as const) {
      const { as } = await asAdmin(t, role);
      await expectCode(as.query(api.admin.trading.accounts, { accountId: acc }), "FORBIDDEN");
      await expectCode(
        as.mutation(api.admin.trading.placeOrder, { accountId: acc, symbol: "XAUUSD", type: "buy", lots: "0.1", price: null, sl: null, tp: null, expiresAt: null, expectedPrice: null, idempotencyKey: key(), reason: "x reason" }),
        "FORBIDDEN",
      );
    }
    expect(await t.run((ctx) => ctx.db.query("positions").collect())).toEqual([]);
  });
});
