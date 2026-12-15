/// <reference types="vite/client" />
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountQuote, dec, withCustomSpread, type AccountType, type SpreadRule } from "@protrade/shared";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ALICE, BOB, WED_NOON, asAdmin, claim, errorCode, expectCode, key, pinMarketOpen, seedBoard, stubAdminEnv, symbolSettings, type As, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");
const reason = "Spread test";

const add = (value: number, symbol: string | null = null, unit: "points" | "pips" = "points"): SpreadRule => ({ symbol, mode: "floating", unit, value });
const fixed = (value: number, symbol: string | null = null): SpreadRule => ({ symbol, mode: "fixed", unit: "points", value });

const tick = (t: T, symbol: string, bid: string, ask: string) =>
  t.mutation(internal.feed.ingest, { runnerId: "test-runner", ticks: [{ symbol, bid, ask, ts: Date.now() }], connected: true });
/** Gold at 2400.00 / 2400.20 (market spread 20), EURUSD at 1.10000 / 1.10002 (2). */
async function market(t: T) {
  await seedBoard(t, {});
  await tick(t, "XAUUSD", "2400.00", "2400.20");
  await tick(t, "EURUSD", "1.10000", "1.10002");
}

const boardSpread = async (t: T, symbol = "XAUUSD", type: AccountType = "standard") => {
  const q = (await t.run((ctx) => ctx.db.query("board").first()))!.quotes[symbol]!;
  const p = type === "standard" ? q : q.tiers![type];
  return points(p, symbol);
};
const points = (q: { bid: string; ask: string }, symbol = "XAUUSD") => dec(q.ask).minus(q.bid).mul(symbol === "XAUUSD" ? 100 : 100_000).toNumber();

const eff = async (as: As, symbol = "XAUUSD", accountId?: Id<"accounts">, accountType: AccountType = "standard") =>
  (await as.query(api.admin.spreads.effective, { accountType, ...(accountId ? { accountId } : {}) })).find((r) => r.symbol === symbol)!;

async function open(t: T, who: typeof ALICE, acc: Id<"accounts">, type: "buy" | "sell" = "buy", lots = "0.1") {
  const res = await t.withIdentity(who).mutation(api.trading.placeOrder, { accountId: acc, symbol: "XAUUSD", type, lots, idempotencyKey: key() });
  if (!res.ok) throw new Error(JSON.stringify(res));
  const { id } = (res as unknown as { position: { id: string } }).position;
  return (await t.run((ctx) => ctx.db.get(id as Id<"positions">)))!;
}

type SymbolArgs = FunctionArgs<typeof api.admin.spreads.setSymbol>;
const gold = (patch: Partial<SymbolArgs> = {}): SymbolArgs => {
  const s = symbolSettings("XAUUSD");
  return {
    symbol: "XAUUSD",
    spreadType: s.spreadType,
    standard: s.pricing.standard.spreadPoints,
    zero: s.pricing.zero.spreadPoints,
    raw: s.pricing.raw.spreadPoints,
    minSpreadPoints: s.minSpreadPoints,
    maxSpreadPoints: s.maxSpreadPoints,
    rule: null,
    reason,
    ...patch,
  };
};

const historyOf = async (as: As) => (await as.query(api.admin.spreads.history, { paginationOpts: { numItems: 50, cursor: null } })).page;

