/// <reference types="vite/client" />
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALICE, asAdmin, claim, expectCode, pinMarketOpen, seedBoard, stubAdminEnv } from "../test/admin";
import { addPayoutAccount, setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

beforeEach(() => {
  stubAdminEnv();
  pinMarketOpen();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type T = ReturnType<typeof setupTest>;
/** The admin alert emails scheduled so far. */
const alerts = (t: T) =>
  t.run(async (ctx) => {
    const jobs = await ctx.db.system.query("_scheduled_functions").collect();
    return jobs.filter((j) => j.name.includes("sendToAdmin")).map((j) => j.args[0] as { to: string; subject: string; lines: string[] });
  });

it("emails the admin address for each withdrawal request, until turned off", async () => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  const t = setupTest(modules);
  await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
  const accountId = await claim(t);
  const alice = t.withIdentity(ALICE);
  const { as } = await asAdmin(t, "admin");
  const payoutAccountId = await addPayoutAccount(alice);
  const withdraw = async () => expect(await alice.mutation(api.accounts.withdraw, { accountId, amount: "50", payoutAccountId })).toEqual({ ok: true });

  // A refused request sends nothing.
  expect((await alice.mutation(api.accounts.withdraw, { accountId, amount: "99999999", payoutAccountId })).ok).toBe(false);
  expect(await alerts(t)).toHaveLength(0);

  await withdraw();
  const first = await alerts(t);
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ to: "xnmarkets@gmail.com", subject: "New withdrawal request: $50.00" });
  // The full account number stays in the admin panel.
  expect(first[0]!.lines.join(" ")).toContain("••9012");
  expect(first[0]!.lines.join(" ")).not.toContain("123456789012");

  await as.mutation(api.admin.withdrawals.setAlertEmail, { email: " ops@example.com " });
  // Saving App settings must keep it.
  const cfg = await as.query(api.admin.content.config, {});
  await as.mutation(api.admin.content.saveConfig, { config: { ...cfg, couponsEnabled: true } });
  expect(await as.query(api.admin.withdrawals.alertEmail, {})).toEqual({ email: "ops@example.com" });
  await withdraw();
  expect((await alerts(t)).map((a) => a.to).sort()).toEqual(["ops@example.com", "xnmarkets@gmail.com"]);

  await as.mutation(api.admin.withdrawals.setAlertEmail, { email: null });
  expect(await as.query(api.admin.withdrawals.alertEmail, {})).toEqual({ email: null });
  await withdraw();
  expect(await alerts(t)).toHaveLength(2);
});

it("only admins who manage settings can change the address, and it must be one email", async () => {
  const t = setupTest(modules);
  const { as: finance } = await asAdmin(t, "finance");
  expect(await finance.query(api.admin.withdrawals.alertEmail, {})).toEqual({ email: "xnmarkets@gmail.com" });
  await expectCode(finance.mutation(api.admin.withdrawals.setAlertEmail, { email: "a@example.com" }), "FORBIDDEN");
  const { as } = await asAdmin(t, "admin");
  for (const email of ["", "nope", "a@example.com, b@example.com"]) await expectCode(as.mutation(api.admin.withdrawals.setAlertEmail, { email }), "INVALID");
});
