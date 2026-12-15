/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ROLES, can, type Permission, type Role } from "./admin/permissions";
import { ALICE, BOB, adminIdentity, asAdmin, claim, errorCode, stubAdminEnv, symbolSettings, type As, type T } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

type Fixture = { account: Id<"accounts">; payment: Id<"payments">; ticket: Id<"supportTickets">; alert: Id<"alerts">; target: Id<"admins">; group: Id<"spreadGroups">; change: Id<"spreadChanges"> };

/** Data every case can point at. */
async function fixture(t: T): Promise<Fixture> {
  const account = await claim(t, ALICE);
  await claim(t, BOB);
  return await t.run(async (ctx) => {
    const payment = await ctx.db.insert("payments", {
      accountId: account,
      plan: "month",
      amount: 19_900,
      currency: "INR",
      orderId: "order_fixture",
      status: "paid",
      paymentId: "pay_fixture",
      method: "upi",
      paidAt: Date.now(),
      days: 30,
    });
    const now = Date.now();
    const ticket = await ctx.db.insert("supportTickets", {
      accountId: account,
      category: "pro",
      subject: "Help",
      status: "open",
      assigneeId: null,
      priority: "normal",
      createdAt: now,
      updatedAt: now,
      firstResponseAt: null,
      awaitingAdmin: true,
    });
    const alert = await ctx.db.insert("alerts", { kind: "refund_failed", message: "x", refType: "payment", refId: payment, resolvedAt: null, resolvedBy: null });
    const target = await ctx.db.insert("admins", { email: "other@protrade.test", name: "Other", role: "viewer", active: true, invitedBy: null, createdAt: now, lastSeenAt: null });
    const group = await ctx.db.insert("spreadGroups", { name: "Fixture", nameKey: "fixture", rules: [], updatedAt: now });
    const change = await ctx.db.insert("spreadChanges", {
      scope: "global",
      target: "all",
      label: "All clients",
      before: { scope: "global", enabled: false, rule: null },
      after: { scope: "global", enabled: true, rule: null },
      adminId: target,
      adminEmail: "other@protrade.test",
      reason: "fixture",
      restoredFrom: null,
    });
    return { account, payment, ticket, alert, target, group, change };
  });
}

const page = { paginationOpts: { numItems: 10, cursor: null } };