describe("spread control", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  async function setup() {
    const t = setupTest(modules);
    await market(t);
    const alice = await claim(t, ALICE);
    const bob = await claim(t, BOB);
    const { as, id } = await asAdmin(t, "admin");
    return { t, alice, bob, as, adminId: id };
  }

  it("global: increase, decrease, fixed, off and removed, live on the board at once and on the next tick", async () => {
    const { t, as } = await setup();
    const set = (enabled: boolean, rule: SpreadRule | null) => as.mutation(api.admin.spreads.setGlobal, { enabled, rule, reason });
    const base = await t.run((ctx) => ctx.db.query("board").first());
    expect(await boardSpread(t)).toBe(50); // 20 market + 30 Standard

    await set(true, add(10));
    expect(await boardSpread(t)).toBe(60);
    expect(await boardSpread(t, "XAUUSD", "zero")).toBe(30);
    expect(await boardSpread(t, "EURUSD")).toBe(22);
    await tick(t, "XAUUSD", "2401.00", "2401.25");
    expect(await boardSpread(t)).toBe(65);
    await tick(t, "XAUUSD", "2400.00", "2400.20");

    await set(true, { ...add(1.5), unit: "pips" });
    expect(await boardSpread(t)).toBe(65);
    expect(await boardSpread(t, "EURUSD")).toBe(27);

    await set(true, add(-2));
    expect(await boardSpread(t)).toBe(48);

    await set(true, fixed(25));
    expect(await boardSpread(t)).toBe(25);
    expect(await boardSpread(t, "XAUUSD", "raw")).toBe(25);
    await tick(t, "XAUUSD", "2400.00", "2401.00");
    expect(await boardSpread(t)).toBe(25);
    await tick(t, "XAUUSD", "2400.00", "2400.20");

    await set(false, fixed(25));
    expect(await boardSpread(t)).toBe(50);
    expect(await as.query(api.admin.spreads.global, {})).toMatchObject({ enabled: false, rule: fixed(25) });
    expect((await eff(as)).source).toBe("base");

    await set(true, null);
    const after = (await t.run((ctx) => ctx.db.query("board").first()))!;
    expect([after.quotes.XAUUSD!.bid, after.quotes.XAUUSD!.ask, after.quotes.XAUUSD!.tiers]).toEqual([base!.quotes.XAUUSD!.bid, base!.quotes.XAUUSD!.ask, base!.quotes.XAUUSD!.tiers]);
    expect(after.quotes.XAUUSD!.rawBid).toBe("2400.00");
  });

  it("symbol: base, limits and additional spread are independent per symbol and survive the global switch", async () => {
    const { t, as } = await setup();
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(5), reason });
    await as.mutation(api.admin.spreads.setSymbol, gold({ standard: 20, rule: add(10, "XAUUSD") }));
    // 20 market + 20 base + 10 of its own; the all-symbols +5 isn't stacked on top.
    expect(await boardSpread(t)).toBe(50);
    expect(await boardSpread(t, "EURUSD")).toBe(17);
    await as.mutation(api.admin.spreads.setGlobal, { enabled: false, rule: add(5), reason });
    expect(await boardSpread(t)).toBe(50);
    expect(await boardSpread(t, "EURUSD")).toBe(12);
    // Limits hold the live quote.
    await as.mutation(api.admin.spreads.setSymbol, gold({ standard: 20, maxSpreadPoints: 40, rule: add(10, "XAUUSD") }));
    expect(await boardSpread(t)).toBe(40);
    expect((await eff(as)).live).toMatchObject({ marketPoints: 20, basePoints: 40, adjustPoints: 10, finalPoints: 40, held: "max" });
    await as.mutation(api.admin.spreads.setSymbol, gold({ spreadType: "fixed", standard: 22 }));
    expect(await boardSpread(t)).toBe(22);
    // The other settings of the symbol aren't touched.
    const eur = (await as.query(api.admin.markets.symbols, {})).find((s) => s.symbol === "XAUUSD")!;
    expect(eur.effective.maxLot).toBe(eur.base.maxLot);
    expect(eur.effective.newsSpreadPoints).toBe(eur.base.newsSpreadPoints);
  });

  it("priority is client, then group, then global; removing each restores the next one", async () => {
    const { t, as, alice, bob } = await setup();
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(5), reason });
    const vip = await as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: "VIP", rules: [add(2), add(-10, "XAUUSD")], reason });
    expect(await eff(as, "XAUUSD", alice)).toMatchObject({ source: "global", live: { finalPoints: 55 } });

    await as.mutation(api.admin.spreads.setClient, { accountId: alice, groupId: vip, reason });
    expect(await eff(as, "XAUUSD", alice)).toMatchObject({ source: "group", live: { basePoints: 50, adjustPoints: -10, finalPoints: 40 } });

    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [fixed(12, "XAUUSD")], reason });
    expect(await eff(as, "XAUUSD", alice)).toMatchObject({ source: "client", rule: fixed(12, "XAUUSD"), live: { finalPoints: 12 } });
    // Their own rule is for gold only: other symbols stay on the group's.
    expect((await eff(as, "BTCUSD", alice)).source).toBe("group");
    // Nobody else is affected.
    expect(await eff(as, "XAUUSD", bob)).toMatchObject({ source: "global", live: { finalPoints: 55 } });

    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [], reason });
    expect((await eff(as, "XAUUSD", alice)).source).toBe("group");
    await as.mutation(api.admin.spreads.setClient, { accountId: alice, groupId: null, reason });
    expect(await eff(as, "XAUUSD", alice)).toMatchObject({ source: "global", live: { finalPoints: 55 } });
    expect(await t.run((ctx) => ctx.db.query("spreadClients").collect())).toEqual([]);
  });

  it("orders fill, value and close on the client’s spread; others keep theirs; open prices never change", async () => {
    const { t, as, alice, bob } = await setup();
    const before = await open(t, ALICE, alice);
    expect(before.openPrice).toBe("2400.35"); // mid 2400.10 + 25

    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [fixed(10)], reason });
    const p = await open(t, ALICE, alice);
    expect(p.openPrice).toBe("2400.15"); // mid + 5
    expect((await open(t, ALICE, alice, "sell")).openPrice).toBe("2400.05");
    expect((await open(t, BOB, bob)).openPrice).toBe("2400.35");
    const log = await t.run((ctx) => ctx.db.query("executions").collect());
    const fill = log.filter((l) => l.accountId === alice && l.action === "open").at(-1)!;
    expect(fill).toMatchObject({ bid: "2400.05", ask: "2400.15", rawBid: "2400.00", rawAsk: "2400.20", markupPoints: -10 });

    const untouched = (await t.run((ctx) => ctx.db.get(before._id)))!;
    expect(untouched).toMatchObject({ openPrice: before.openPrice, margin: before.margin, commission: before.commission, spreadCost: before.spreadCost });

    // Closing uses the spread of the moment.
    const res = await t.withIdentity(ALICE).mutation(api.trading.closePosition, { accountId: alice, positionId: before._id });
    expect(res).toMatchObject({ ok: true });
    const trade = (await t.run((ctx) => ctx.db.query("trades").collect()))[0]!;
    expect(trade).toMatchObject({ openPrice: "2400.35", closePrice: "2400.05" });

    // Later changes leave the closed trade alone.
    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [fixed(100)], reason });
    expect((await t.run((ctx) => ctx.db.get(trade._id)))!).toEqual(trade);
  });

  it("the app’s own price maths matches the engine for every account type", async () => {
    const { t, as, alice } = await setup();
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(33), reason });
    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [add(7)], reason });
    const app = (await t.withIdentity(ALICE).query(api.accounts.get, { accountId: alice }))!;
    const specs = await t.query(api.market.symbols, {});
    const board = (await t.run((ctx) => ctx.db.query("board").first()))!;
    for (const symbol of ["XAUUSD", "EURUSD"]) {
      const spec = specs.find((s) => s.symbol === symbol)!;
      const custom = app.spreads.find((c) => c.symbol === symbol)!;
      for (const type of ["standard", "zero", "raw"] as const) {
        const want = (await eff(as, symbol, alice, type)).live!;
        expect(accountQuote(board.quotes[symbol]!, type, withCustomSpread(spec as never, custom))).toEqual({ bid: want.bid, ask: want.ask });
      }
    }
  });

  it("stop loss and take profit trigger on the client’s spread only", async () => {
    const { t, as, alice, bob } = await setup();
    const sl = { sl: "2398.00" };
    const a = await open(t, ALICE, alice);
    const b = await open(t, BOB, bob);
    await t.run(async (ctx) => {
      await ctx.db.patch(a._id, sl);
      await ctx.db.patch(b._id, sl);
    });
    // Widened to 480 points: Alice's bid is 2400.10 − 2.40 = 2397.70, under her stop; Bob's isn't.
    await as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [fixed(480, "XAUUSD")], reason });
    await tick(t, "XAUUSD", "2400.00", "2400.20");
    expect(await t.run((ctx) => ctx.db.get(a._id))).toBeNull();
    expect(await t.run((ctx) => ctx.db.get(b._id))).not.toBeNull();
    const trade = (await t.run((ctx) => ctx.db.query("trades").collect()))[0]!;
    expect(trade).toMatchObject({ accountId: alice, reason: "sl", openPrice: a.openPrice });
  });

  it("covers all of a client’s wallets, demo included, and names the fiat wallet, never the login token", async () => {
    const { t, as, alice } = await setup();
    const demo = await t.withIdentity(ALICE).mutation(api.accounts.openDemo, {});
    if (!demo.ok) throw new Error(demo.message);
    await as.mutation(api.admin.spreads.setClient, { accountId: demo.id as Id<"accounts">, rules: [fixed(10)], reason });
    for (const id of [alice, demo.id as Id<"accounts">]) expect((await eff(as, "XAUUSD", id)).live!.finalPoints).toBe(10);
    const c = (await as.query(api.admin.spreads.client, { accountId: alice }))!;
    expect(c.rules).toEqual([fixed(10)]);
    expect(c.wallets.some((w) => w.demo)).toBe(true);
    const all = [c, await as.query(api.admin.spreads.clients, { paginationOpts: { numItems: 10, cursor: null } }), await historyOf(as)];
    expect(JSON.stringify(all)).not.toContain(ALICE.tokenIdentifier);
  });

  it("rejects invalid values, values outside the limits and changes that change nothing", async () => {
    const { t, as, alice } = await setup();
    const global = (rule: SpreadRule | null, enabled = true) => as.mutation(api.admin.spreads.setGlobal, { enabled, rule, reason });
    for (const bad of [add(1.5), fixed(-1), add(NaN), add(Infinity), add(5, "XAUUSD"), fixed(501), add(-31)]) await expectCode(global(bad), "INVALID");
    await expectCode(global(null), "INVALID"); // already the case
    const bads: Array<Partial<SymbolArgs>> = [
      { standard: -1 },
      { standard: 1.5 },
      { minSpreadPoints: 100, maxSpreadPoints: 50 },
      { standard: 501 },
      { rule: add(1, "EURUSD") },
      { rule: add(471, "XAUUSD") },
      { minSpreadPoints: 30, rule: fixed(29, "XAUUSD") },
      { symbol: "NOPE" },
      {},
      { standard: 10, reason: " " },
    ];
    for (const bad of bads) expect(errorCode(await as.mutation(api.admin.spreads.setSymbol, gold(bad)).catch((e) => e)), JSON.stringify(bad)).toBe("INVALID");
    await expectCode(as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [add(1), add(2)], reason }), "INVALID");
    await expectCode(as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [fixed(900, "XAUUSD")], reason }), "INVALID");
    await expectCode(as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [], reason }), "INVALID");
    await expectCode(as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: "V", rules: [], reason }), "INVALID");
    expect(await t.run((ctx) => ctx.db.query("spreadChanges").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("spreadGlobal").collect())).toEqual([]);
    expect(await boardSpread(t)).toBe(50);
  });

  it("the default can always be switched off, even when a symbol’s limits moved past it", async () => {
    const { t, as } = await setup();
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: fixed(60), reason });
    await as.mutation(api.admin.spreads.setSymbol, gold({ maxSpreadPoints: 55 }));
    expect(await boardSpread(t)).toBe(55);
    await as.mutation(api.admin.spreads.setGlobal, { enabled: false, rule: fixed(60), reason });
    expect(await boardSpread(t)).toBe(50);
    await expectCode(as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: fixed(60), reason }), "INVALID");
  });

  it("groups: unique names, a change reaches every member, only empty ones can be deleted", async () => {
    const { as, alice, bob } = await setup();
    const id = await as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: " VIP  clients ", rules: [add(1)], reason });
    await expectCode(as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: "vip clients", rules: [], reason }), "INVALID");
    for (const a of [alice, bob]) await as.mutation(api.admin.spreads.setClient, { accountId: a, groupId: id, reason });
    await as.mutation(api.admin.spreads.saveGroup, { groupId: id, name: "Gold", rules: [add(-20, "XAUUSD")], reason });
    for (const a of [alice, bob]) expect(await eff(as, "XAUUSD", a)).toMatchObject({ source: "group", live: { finalPoints: 30 } });
    expect(await as.query(api.admin.spreads.groups, {})).toMatchObject([{ name: "Gold", clients: 2 }]);
    expect((await as.query(api.admin.spreads.clients, { groupId: id, paginationOpts: { numItems: 10, cursor: null } })).page).toHaveLength(2);
    await expectCode(as.mutation(api.admin.spreads.deleteGroup, { groupId: id, reason }), "INVALID");
    for (const a of [alice, bob]) await as.mutation(api.admin.spreads.setClient, { accountId: a, groupId: null, reason });
    await as.mutation(api.admin.spreads.deleteGroup, { groupId: id, reason });
    expect(await as.query(api.admin.spreads.groups, {})).toEqual([]);
    const last = (await historyOf(as))[0]!;
    await expectCode(as.mutation(api.admin.spreads.restore, { changeId: last.id, reason }), "INVALID");
  });

  it("records who, when, old and new for every change, and restores any of them", async () => {
    const { t, as, alice, adminId } = await setup();
    const vip = await as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: "VIP", rules: [add(1)], reason });
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(10), reason });
    await as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(20), reason });
    await as.mutation(api.admin.spreads.setSymbol, gold({ standard: 40, rule: add(3, "XAUUSD") }));
    await as.mutation(api.admin.spreads.saveGroup, { groupId: vip, name: "VIP 2", rules: [add(2)], reason });
    await as.mutation(api.admin.spreads.setClient, { accountId: alice, groupId: vip, rules: [fixed(9)], reason });

    const h = await historyOf(as);
    expect(h.map((c) => c.scope)).toEqual(["client", "group", "symbol", "global", "global", "group"]);
    expect(Math.floor(h[3]!.at)).toBe(WED_NOON);
    expect(h[3]).toMatchObject({ adminId, adminEmail: "admin@protrade.test", reason, before: { rule: add(10) }, after: { rule: add(20) }, restored: false });
    const audit = await t.run((ctx) => ctx.db.query("adminAudit").collect());
    expect(audit.filter((a) => a.action.startsWith("spread."))).toHaveLength(6);

    const restore = (i: number) => as.mutation(api.admin.spreads.restore, { changeId: h[i]!.id, reason: "Roll back" });
    await restore(3);
    expect((await as.query(api.admin.spreads.global, {})).rule).toEqual(add(10));
    expect(await boardSpread(t, "EURUSD")).toBe(22);
    await restore(2);
    expect(await boardSpread(t)).toBe(60); // back to 30 base + the all-symbols 10
    expect((await as.query(api.admin.spreads.global, {})).symbolRules).toEqual([]);
    await restore(1);
    expect(await as.query(api.admin.spreads.groups, {})).toMatchObject([{ name: "VIP", rules: [add(1)] }]);
    await restore(0);
    expect((await eff(as, "XAUUSD", alice)).source).toBe("global");
    await expectCode(restore(0), "INVALID"); // already restored
    await expectCode(restore(5), "INVALID"); // the group's creation

    const now = await historyOf(as);
    expect(now).toHaveLength(10);
    expect(now[0]).toMatchObject({ restored: true, reason: "Roll back", before: { rules: [fixed(9)] }, after: { rules: [] } });
    const one = await as.query(api.admin.spreads.history, { scope: "symbol", target: "XAUUSD", paginationOpts: { numItems: 5, cursor: null } });
    expect(one.page).toHaveLength(2);
    const clientOnly = await as.query(api.admin.spreads.history, { scope: "client", paginationOpts: { numItems: 5, cursor: null } });
    expect(clientOnly.page).toHaveLength(2);
    // Saving what's already saved is refused, at every level.
    await expectCode(as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(10), reason }), "INVALID");
    await expectCode(as.mutation(api.admin.spreads.saveGroup, { groupId: vip, name: "VIP", rules: [add(1)], reason }), "INVALID");
  });

  it("a spread edit in Markets & risk is live at once and lands in the history", async () => {
    const { t, as } = await setup();
    const edit = (patch: Parameters<typeof symbolSettings>[1]) =>
      as.mutation(api.admin.markets.updateSymbol, { symbol: "XAUUSD", tradingPaused: false, note: null, settings: symbolSettings("XAUUSD", patch), reason });
    await edit({ maxLot: "20" });
    expect(await historyOf(as)).toHaveLength(0);
    await edit({ maxLot: "20", minSpreadPoints: 70 });
    expect(await boardSpread(t)).toBe(70);
    const [c] = await historyOf(as);
    await as.mutation(api.admin.spreads.restore, { changeId: c!.id, reason });
    expect(await boardSpread(t)).toBe(50);
    expect((await as.query(api.admin.markets.symbols, {})).find((s) => s.symbol === "XAUUSD")!.effective.maxLot).toBe("20");
  });

  it("only owner and admin can change spreads; every role can look", async () => {
    const { t, alice } = await setup();
    for (const role of ["support", "finance", "viewer"] as const) {
      const { as } = await asAdmin(t, role);
      await expectCode(as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(1), reason }), "FORBIDDEN");
      await expectCode(as.mutation(api.admin.spreads.setClient, { accountId: alice, rules: [add(1)], reason }), "FORBIDDEN");
      expect((await eff(as)).live!.finalPoints).toBe(50);
    }
    const { as: owner } = await asAdmin(t, "owner");
    await owner.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: add(1), reason });
    expect(await boardSpread(t)).toBe(51);
  });
});
