/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ALICE, BOB, asAdmin, expectCode, key, pinMarketOpen, seedBoard, stubAdminEnv, type T } from "../test/admin";
import { addPayoutAccount, fund, setupTest } from "../test/setup";

const modules = import.meta.glob("./**/*.*s");

const DETAILS = {
  fullName: "Asha Verma",
  phone: "+919876543210",
  dateOfBirth: "1994-03-12",
  gender: "female",
  nationality: "India",
  country: "India",
  employmentStatus: "employed",
  occupation: "it_software",
  sourceOfFunds: "salary",
  annualIncome: "10k_25k",
  idType: "aadhaar" as const,
};

/** A fresh (not KYC-approved) account for Alice. */
const newAccount = async (t: T, who = ALICE) => {
  const id = (await t.withIdentity(who).mutation(api.accounts.claim, {})).id;
  await fund(t, id);
  return id;
};

/** convex-test's storage doesn't record the upload's Content-Type (real Convex does), so set it here. */
const store = (t: T, type = "image/jpeg", bytes = 1024) =>
  t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([new Uint8Array(bytes)], { type }));
    await (ctx.db as unknown as { patch: (id: string, v: object) => Promise<void> }).patch(id, { contentType: type });
    return id;
  });

async function files(t: T) {
  return { idFront: await store(t), idBack: await store(t) };
}

async function submit(t: T, accountId: string, patch: Partial<typeof DETAILS> = {}, who = ALICE) {
  return await t.withIdentity(who).mutation(api.kyc.submit, { accountId, details: { ...DETAILS, ...patch }, ...(await files(t)), confirmed: true });
}

const pendingId = (t: T) => t.run(async (ctx) => (await ctx.db.query("kycSubmissions").order("desc").first())!._id);

beforeEach(() => {
  stubAdminEnv();
  pinMarketOpen();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("KYC gate", () => {
  it("blocks opening trades and deposits until approved, but never closing", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await newAccount(t);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() })).toMatchObject({
      ok: false,
      code: "KYC_REQUIRED",
    });
    expect(await alice.action(api.billing.createUpiDepositOrder, { accountId: acc, amount: "1000" })).toEqual({
      ok: false,
      message: "Verify your identity (KYC) before you deposit.",
    });
    // Withdrawing is never blocked.
    const payoutAccountId = await addPayoutAccount(alice);
    expect(await alice.mutation(api.accounts.withdraw, { accountId: acc, amount: "50", payoutAccountId })).toEqual({ ok: true });
  });

  it("lets everyone trade when the admin switches the requirement off", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await newAccount(t);
    const owner = await asAdmin(t, "owner");
    const cfg = await owner.as.query(api.admin.content.config, {});
    expect(cfg.kycRequired).toBe(true);
    await owner.as.mutation(api.admin.content.saveConfig, { config: { ...cfg, kycRequired: false } });
    const res = await t.withIdentity(ALICE).mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() });
    expect(res.ok).toBe(true);
    expect(await t.withIdentity(ALICE).query(api.kyc.status, { accountId: acc })).toMatchObject({ status: "none", required: false });
  });
});

