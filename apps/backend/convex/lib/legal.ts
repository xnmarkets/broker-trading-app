import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

// Legal documents the admin edits and versions (Content → Legal). Until a version is published,
// version 0 below applies. Version 0 of the terms never asks users to accept again; publishing
// version 1 or later does. The simulator notice (Schedule C of the development agreement) can be
// reworded but never removed or emptied.

export type LegalType = Doc<"legalDocs">["type"];
export const LEGAL_TYPES: LegalType[] = ["terms", "privacy", "refund", "simulator_notice"];

export const LEGAL_TITLES: Record<LegalType, string> = {
  terms: "Terms of use",
  privacy: "Privacy policy",
  refund: "Refund policy",
  simulator_notice: "Practice trading only",
};

const NOTICE =
  "This app is a trading simulator for learning. All balances are virtual and have no monetary value. They cannot be deposited, withdrawn, transferred, or exchanged for money, prizes or anything else of value. Prices and charts come from a third-party data provider and may be delayed or inaccurate. Nothing in this app is investment advice or an offer to trade real financial instruments.";

const DEFAULT_BODIES: Record<LegalType, string> = {
  simulator_notice: NOTICE,
  terms: `# Terms of use

XN Markets is a **trading simulator** for learning. ${NOTICE}

## Your account
You sign in with your phone number. Keep access to your phone secure; you're responsible for activity on your account.

## XN Markets Pro
Pro is a paid pass that unlocks app features such as performance analytics. It never adds virtual funds and has no cash value.

## Fair use
Don't misuse the app, try to break it, or use it for anything unlawful. We may block accounts that do.

## Changes
We may update these terms. When we do, the app will ask you to accept the new version.`,
  privacy: `# Privacy policy

We collect your phone number (to sign you in), your simulated trading activity, support messages and, if you buy Pro, payment status from Razorpay. We never see or store your card, UPI or bank details.

We use this data to run the app, keep it secure and answer support requests. You can ask for a copy of your data or for it to be erased through Help & feedback.`,
  refund: `# Refund policy

XN Markets Pro is a digital pass. If something went wrong with your purchase, contact us through Help & feedback within 7 days and we'll review it. Approved refunds go back to the original payment method through Razorpay, usually within 5–7 working days. A refund may end or shorten your Pro access.`,
};

export type LegalDocView = { type: LegalType; version: number; title: string; bodyMarkdown: string; publishedAt: number | null };

export async function latestDoc(ctx: QueryCtx, type: LegalType): Promise<LegalDocView> {
  const row = await ctx.db
    .query("legalDocs")
    .withIndex("by_type_version", (q) => q.eq("type", type))
    .order("desc")
    .first();
  if (row) return { type, version: row.version, title: row.title, bodyMarkdown: row.bodyMarkdown, publishedAt: row.publishedAt };
  return { type, version: 0, title: LEGAL_TITLES[type], bodyMarkdown: DEFAULT_BODIES[type], publishedAt: null };
}
