import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { KYC_FILE_TYPES, KYC_ID_TYPES, KYC_MAX_FILE_BYTES, normalizeKycDetails, validateKycDetails } from "@protrade/shared";
import { getAppConfig } from "./lib/appConfig";
import { ownedAccount } from "./lib/auth";
import { maskPhone, searchTextOf } from "./lib/ids";
import { patchAccount } from "./lib/aggregates";
import { ownerKycState } from "./lib/kyc";
import { rateLimiter } from "./lib/limits";
import { kycDetailsFields, kycStatus } from "./schema";
import { ownedSiblings, patchOwned } from "./lib/owner";

// Identity verification (KYC) from the app. The user uploads each document straight to Convex file
// storage (generateUploadUrl), then submits the form with the storage ids. An admin reviews it in
// the admin site (admin/kyc.ts). Until it's approved, the account can't open trades or deposit.

const failV = v.object({ ok: v.literal(false), message: v.string() });
const fail = (message: string) => ({ ok: false as const, message });
const detailsV = v.object(kycDetailsFields);

/** The account's verification state, and the last submission's answers to prefill a resubmission. */
export const status = query({
  args: { accountId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      status: kycStatus,
      /** False when the admin has switched the KYC requirement off. */
      required: v.boolean(),
      submittedAt: v.union(v.number(), v.null()),
      reviewedAt: v.union(v.number(), v.null()),
      rejectReason: v.union(v.string(), v.null()),
      previous: v.union(detailsV, v.null()),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    const last = await ctx.db
      .query("kycSubmissions")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .first();
    const state = await ownerKycState(ctx, acc);
    return {
      status: state,
      required: (await getAppConfig(ctx)).kycRequired,
      submittedAt: last?.submittedAt ?? null,
      reviewedAt: last?.reviewedAt ?? null,
      rejectReason: state === "rejected" ? (last?.rejectReason ?? null) : null,
      previous: last && state === "rejected" ? pickDetails(last) : null,
    };
  },
});

/** A one-time URL the app POSTs one document to. Only while there is nothing pending or approved. */
export const generateUploadUrl = mutation({
  args: { accountId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), url: v.string() }), failV),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const state = await ownerKycState(ctx, acc);
    if (state === "pending") return fail("Your documents are already under review.");
    if (state === "approved") return fail("Your identity is already verified.");
    const limit = await rateLimiter.limit(ctx, "kycUpload", { key: acc._id });
    if (!limit.ok) return fail("Too many uploads. Try again in a little while.");
    return { ok: true as const, url: await ctx.storage.generateUploadUrl() };
  },
});

export const submit = mutation({
  args: {
    accountId: v.string(),
    details: detailsV,
    idFront: v.id("_storage"),
    idBack: v.union(v.id("_storage"), v.null()),
    /** The "information is true and the documents are mine" checkbox. */
    confirmed: v.boolean(),
  },
  returns: v.union(v.object({ ok: v.literal(true) }), failV),
  handler: async (ctx, { accountId, details, idFront, idBack, confirmed }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const state = await ownerKycState(ctx, acc);
    if (state === "pending") return fail("Your documents are already under review.");
    if (state === "approved") return fail("Your identity is already verified.");
    if (!confirmed) return fail("Confirm that the information and documents are yours.");

    const d = normalizeKycDetails(details);
    const problem = validateKycDetails(d, Date.now());
    if (problem) return fail(problem);

    const idSpec = KYC_ID_TYPES.find((t) => t.value === d.idType)!;
    if (idSpec.back && !idBack) return fail(`Upload the back side of your ${idSpec.label}.`);
    const files = [idFront, ...(idSpec.back && idBack ? [idBack] : [])];
    if (new Set(files).size !== files.length) return fail("Each document must be a different file.");
    for (const f of files) {
      const bad = await checkFile(ctx, f);
      if (bad) return fail(bad);
    }

    const limit = await rateLimiter.limit(ctx, "kycSubmit", { key: acc._id });
    if (!limit.ok) return fail("Too many submissions. Try again in an hour.");

    const now = Date.now();
    await ctx.db.insert("kycSubmissions", {
      accountId: acc._id,
      status: "pending",
      ...d,
      idFront,
      idBack: idSpec.back ? idBack : null,
      submittedAt: now,
      reviewedAt: null,
      reviewedBy: null,
      rejectReason: null,
    });
    // Identity belongs to the person, not one wallet: keep every wallet of theirs in step.
    await patchOwned(ctx, acc, { kycStatus: "pending" });
    // Sign-in is by email, so the KYC form is where the phone number comes from (not SMS-verified).
    for (const w of await ownedSiblings(ctx, acc)) {
      await patchAccount(ctx, w._id, { phone: d.phone, search: searchTextOf({ number: w.number, owner: w.owner, phone: d.phone }) });
    }
    await ctx.db.insert("activity", {
      kind: "kyc_submitted",
      accountId: acc._id,
      text: `${maskPhone(d.phone)} submitted KYC · #${acc.number}`,
      refId: null,
    });
    return { ok: true as const };
  },
});

type Details = typeof detailsV.type;

function pickDetails(s: Details): Details {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(kycDetailsFields)) out[k] = (s as Record<string, unknown>)[k];
  return out as Details;
}

async function checkFile(ctx: MutationCtx, id: Id<"_storage">): Promise<string | null> {
  const meta = await ctx.db.system.get("_storage", id);
  if (!meta) return "One of your uploads is missing. Upload it again.";
  if (meta.size > KYC_MAX_FILE_BYTES) return "Each file must be 10 MB or smaller.";
  if (!meta.contentType || !(KYC_FILE_TYPES as readonly string[]).includes(meta.contentType)) return "Upload JPG, PNG or PDF files only.";
  return null;
}
