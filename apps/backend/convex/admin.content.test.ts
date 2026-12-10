/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { ALICE, asAdmin, claim, expectCode, stubAdminEnv } from "../test/admin";
import { setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

describe("plans and coupons", () => {
  beforeEach(() => {
    stubAdminEnv();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        return new Response(JSON.stringify({ id: `order_${body.amount}`, amount: body.amount, currency: "INR", status: "created" }));
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("the app reads plans from the table; price changes and coupons apply to new orders", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    expect((await alice.query(api.billing.plans, {})).plans.map((p) => p.id)).toEqual(["month", "year"]);
    const { as } = await asAdmin(t, "finance");
    await as.mutation(api.admin.plans.savePlan, {
      plan: { code: "year", name: "Pro · 12 months", durationDays: 365, priceInr: 129_900, active: true, sortOrder: 2, badge: "Save 45%", featureBullets: ["Everything"] },
      reason: "Festive pricing",
    });
    const plans = (await alice.query(api.billing.plans, {})).plans;
    expect(plans.find((p) => p.id === "year")).toMatchObject({ amount: 129_900, badge: "Save 45%" });
    await as.mutation(api.admin.plans.createCoupon, { code: "fest20", percentOff: 20, amountOff: null, validFrom: null, validTo: null, maxRedemptions: 10, perUserLimit: 1, planCodes: ["year"] });
    const owner = (await asAdmin(t, "owner")).as;
    const cfg = await owner.query(api.admin.content.config, {});
    await owner.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
    expect(await alice.query(api.billing.previewCoupon, { accountId: acc, plan: "month", code: "FEST20" })).toMatchObject({ ok: false });
    expect(await alice.query(api.billing.previewCoupon, { accountId: acc, plan: "year", code: "fest20" })).toMatchObject({ ok: true, amount: 103_920, discount: 25_980 });
    const order = await alice.action(api.billing.createUpiOrder, { accountId: acc, plan: "year", couponCode: "FEST20" });
    expect(order).toMatchObject({ ok: true, amount: 103_920 });
    const row = await t.run(async (ctx) => ctx.db.query("payments").first());
    expect(row).toMatchObject({ plan: "year", amount: 103_920, listAmount: 129_900, days: 365 });
    expect(row?.couponId).toBeDefined();
  });

  it("Pro can be switched off", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const { as } = await asAdmin(t, "admin");
    const cfg = await as.query(api.admin.content.config, {});
    await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, proEnabled: false } });
    const alice = t.withIdentity(ALICE);
    expect((await alice.query(api.billing.plans, {})).enabled).toBe(false);
    expect(await alice.action(api.billing.createUpiOrder, { accountId: acc, plan: "month" })).toMatchObject({ ok: false });
  });
});

describe("support round trip", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => vi.unstubAllEnvs());

  it("a ticket from the app gets an admin reply that reaches the app's inbox and thread", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const created = await alice.mutation(api.support.create, { accountId: acc, category: "pro", subject: "Pro not active", message: "I paid but Pro is locked." });
    expect(created.ok).toBe(true);
    const ticketId = (created as { ticketId: string }).ticketId;
    const { as } = await asAdmin(t, "support");
    const inbox = await as.query(api.admin.support.tickets, { paginationOpts: { numItems: 10, cursor: null }, status: "open" });
    expect(inbox.page[0]).toMatchObject({ subject: "Pro not active", priority: "high", awaitingAdmin: true });
    await as.mutation(api.admin.support.reply, { ticketId: ticketId as never, body: "Fixed: Pro is active now." });
    const thread = await alice.query(api.support.thread, { accountId: acc, ticketId });
    expect(thread?.messages.map((m) => m.from)).toEqual(["user", "admin"]);
    expect(thread?.status).toBe("pending");
    const n = await alice.query(api.accounts.notifications, { accountId: acc });
    expect(n.items[0]).toMatchObject({ kind: "support_reply", route: `/support/${ticketId}` });
    await alice.mutation(api.support.reply, { accountId: acc, ticketId, body: "Thanks!" });
    expect((await alice.query(api.support.mine, { accountId: acc }))[0]?.status).toBe("open");
    // Another user can't read or answer it.
    expect(await t.withIdentity({ ...ALICE, tokenIdentifier: "x|y", subject: "y" }).query(api.support.thread, { accountId: acc, ticketId })).toBeNull();
  });
});

