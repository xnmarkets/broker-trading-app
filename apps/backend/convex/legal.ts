import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ownedAccount } from "./lib/auth";
import { latestDoc } from "./lib/legal";
import { legalDocType } from "./schema";

// Legal documents in the app: the current version of each, and terms acceptance. Users are asked
// to accept on first sign-in and again whenever an admin publishes a new terms version.

export const doc = query({
  args: { type: legalDocType },
  returns: v.object({ version: v.number(), title: v.string(), bodyMarkdown: v.string(), publishedAt: v.union(v.number(), v.null()) }),
  handler: async (ctx, { type }) => {
    const d = await latestDoc(ctx, type);
    return { version: d.version, title: d.title, bodyMarkdown: d.bodyMarkdown, publishedAt: d.publishedAt };
  },
});

/** The terms version this account still has to accept, or null. */
export const pending = query({
  args: { accountId: v.string() },
  returns: v.union(v.null(), v.object({ version: v.number(), title: v.string(), bodyMarkdown: v.string() })),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    const terms = await latestDoc(ctx, "terms");
    const accepted = await ctx.db
      .query("termsAcceptances")
      .withIndex("by_account_doc", (q) => q.eq("accountId", acc._id).eq("docType", "terms").eq("version", terms.version))
      .first();
    return accepted ? null : { version: terms.version, title: terms.title, bodyMarkdown: terms.bodyMarkdown };
  },
});

export const accept = mutation({
  args: { accountId: v.string(), version: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { accountId, version }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return false;
    const terms = await latestDoc(ctx, "terms");
    if (terms.version !== version) return false;
    const prior = await ctx.db
      .query("termsAcceptances")
      .withIndex("by_account_doc", (q) => q.eq("accountId", acc._id).eq("docType", "terms").eq("version", version))
      .first();
    if (!prior) await ctx.db.insert("termsAcceptances", { accountId: acc._id, docType: "terms", version, acceptedAt: Date.now() });
    return true;
  },
});