/** Every admin entry point, the permission it needs, and a call with valid arguments. */
const CASES: Array<[string, Permission, (as: As, f: Fixture) => Promise<unknown>]> = [
  ["users.list", "dashboard.view", (as) => as.query(api.admin.users.list, page)],
  ["users.get", "dashboard.view", (as, f) => as.query(api.admin.users.get, { accountId: f.account })],
  ["users.trades", "dashboard.view", (as, f) => as.query(api.admin.users.trades, { accountId: f.account, ...page })],
  ["users.timeline", "dashboard.view", (as, f) => as.query(api.admin.users.timeline, { accountId: f.account })],
  ["users.paymentsOf", "payments.view", (as, f) => as.query(api.admin.users.paymentsOf, { accountId: f.account })],
  ["users.revealPhone", "users.revealPhone", (as, f) => as.mutation(api.admin.users.revealPhone, { accountId: f.account })],
  ["users.addNote", "users.notes", (as, f) => as.mutation(api.admin.users.addNote, { accountId: f.account, body: "note" })],
  ["users.setTags", "users.notes", (as, f) => as.mutation(api.admin.users.setTags, { accountId: f.account, tags: ["vip"] })],
  ["users.block", "users.block", (as, f) => as.mutation(api.admin.users.block, { accountId: f.account, reason: "testing" })],
  ["users.signOutEverywhere", "users.block", (as, f) => as.mutation(api.admin.users.signOutEverywhere, { accountId: f.account, reason: "testing" })],
  ["users.setLeverage", "users.trading", (as, f) => as.mutation(api.admin.users.setLeverage, { accountId: f.account, leverage: 50, reason: "testing" })],
  ["users.adjustBalance", "users.balance", (as, f) => as.mutation(api.admin.users.adjustBalance, { accountId: f.account, amount: "10", reason: "testing" })],
  ["users.grantPro", "users.pro", (as, f) => as.mutation(api.admin.users.grantPro, { accountId: f.account, days: 3, reason: "testing" })],
  ["users.sendMessage", "messages.send", (as, f) => as.mutation(api.admin.users.sendMessage, { accountId: f.account, title: "Hello", body: "World" })],
  ["users.erase", "users.erase", (as, f) => as.mutation(api.admin.users.erase, { accountId: f.account, confirmNumber: "0", reason: "testing" })],
  ["payments.list", "payments.view", (as) => as.query(api.admin.payments.list, page)],
  ["payments.get", "payments.view", (as, f) => as.query(api.admin.payments.get, { paymentId: f.payment })],
  ["payments.upiQueue", "payments.view", (as) => as.query(api.admin.payments.upiQueue, { view: "review" })],
  ["payments.resolveAlert", "payments.refund", (as, f) => as.mutation(api.admin.payments.resolveAlert, { alertId: f.alert })],
  ["payments.refund", "payments.refund", (as, f) => as.mutation(api.admin.payments.refund, { paymentId: f.payment, amount: 100, reason: "testing", proAction: "keep", idempotencyKey: "perm-test-key" })],
  ["plans.list", "payments.view", (as) => as.query(api.admin.plans.list, {})],
  ["plans.savePlan", "plans.edit", (as) => as.mutation(api.admin.plans.savePlan, { plan: { code: "month", name: "Pro · 1 month", durationDays: 30, priceInr: 19_900, active: true, sortOrder: 1, badge: null, featureBullets: [] } })],
  ["markets.symbols", "dashboard.view", (as) => as.query(api.admin.markets.symbols, {})],
  ["markets.updateSymbol", "markets.manage", (as) => as.mutation(api.admin.markets.updateSymbol, { symbol: "XAUUSD", tradingPaused: false, settings: symbolSettings("XAUUSD"), note: null, reason: "testing" })],
  ["markets.outagePreview", "markets.manage", (as) => as.query(api.admin.markets.outagePreview, {})],
  ["markets.closeAllAtLastPrice", "markets.manage", (as) => as.mutation(api.admin.markets.closeAllAtLastPrice, { symbol: "XAUUSD", reason: "testing" })],
  ["trading.accounts", "trading.execute", (as, f) => as.query(api.admin.trading.accounts, { accountId: f.account })],
  ["trading.placeOrder", "trading.execute", (as, f) => as.mutation(api.admin.trading.placeOrder, { accountId: f.account, symbol: "XAUUSD", type: "buy", lots: "0.1", price: null, sl: null, tp: null, expiresAt: null, expectedPrice: null, idempotencyKey: "perm-test-key", reason: "testing" })],
  ["spreads.global", "dashboard.view", (as) => as.query(api.admin.spreads.global, {})],
  ["spreads.groups", "dashboard.view", (as) => as.query(api.admin.spreads.groups, {})],
  ["spreads.clients", "dashboard.view", (as) => as.query(api.admin.spreads.clients, page)],
  ["spreads.client", "dashboard.view", (as, f) => as.query(api.admin.spreads.client, { accountId: f.account })],
  ["spreads.effective", "dashboard.view", (as, f) => as.query(api.admin.spreads.effective, { accountId: f.account, accountType: "standard" })],
  ["spreads.history", "dashboard.view", (as) => as.query(api.admin.spreads.history, page)],
  ["spreads.setGlobal", "spreads.manage", (as) => as.mutation(api.admin.spreads.setGlobal, { enabled: true, rule: { symbol: null, mode: "floating", unit: "points", value: 1 }, reason: "testing" })],
  ["spreads.setSymbol", "spreads.manage", (as) => as.mutation(api.admin.spreads.setSymbol, { symbol: "XAUUSD", spreadType: "floating", standard: 31, zero: 0, raw: 0, minSpreadPoints: 0, maxSpreadPoints: 500, rule: null, reason: "testing" })],
  ["spreads.saveGroup", "spreads.manage", (as) => as.mutation(api.admin.spreads.saveGroup, { groupId: null, name: "VIP", rules: [], reason: "testing" })],
  ["spreads.deleteGroup", "spreads.manage", (as, f) => as.mutation(api.admin.spreads.deleteGroup, { groupId: f.group, reason: "testing" })],
  ["spreads.setClient", "spreads.manage", (as, f) => as.mutation(api.admin.spreads.setClient, { accountId: f.account, groupId: f.group, reason: "testing" })],
  ["spreads.restore", "spreads.manage", (as, f) => as.mutation(api.admin.spreads.restore, { changeId: f.change, reason: "testing" })],
  ["messages.broadcasts", "messages.send", (as) => as.query(api.admin.messages.broadcasts, page)],
  ["messages.createBroadcast", "messages.broadcast", (as) => as.mutation(api.admin.messages.createBroadcast, { title: "Hi", body: "Everyone", route: null, segment: { kind: "all" } })],
  ["support.tickets", "support.inbox", (as) => as.query(api.admin.support.tickets, page)],
  ["support.reply", "support.inbox", (as, f) => as.mutation(api.admin.support.reply, { ticketId: f.ticket, body: "On it" })],
  ["content.config", "dashboard.view", (as) => as.query(api.admin.content.config, {})],
  ["content.publishLegal", "settings.manage", (as) => as.mutation(api.admin.content.publishLegal, { type: "privacy", title: "Privacy", bodyMarkdown: "We keep your phone number safe and private." })],
  ["admins.list", "admins.manage", (as) => as.query(api.admin.admins.list, {})],
  ["admins.changeRole", "admins.manage", (as, f) => as.mutation(api.admin.admins.changeRole, { adminId: f.target, role: "support" })],
  ["audit.list", "audit.viewOwn", (as) => as.query(api.admin.audit.list, page)],
  ["dashboard.kpis", "dashboard.view", (as) => as.query(api.admin.dashboard.kpis, { from: 0, to: Date.now(), prevFrom: 0, prevTo: 1 })],
  ["dashboard.alerts", "dashboard.view", (as) => as.query(api.admin.dashboard.alerts, {})],
  ["exports.start", "exports", (as) => as.mutation(api.admin.exports.start, { kind: "users" })],
  ["search.search", "dashboard.view", (as) => as.query(api.admin.search.search, { q: "5000" })],
];