describe("content and app settings", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => vi.unstubAllEnvs());

  it("publishing terms creates a version and asks users to accept it again", async () => {
    const t = setupTest(modules);
    const acc = await claim(t);
    const alice = t.withIdentity(ALICE);
    const first = await alice.query(api.legal.pending, { accountId: acc });
    expect(first?.version).toBe(0);
    await alice.mutation(api.legal.accept, { accountId: acc, version: 0 });
    expect(await alice.query(api.legal.pending, { accountId: acc })).toBeNull();
    const { as } = await asAdmin(t, "admin");
    const v1 = await as.mutation(api.admin.content.publishLegal, { type: "terms", title: "Terms of use", bodyMarkdown: "# Terms\n\nUpdated terms for the simulator. Balances are virtual.", changeNote: "Clarified Pro" });
    expect(v1).toBe(1);
    expect((await alice.query(api.legal.pending, { accountId: acc }))?.version).toBe(1);
    expect((await t.query(api.config.public, {})).legal.terms).toBe(1);
    await alice.mutation(api.legal.accept, { accountId: acc, version: 1 });
    const report = await as.query(api.admin.content.acceptances, { paginationOpts: { numItems: 10, cursor: null }, version: 1 });
    expect(report.page).toHaveLength(1);
  });

  it("the simulator notice can be reworded but never removed", async () => {
    const t = setupTest(modules);
    const { as } = await asAdmin(t, "owner");
    await expectCode(as.mutation(api.admin.content.publishLegal, { type: "simulator_notice", title: "Notice", bodyMarkdown: "Trade real money and win prizes every week with us!" }), "INVALID");
    await as.mutation(api.admin.content.publishLegal, {
      type: "simulator_notice",
      title: "Practice trading only",
      bodyMarkdown: "XN Markets is a simulator. Every balance is virtual and has no monetary value; it can't be withdrawn or exchanged for anything.",
    });
    expect((await t.query(api.config.public, {})).simulatorNotice.title).toBe("Practice trading only");
  });

  it("maintenance mode, minimum version and demo defaults reach the app", async () => {
    const t = setupTest(modules);
    const { as } = await asAdmin(t, "admin");
    const cfg = await as.query(api.admin.content.config, {});
    await expectCode(as.mutation(api.admin.content.saveConfig, { config: { ...cfg, defaultLeverage: 7 } }), "INVALID");
    await as.mutation(api.admin.content.saveConfig, {
      config: { ...cfg, maintenance: { on: true, message: "Back at 10 pm" }, minAppVersion: "1.2.0", demoStartingBalance: "25000", leverageOptions: [50, 100], defaultLeverage: 50 },
    });
    const pub = await t.query(api.config.public, {});
    expect(pub).toMatchObject({ maintenance: { on: true, message: "Back at 10 pm" }, minAppVersion: "1.2.0" });
    const acc = await claim(t);
    // The demo starting balance goes to the demo wallet, not to live ones.
    const demo = await t.withIdentity(ALICE).mutation(api.accounts.openDemo, {});
    if (!demo.ok) throw new Error(demo.message);
    expect((await t.run(async (ctx) => (await ctx.db.get(demo.id as never))!)) as { balance: string }).toMatchObject({ balance: "25000.00" });
    expect(await t.withIdentity(ALICE).mutation(api.accounts.setLeverage, { accountId: acc, leverage: 200 })).toMatchObject({ ok: false });
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").first());
    expect(audit?.action).toBe("config.maintenance_on");
  });
});

describe("exports and seed", () => {
  beforeEach(() => stubAdminEnv());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("writes a CSV to storage, masks phones, and audits the export", async () => {
    vi.useFakeTimers();
    const t = setupTest(modules);
    await claim(t);
    const { as } = await asAdmin(t, "support");
    await expectCode(as.mutation(api.admin.exports.start, { kind: "audit" }), "FORBIDDEN");
    await as.mutation(api.admin.exports.start, { kind: "users" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [job] = await as.query(api.admin.exports.mine, {});
    // One signed-up user is two wallet rows: their fiat cash hub and their first trading wallet.
    expect(job).toMatchObject({ kind: "users", status: "done", rows: 2 });
    const csv = await t.run(async (ctx) => {
      const row = await ctx.db.query("exports").first();
      return await (await ctx.storage.get(row!.fileId!))!.text();
    });
    expect(csv).toContain("+91 98•••••210");
    expect(csv).toContain(",fiat,");
    expect(csv).toContain(",trading,");
    expect(csv).not.toContain(ALICE.phoneNumber);
    const audit = await t.run(async (ctx) => ctx.db.query("adminAudit").first());
    expect(audit?.action).toBe("export.start");
  });

  it("seeds a small demo data set with stats and refuses on prod", async () => {
    const t = setupTest(modules);
    await asAdmin(t, "owner");
    const msg = await t.action(internal.admin.seed.demo, { users: 20 });
    expect(msg).toMatch(/Seeded 20 users/);
    const days = await t.run(async (ctx) => ctx.db.query("dailyStats").take(100));
    expect(days.length).toBeGreaterThan(55);
    expect(days.reduce((s, d) => s + d.signups, 0)).toBe(20);
    expect(await t.action(internal.admin.seed.demo, { users: 20 })).toMatch(/Already seeded/);
    vi.stubEnv("APP_ENV", "prod");
    await expect(setupTest(modules).action(internal.admin.seed.demo, {})).rejects.toThrow(/production/);
  });
});
