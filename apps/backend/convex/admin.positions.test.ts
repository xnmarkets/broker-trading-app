/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dec } from "@protrade/shared";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ALICE, asAdmin, claim, expectCode, key, pinMarketOpen, seedBoard, stubAdminEnv, type T } from "../test/admin";
import { addPayoutAccount, setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

const account = (t: T, id: Id<"accounts">) => t.run(async (ctx) => (await ctx.db.get(id))!);

async function openBuy(t: T, acc: Id<"accounts">, lots = "1") {
  const res = await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots, idempotencyKey: key() });
  expect(res.ok).toBe(true);
  const p = (res as { position: { id: string; ticket: string } }).position;
  return { id: p.id as Id<"positions">, ticket: p.ticket };
}

describe("position management (full control)", () => {
  beforeEach(() => {
    stubAdminEnv();
    pinMarketOpen();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("only Master Admin roles reach the sensitive controls", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc);
    const { as: support } = await asAdmin(t, "support");
    await expectCode(support.mutation(api.admin.positions.partialClose, { positionId: pos.id, lots: "0.5", reason: "Client request" }), "FORBIDDEN");
    await expectCode(support.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "entry_price", value: "1.09000", reason: "Bad fill" }), "FORBIDDEN");
    await expectCode(support.mutation(api.admin.positions.setAccountTrading, { accountId: acc, enabled: false, reason: "Risk review" }), "FORBIDDEN");
  });

  it("flip side works only on Demo accounts and flips the running P/L", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const live = await claim(t);
    const livePos = await openBuy(t, live);
    const demoRes = await t.withIdentity(ALICE).mutation(api.accounts.openDemo, {});
    if (!demoRes.ok) throw new Error(demoRes.message);
    const demo = demoRes.id as Id<"accounts">;
    const pos = await openBuy(t, demo, "1");
    // Price moves up: the demo buy is about +$100.
    await seedBoard(t, { EURUSD: ["1.10110", "1.10120"] });
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.positions.flipSide, { positionId: livePos.id, reason: "Demo" }), "FORBIDDEN");
    expect(await as.mutation(api.admin.positions.flipSide, { positionId: pos.id, reason: "Class demo" })).toEqual({ ticket: pos.ticket, side: "sell" });
    const p = await t.run(async (ctx) => (await ctx.db.get(pos.id))!);
    expect(p).toMatchObject({ side: "sell", openPrice: "1.10010", lots: "1.00", sl: null, tp: null });
    // The live position is untouched.
    expect((await t.run(async (ctx) => (await ctx.db.get(livePos.id))!)).side).toBe("buy");
    // On a test server that opted in, live accounts can be flipped too.
    vi.stubEnv("FLIP_SIDE_TEST_SERVER", "true");
    expect(await as.mutation(api.admin.positions.flipSide, { positionId: livePos.id, reason: "Class demo" })).toEqual({ ticket: livePos.ticket, side: "sell" });
    vi.unstubAllEnvs();
    stubAdminEnv();
    // As a buy it would close at the bid for +$100; as a sell from 1.10010 it closes at the ask 1.10120: −$110.
    const closed = await as.mutation(api.admin.positions.emergencyClose, { positionId: pos.id, reason: "Class demo" });
    expect(closed).toMatchObject({ closePrice: "1.10120", profit: "-110.00" });
  });

  it("partially closes, keeping the rest open under the same ticket", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc, "1");
    await seedBoard(t, { EURUSD: ["1.10110", "1.10120"] });
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.positions.partialClose, { positionId: pos.id, lots: "0.995", reason: "Client request" }), "INVALID");
    const res = await as.mutation(api.admin.positions.partialClose, { positionId: pos.id, lots: "0.4", reason: "Client request" });
    expect(res.remaining).toBe("0.60");
    expect(res.closePrice).toBe("1.10110");
    expect(res.profit).toBe("40.00");
    const p = await t.run(async (ctx) => (await ctx.db.get(pos.id))!);
    expect(p.lots).toBe("0.60");
    expect(p.originalLots).toBe("1.00");
    expect(p.closedLots).toBe("0.40");
    const trades = await t.run(async (ctx) => ctx.db.query("trades").collect());
    expect(trades).toHaveLength(1);
    expect(trades[0]!.partial).toBe(true);
    expect(trades[0]!.positionTicket).toBe(pos.ticket);
    const detail = await as.query(api.admin.positions.get, { ticket: pos.ticket });
    expect(detail?.position?.lots).toBe("0.60");
    expect(detail?.trades).toHaveLength(1);
    expect(detail?.audit.map((a) => a.action)).toContain("position.partial_close");
  });

  it("edits SL/TP with validation and bulk-modifies the eligible positions", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const a = await openBuy(t, acc);
    const b = await openBuy(t, acc);
    const { as } = await asAdmin(t, "admin");
    await expectCode(as.mutation(api.admin.positions.modifyStops, { positionId: a.id, sl: "1.20000", tp: null, reason: "Client asked" }), "INVALID");
    const r = await as.mutation(api.admin.positions.modifyStops, { positionId: a.id, sl: "1.09000", tp: "1.12000", reason: "Client asked" });
    expect(r).toEqual({ sl: "1.09000", tp: "1.12000" });
    const bulk = await as.mutation(api.admin.positions.bulkModifyStops, { positionIds: [a.id, b.id], tp: "1.13000", reason: "Desk instruction" });
    expect(bulk.every((x) => x.ok)).toBe(true);
    const rows = await t.run(async (ctx) => ctx.db.query("positions").collect());
    expect(rows.map((x) => x.tp)).toEqual(["1.13000", "1.13000"]);
    expect(rows.find((x) => x._id === a.id)!.sl).toBe("1.09000");
  });

  it("reverses the same position in place, keeping ticket, entry and open time", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc, "0.5");
    const before = await t.run(async (ctx) => ctx.db.get(pos.id));
    const { as } = await asAdmin(t, "owner");
    const res = await as.mutation(api.admin.positions.reverse, { positionId: pos.id });
    expect(res).toEqual({ ticket: pos.ticket, side: "sell", openPrice: before!.openPrice });
    const rows = await t.run(async (ctx) => ctx.db.query("positions").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]!._id).toBe(pos.id);
    expect(rows[0]!.side).toBe("sell");
    expect(rows[0]!.lots).toBe("0.50");
    expect(rows[0]!.openPrice).toBe(before!.openPrice);
    expect(rows[0]!.openedAt).toBe(before!.openedAt);
    // Nothing was closed.
    expect(await t.run(async (ctx) => ctx.db.query("trades").first())).toBeNull();
  });

  it("disabling trading blocks new orders but not closing", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc);
    const { as } = await asAdmin(t, "admin");
    await as.mutation(api.admin.positions.setAccountTrading, { accountId: acc, enabled: false, reason: "Risk review" });
    const alice = t.withIdentity(ALICE);
    const res = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "1", idempotencyKey: key() });
    expect(res.ok).toBe(false);
    expect((res as { code: string }).code).toBe("TRADING_DISABLED");
    const closed = await alice.mutation(api.trading.closePosition, { accountId: acc, positionId: pos.id });
    expect(closed.ok).toBe(true);
    await as.mutation(api.admin.positions.setAccountTrading, { accountId: acc, enabled: true, reason: "Review done" });
    expect((await account(t, acc)).tradingDisabled).toBeUndefined();
  });

  it("entry-price corrections need a second admin and keep the original fill", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc);
    const { as: requester } = await asAdmin(t, "admin", "1");
    const { as: approver } = await asAdmin(t, "admin", "2");
    const id = await requester.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "entry_price", value: "1.10005", reason: "Off-market fill" });
    // Nothing changes until it's approved.
    expect((await t.run(async (ctx) => ctx.db.get(pos.id)))!.openPrice).toBe("1.10010");
    await expectCode(requester.mutation(api.admin.positions.approveCorrection, { id }), "FORBIDDEN");
    const res = await approver.mutation(api.admin.positions.approveCorrection, { id });
    expect(res.status).toBe("applied");
    const p = (await t.run(async (ctx) => ctx.db.get(pos.id)))!;
    expect(p.openPrice).toBe("1.10005");
    expect(p.originalOpenPrice).toBe("1.10010");
    const exec = await t.run(async (ctx) => ctx.db.query("executions").withIndex("by_ticket", (q) => q.eq("ticket", pos.ticket)).first());
    expect(exec?.price).toBe("1.10010");
    await expectCode(approver.mutation(api.admin.positions.approveCorrection, { id }), "INVALID");
  });

  it("volume corrections re-check margin and adjust the commission", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc, "1");
    const { as } = await asAdmin(t, "owner");
    const id = await as.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "volume", value: "0.5", reason: "Booked double" });
    // An Owner may approve their own request (recorded as self-approved).
    const res = await as.mutation(api.admin.positions.approveCorrection, { id });
    expect(res.status).toBe("applied");
    const p = (await t.run(async (ctx) => ctx.db.get(pos.id)))!;
    expect(p.lots).toBe("0.50");
    expect(p.originalLots).toBe("1.00");
    const huge = await as.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "volume", value: "50", reason: "Test" });
    const r2 = await as.mutation(api.admin.positions.approveCorrection, { id: huge });
    expect(r2.status).toBe("failed");
    expect((await t.run(async (ctx) => ctx.db.get(pos.id)))!.lots).toBe("0.50");
  });

  it("posts swap / commission / P&L adjustments to the ledger with a reference", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc);
    const { as: a } = await asAdmin(t, "admin", "1");
    const { as: b } = await asAdmin(t, "admin", "2");
    await expectCode(a.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "swap", value: "5", reason: "Swap overcharged" }), "INVALID");
    const before = (await account(t, acc)).balance;
    const id = await a.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "swap", value: "5", reason: "Swap overcharged", reference: "LP-2026-11" });
    await expectCode(a.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "swap", value: "3", reason: "Again", reference: "X1" }), "INVALID");
    await b.mutation(api.admin.positions.approveCorrection, { id });
    expect((await account(t, acc)).balance).toBe(dec(before).plus(5).toFixed(2));
    const row = await t.run(async (ctx) => ctx.db.query("ledger").order("desc").first());
    expect(row?.type).toBe("ADMIN_ADJUSTMENT");
    expect(row?.refId).toBe(pos.ticket);
    expect(row?.note).toContain("LP-2026-11");
    const rej = await a.mutation(api.admin.positions.requestCorrection, { ticket: pos.ticket, kind: "pnl", value: "-2", reason: "Test", reference: "R1" });
    await b.mutation(api.admin.positions.rejectCorrection, { id: rej, note: "Not justified" });
    expect((await account(t, acc)).balance).toBe(dec(before).plus(5).toFixed(2));
  });

  it("lists open, closed and pending rows with client details", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const pos = await openBuy(t, acc);
    await openBuy(t, acc);
    const { as } = await asAdmin(t, "viewer");
    await expectCode(as.mutation(api.admin.positions.modifyStops, { positionId: pos.id, sl: null, tp: null, reason: "No" }), "FORBIDDEN");
    const { as: admin } = await asAdmin(t, "admin");
    await admin.mutation(api.admin.users.forceClose, { accountId: acc, positionId: pos.id, reason: "Test close" });
    const number = (await account(t, acc)).number;
    const open = await as.query(api.admin.positions.list, { paginationOpts: { numItems: 10, cursor: null }, status: "open", account: number });
    expect(open.page).toHaveLength(1);
    expect(open.page[0]!.clientId).toBeTruthy();
    const closed = await as.query(api.admin.positions.list, { paginationOpts: { numItems: 10, cursor: null }, status: "closed", side: "buy" });
    expect(closed.page.map((r) => r.ticket)).toEqual([pos.ticket]);
    const exposure = await as.query(api.admin.positions.clientExposure, {});
    expect(exposure).toHaveLength(1);
    expect(exposure[0]!.buyLots).toBe("1.00");
  });

  it("withdrawals record the rupee value at the admin-set withdrawal rate", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await claim(t);
    const { as } = await asAdmin(t, "owner");
    await as.mutation(api.admin.payments.setDepositRate, { inrPerUsd: "93" });
    expect((await t.query(api.billing.depositInfo, {})).withdrawInrPerUsd).toBe("93");
    await as.mutation(api.admin.payments.setWithdrawRate, { inrPerUsd: "95" });
    const info = await t.query(api.billing.depositInfo, {});
    expect(info.inrPerUsd).toBe("93");
    expect(info.withdrawInrPerUsd).toBe("95");
    const payoutAccountId = await addPayoutAccount(t.withIdentity(ALICE));
    // Below the $50 minimum: refused.
    expect(await t.withIdentity(ALICE).mutation(api.accounts.withdraw, { accountId: acc, amount: "49.99", payoutAccountId })).toMatchObject({ ok: false, message: "The minimum withdrawal is $50." });
    const res = await t.withIdentity(ALICE).mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId });
    expect(res.ok).toBe(true);
    const row = await t.run(async (ctx) => ctx.db.query("ledger").order("desc").first());
    expect(row?.type).toBe("WITHDRAWAL");
    expect(row?.note).toBe("Withdrawal to SBIN A/c ••9012 · ₹4750.00 at ₹95 = $1");
  });
});
