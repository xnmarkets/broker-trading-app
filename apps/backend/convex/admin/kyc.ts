import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { KYC_ID_TYPES, kycLabel } from "@protrade/shared";
import { patchAccount } from "../lib/aggregates";
import { maskPhone } from "../lib/ids";
import { kycStateOf } from "../lib/kyc";
import { kycDetailsFields, kycIdType, kycReviewStatus, kycStatus } from "../schema";
import { patchOwned } from "../lib/owner";
import { accountOr404, audit, invalid, requireAdmin, requireUserReason, type Me } from "./lib";
import { pageV } from "./shape";

// KYC review queue. Users submit from the app (convex/kyc.ts); an admin with kyc.review looks at the
// documents (served from Convex file storage through short-lived signed URLs) and approves or
// rejects. Every decision is audited and reaches the user as an in-app notification.

const rowV = v.object({
  id: v.id("kycSubmissions"),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
  fullName: v.string(),
  country: v.string(),
  idType: kycIdType,
  status: kycReviewStatus,
  submittedAt: v.number(),
  reviewedAt: v.union(v.number(), v.null()),
  reviewer: v.union(v.string(), v.null()),
});

async function adminName(ctx: QueryCtx, id: Id<"admins"> | null): Promise<string | null> {
  return id ? ((await ctx.db.get(id))?.name ?? "Admin") : null;
}

async function toRow(ctx: QueryCtx, s: Doc<"kycSubmissions">) {
  const acc = await ctx.db.get(s.accountId);
  return {
    id: s._id,
    accountId: s.accountId,
    accountNumber: acc?.number ?? "—",
    phone: maskPhone(acc?.phone),
    fullName: s.fullName,
    country: s.country,
    idType: s.idType,
    status: s.status,
    submittedAt: s.submittedAt,
    reviewedAt: s.reviewedAt,
    reviewer: await adminName(ctx, s.reviewedBy),
  };
}

/** Pending oldest first (a queue); reviewed newest first. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator, status: v.optional(kycReviewStatus) },
  returns: pageV(rowV),
  handler: async (ctx, { paginationOpts, status }) => {
    await requireAdmin(ctx, "kyc.review");
    const res = status
      ? await ctx.db
          .query("kycSubmissions")
          .withIndex("by_status_submitted", (q) => q.eq("status", status))
          .order(status === "pending" ? "asc" : "desc")
          .paginate(paginationOpts)
      : await ctx.db.query("kycSubmissions").withIndex("by_submitted").order("desc").paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((s) => toRow(ctx, s))) };
  },
});

/** For the nav badge and the queue header (bounded: the badge only needs "some"). */
export const counts = query({
  args: {},
  returns: v.object({ pending: v.number(), oldestPendingAt: v.union(v.number(), v.null()) }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "kyc.review");
    const pending = await ctx.db
      .query("kycSubmissions")
      .withIndex("by_status_submitted", (q) => q.eq("status", "pending"))
      .take(500);
    return { pending: pending.length, oldestPendingAt: pending[0]?.submittedAt ?? null };
  },
});

const fileV = v.union(
  v.null(),
  v.object({ url: v.union(v.string(), v.null()), contentType: v.union(v.string(), v.null()), size: v.number() }),
);

async function fileOf(ctx: QueryCtx, id: Id<"_storage"> | null) {
  if (!id) return null;
  const meta = await ctx.db.system.get("_storage", id);
  if (!meta) return { url: null, contentType: null, size: 0 };
  return { url: await ctx.storage.getUrl(id), contentType: meta.contentType ?? null, size: meta.size };
}