describe("KYC submission and review", () => {
  it("goes pending → approved, notifies the user and unlocks trading", async () => {
    const t = setupTest(modules);
    await seedBoard(t, { EURUSD: ["1.10000", "1.10010"] });
    const acc = await newAccount(t);
    const alice = t.withIdentity(ALICE);
    expect(await alice.mutation(api.kyc.generateUploadUrl, { accountId: acc })).toMatchObject({ ok: true });
    expect(await submit(t, acc)).toEqual({ ok: true });
    expect(await alice.query(api.kyc.status, { accountId: acc })).toMatchObject({ status: "pending", required: true });
    // Nothing more while it's under review.
    expect(await submit(t, acc)).toEqual({ ok: false, message: "Your documents are already under review." });
    expect(await alice.mutation(api.kyc.generateUploadUrl, { accountId: acc })).toMatchObject({ ok: false });

    const support = await asAdmin(t, "support");
    expect(await support.as.query(api.admin.kyc.counts, {})).toMatchObject({ pending: 1 });
    const page = await support.as.query(api.admin.kyc.list, { status: "pending", paginationOpts: { numItems: 10, cursor: null } });
    expect(page.page).toHaveLength(1);
    const id = page.page[0]!.id;
    const detail = (await support.as.query(api.admin.kyc.get, { submissionId: id }))!;
    expect(detail.details).toMatchObject({ fullName: "Asha Verma", country: "India" });
    expect(detail.files.idFront).toMatchObject({ contentType: "image/jpeg", size: 1024 });
    expect(detail.files.idBack?.url).toBeTruthy();

    await support.as.mutation(api.admin.kyc.approve, { submissionId: id });
    await expectCode(support.as.mutation(api.admin.kyc.approve, { submissionId: id }), "INVALID");
    expect(await alice.query(api.kyc.status, { accountId: acc })).toMatchObject({ status: "approved" });
    const notes = await alice.query(api.accounts.notifications, { accountId: acc });
    expect(notes.items[0]).toMatchObject({ kind: "kyc_approved", route: "/kyc" });
    const audit = await t.run(async (ctx) => await ctx.db.query("adminAudit").withIndex("by_action", (q) => q.eq("action", "kyc.approve")).collect());
    expect(audit).toHaveLength(1);

    const res = await alice.mutation(api.trading.placeOrder, { accountId: acc, symbol: "EURUSD", type: "buy", lots: "0.1", idempotencyKey: key() });
    expect(res.ok).toBe(true);
  });

  it("shows the rejection reason, prefills a resubmission, and keeps the history", async () => {
    const t = setupTest(modules);
    const acc = await newAccount(t);
    const alice = t.withIdentity(ALICE);
    await submit(t, acc);
    const admin = await asAdmin(t, "admin");
    const first = await pendingId(t);
    await expectCode(admin.as.mutation(api.admin.kyc.reject, { submissionId: first, reason: "" }), "INVALID");
    await admin.as.mutation(api.admin.kyc.reject, { submissionId: first, reason: "The ID photo is blurry." });
    const st = await alice.query(api.kyc.status, { accountId: acc });
    expect(st).toMatchObject({ status: "rejected", rejectReason: "The ID photo is blurry.", previous: { fullName: "Asha Verma" } });

    expect(await submit(t, acc)).toEqual({ ok: true });
    const second = await pendingId(t);
    expect(second).not.toBe(first);
    const detail = (await admin.as.query(api.admin.kyc.get, { submissionId: second }))!;
    expect(detail.history).toMatchObject([{ id: first, status: "rejected", rejectReason: "The ID photo is blurry." }]);

    // An approval can be revoked later; the user must resubmit.
    await admin.as.mutation(api.admin.kyc.approve, { submissionId: second });
    await admin.as.mutation(api.admin.kyc.revoke, { submissionId: second, reason: "Document found to be invalid." });
    expect(await alice.query(api.kyc.status, { accountId: acc })).toMatchObject({ status: "rejected" });
  });

  it("validates the form and the uploaded files", async () => {
    const t = setupTest(modules);
    const acc = await newAccount(t);
    const alice = t.withIdentity(ALICE);
    expect(await submit(t, acc, { dateOfBirth: `${new Date().getUTCFullYear() - 17}-01-01` })).toEqual({ ok: false, message: "You must be at least 18 years old." });
    expect(await submit(t, acc, { dateOfBirth: "1994-02-30" })).toEqual({ ok: false, message: "Enter a valid date of birth." });
    expect(await submit(t, acc, { country: "Atlantis" })).toEqual({ ok: false, message: "Select your country of residence." });
    expect(await submit(t, acc, { occupation: "astronaut" })).toEqual({ ok: false, message: "Select your occupation." });

    const f = await files(t);
    const base = { accountId: acc, details: DETAILS, confirmed: true };
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, confirmed: false })).toMatchObject({ ok: false });
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, idBack: null })).toEqual({ ok: false, message: "Upload the back side of your Aadhaar / National ID." });
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, idBack: f.idFront })).toEqual({ ok: false, message: "Each document must be a different file." });
    const gif = await store(t, "image/gif");
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, idFront: gif })).toEqual({ ok: false, message: "Upload JPG, PNG or PDF files only." });
    const huge = await store(t, "image/png", 10 * 1024 * 1024 + 1);
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, idFront: huge })).toEqual({ ok: false, message: "Each file must be 10 MB or smaller." });
    // PAN has one side: the back is dropped.
    expect(await alice.mutation(api.kyc.submit, { ...base, ...f, details: { ...DETAILS, idType: "pan" } })).toEqual({ ok: true });
    const row = await t.run(async (ctx) => (await ctx.db.query("kycSubmissions").first())!);
    expect(row.idBack).toBeNull();
  });

  it("keeps each user to their own account and documents to kyc.review admins", async () => {
    const t = setupTest(modules);
    const acc = await newAccount(t);
    await newAccount(t, BOB);
    expect(await submit(t, acc, {}, BOB)).toEqual({ ok: false, message: "Account not found." });
    expect(await t.withIdentity(BOB).query(api.kyc.status, { accountId: acc })).toBeNull();
    expect(await t.withIdentity(BOB).mutation(api.kyc.generateUploadUrl, { accountId: acc })).toEqual({ ok: false, message: "Account not found." });

    await submit(t, acc);
    const id: Id<"kycSubmissions"> = await pendingId(t);
    for (const role of ["finance", "viewer"] as const) {
      const a = await asAdmin(t, role);
      await expectCode(a.as.query(api.admin.kyc.get, { submissionId: id }), "FORBIDDEN");
      await expectCode(a.as.mutation(api.admin.kyc.approve, { submissionId: id }), "FORBIDDEN");
    }
    // A mobile user's token is never an admin.
    await expectCode(t.withIdentity(ALICE).query(api.admin.kyc.counts, {}), "FORBIDDEN");
  });

  it("verifies the person, not the wallet: an approved user deposits from a later-opened cash hub", async () => {
    const t = setupTest(modules);
    const acc = await newAccount(t);
    await submit(t, acc);
    const a = await asAdmin(t, "admin");
    await a.as.mutation(api.admin.kyc.approve, { submissionId: await pendingId(t) });

    // Users who predate wallets get their fiat cash hub opened on a later sign-in. It must not
    // reset their verification: deposits run against that wallet, so a fresh row would lock them
    // out with no way forward in the app (the app reads KYC off their trading wallet: approved).
    const fiat = await t.run(async (ctx) => (await ctx.db.query("accounts").filter((q) => q.eq(q.field("kind"), "fiat")).first())!);
    await t.run(async (ctx) => await ctx.db.delete(fiat._id));
    const reopened = (await t.withIdentity(ALICE).mutation(api.accounts.claim, {})).id;
    expect(reopened).toBe(acc);

    const hub = await t.run(async (ctx) => (await ctx.db.query("accounts").filter((q) => q.eq(q.field("kind"), "fiat")).first())!);
    expect(hub.kycStatus).toBe("approved");
    expect(await t.withIdentity(ALICE).query(api.kyc.status, { accountId: hub._id }))
      .toMatchObject({ status: "approved" });

    // Even with no status on the row at all, the owner's standing is what counts.
    await t.run(async (ctx) => await ctx.db.patch(hub._id, { kycStatus: undefined }));
    expect(await t.withIdentity(ALICE).query(api.kyc.status, { accountId: hub._id }))
      .toMatchObject({ status: "approved" });
    const order = await t.withIdentity(ALICE).action(api.billing.createUpiDepositOrder, { accountId: hub._id, amount: "5000" });
    expect(order).not.toMatchObject({ message: "Verify your identity (KYC) before you deposit." });
  });
});