describe("admin permissions", () => {
  beforeEach(() => {
    stubAdminEnv();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "rfnd_1", payment_id: "pay_fixture", amount: 100, currency: "INR", status: "processed" }))));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  for (const role of ROLES) {
    it(`enforces the matrix for ${role}`, async () => {
      for (const [name, permission, call] of CASES) {
        const t = setupTest(modules);
        const f = await fixture(t);
        const { as } = await asAdmin(t, role);
        let code: string | undefined;
        try {
          await call(as, f);
        } catch (e) {
          code = errorCode(e) ?? `other: ${(e as Error).message}`;
        }
        if (can(role, permission)) expect(code, `${role} → ${name}`).not.toBe("FORBIDDEN");
        else expect(code, `${role} → ${name}`).toBe("FORBIDDEN");
      }
    });
  }

  it("rejects a mobile user's token and signed-out calls everywhere", async () => {
    const t = setupTest(modules);
    const f = await fixture(t);
    for (const as of [t.withIdentity(ALICE), t as unknown as As]) {
      for (const [name, , call] of CASES) {
        let code: string | undefined;
        try {
          await call(as, f);
        } catch (e) {
          code = errorCode(e);
        }
        expect(code, name).toBe("FORBIDDEN");
      }
    }
  });

  it("rejects an admin-issuer token with no admin row, and deactivated admins", async () => {
    const t = setupTest(modules);
    const f = await fixture(t);
    const stranger = t.withIdentity(adminIdentity("admin", "-stranger"));
    let code: string | undefined;
    try {
      await stranger.query(api.admin.users.get, { accountId: f.account });
    } catch (e) {
      code = errorCode(e);
    }
    expect(code).toBe("FORBIDDEN");
    const { as, id } = await asAdmin(t, "owner", "-gone");
    await t.run(async (ctx) => ctx.db.patch(id, { active: false }));
    code = undefined;
    try {
      await as.query(api.admin.users.get, { accountId: f.account });
    } catch (e) {
      code = errorCode(e);
    }
    expect(code).toBe("FORBIDDEN");
  });

  it("never lets an admin token open a trading account", async () => {
    const t = setupTest(modules);
    const { as } = await asAdmin(t, "owner");
    await expect(as.mutation(api.accounts.claim, {})).rejects.toThrow(/Admin accounts/);
  });

  it("bootstraps the first owner exactly once", async () => {
    const t = setupTest(modules);
    await t.mutation(internal.admin.bootstrap.createOwner, { email: "Owner@Example.com" });
    await expect(t.mutation(internal.admin.bootstrap.createOwner, { email: "two@example.com" })).rejects.toThrow(/already exists/);
    const owner = await t.run(async (ctx) => ctx.db.query("admins").first());
    expect(owner).toMatchObject({ email: "owner@example.com", role: "owner", active: true });
  });

  it("links an invited admin on first sign-in by verified email", async () => {
    const t = setupTest(modules);
    await t.mutation(internal.admin.bootstrap.createOwner, { email: "owner@protrade.test" });
    const identity = adminIdentity("owner");
    const as = t.withIdentity(identity);
    expect((await as.query(api.admin.me.me, {})).status).toBe("ok");
    await as.mutation(api.admin.me.touch, {});
    const row = await t.run(async (ctx) => ctx.db.query("admins").first());
    expect(row?.tokenIdentifier).toBe(identity.tokenIdentifier);
    expect((await t.withIdentity(ALICE).query(api.admin.me.me, {})).status).toBe("not_admin");
  });
});