export const get = query({
  args: { submissionId: v.id("kycSubmissions") },
  returns: v.union(
    v.null(),
    v.object({
      row: rowV,
      details: v.object({ ...kycDetailsFields, addressDocType: v.optional(v.string()) }),
      rejectReason: v.union(v.string(), v.null()),
      files: v.object({ idFront: fileV, idBack: fileV, addressDoc: fileV }),
      account: v.object({
        number: v.string(),
        status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
        kycStatus,
        createdAt: v.number(),
        /** The phone the user signed in with (masked); compare with the one they typed. */
        loginPhone: v.string(),
      }),
      history: v.array(
        v.object({
          id: v.id("kycSubmissions"),
          status: kycReviewStatus,
          submittedAt: v.number(),
          reviewedAt: v.union(v.number(), v.null()),
          reviewer: v.union(v.string(), v.null()),
          rejectReason: v.union(v.string(), v.null()),
        }),
      ),
    }),
  ),
  handler: async (ctx, { submissionId }) => {
    await requireAdmin(ctx, "kyc.review");
    const s = await ctx.db.get(submissionId);
    if (!s) return null;
    const acc = await accountOr404(ctx, s.accountId);
    const all = await ctx.db
      .query("kycSubmissions")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(20);
    const details = {} as Record<string, unknown>;
    for (const k of [...Object.keys(kycDetailsFields), "addressDocType"]) details[k] = (s as Record<string, unknown>)[k];
    return {
      row: await toRow(ctx, s),
      details: details as typeof s,
      rejectReason: s.rejectReason,
      files: { idFront: await fileOf(ctx, s.idFront), idBack: await fileOf(ctx, s.idBack), addressDoc: await fileOf(ctx, s.addressDoc ?? null) },
      account: {
        number: acc.number,
        status: acc.status,
        kycStatus: kycStateOf(acc),
        createdAt: acc.createdAt ?? Math.floor(acc._creationTime),
        loginPhone: maskPhone(acc.phone),
      },
      history: await Promise.all(
        all
          .filter((h) => h._id !== s._id)
          .map(async (h) => ({
            id: h._id,
            status: h.status,
            submittedAt: h.submittedAt,
            reviewedAt: h.reviewedAt,
            reviewer: await adminName(ctx, h.reviewedBy),
            rejectReason: h.rejectReason,
          })),
      ),
    };
  },
});

async function decide(
  ctx: MutationCtx,
  me: Me,
  submissionId: Id<"kycSubmissions">,
  from: "pending" | "approved",
  to: "approved" | "rejected",
  reason: string | null,
) {
  const s = await ctx.db.get(submissionId);
  if (!s) throw new ConvexError({ code: "NOT_FOUND", message: "Submission not found." });
  if (s.status !== from) throw invalid(from === "pending" ? "This submission has already been reviewed." : "Only an approved submission can be revoked.");
  const acc = await accountOr404(ctx, s.accountId);
  const now = Date.now();
  await ctx.db.patch(submissionId, { status: to, reviewedAt: now, reviewedBy: me.admin._id, rejectReason: to === "rejected" ? reason : null });
  // The decision is about the person, so it lands on every wallet they own.
  await patchOwned(ctx, acc, { kycStatus: to });
  const idLabel = kycLabel(KYC_ID_TYPES, s.idType);
  await audit(ctx, me, {
    action: from === "approved" ? "kyc.revoke" : to === "approved" ? "kyc.approve" : "kyc.reject",
    targetType: "account",
    targetId: acc._id,
    before: { kycStatus: kycStateOf(acc) },
    after: { kycStatus: to, submissionId, idType: s.idType },
    ...(reason ? { reason } : {}),
  });
  await ctx.db.insert("notifications", {
    accountId: acc._id,
    kind: to === "approved" ? "kyc_approved" : "kyc_rejected",
    title: to === "approved" ? "Identity verified" : from === "approved" ? "Verification revoked" : "Verification not approved",
    body:
      to === "approved"
        ? "Your KYC is approved. You can now deposit and trade."
        : `${reason ?? "Your documents couldn’t be verified."} Please resubmit with valid documents (${idLabel} or another ID).`,
    symbol: null,
    refId: submissionId,
    read: false,
    route: "/kyc",
  });
}

export const approve = mutation({
  args: { submissionId: v.id("kycSubmissions"), note: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { submissionId, note }) => {
    const me = await requireAdmin(ctx, "kyc.review");
    const n = note?.trim() ?? "";
    if (n.length > 500) throw invalid("Keep the note under 500 characters.");
    await decide(ctx, me, submissionId, "pending", "approved", n || null);
    return null;
  },
});

/** The reason is shown to the user, so write it for them. */
export const reject = mutation({
  args: { submissionId: v.id("kycSubmissions"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { submissionId, reason }) => {
    const me = await requireAdmin(ctx, "kyc.review");
    await decide(ctx, me, submissionId, "pending", "rejected", requireUserReason(reason));
    return null;
  },
});

/** Takes back an approval (e.g. a document later found to be forged). The user must resubmit. */
export const revoke = mutation({
  args: { submissionId: v.id("kycSubmissions"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { submissionId, reason }) => {
    const me = await requireAdmin(ctx, "kyc.review");
    await decide(ctx, me, submissionId, "approved", "rejected", requireUserReason(reason));
    return null;
  },
});
