import { v } from "convex/values";
import { query } from "./_generated/server";
import { getAppConfig } from "./lib/appConfig";
import { billingConfig } from "./lib/billing";
import { upiConfig } from "./lib/upi";
import { LEGAL_TYPES, latestDoc } from "./lib/legal";
import { ownedAccount } from "./lib/auth";

// What the app reads before anything else: maintenance mode, the minimum app version, support
// contacts and legal document versions. Public and account-independent.

const getPublic = query({
  args: {},
  returns: v.object({
    maintenance: v.object({ on: v.boolean(), message: v.string() }),
    minAppVersion: v.string(),
    proEnabled: v.boolean(),
    support: v.object({ email: v.string(), phone: v.string(), whatsApp: v.string() }),
    legal: v.object({ terms: v.number(), privacy: v.number(), refund: v.number(), simulator_notice: v.number() }),
    simulatorNotice: v.object({ title: v.string(), body: v.string() }),
  }),
  handler: async (ctx) => {
    const cfg = await getAppConfig(ctx);
    const docs = await Promise.all(LEGAL_TYPES.map((t) => latestDoc(ctx, t)));
    const version = (t: string) => docs.find((d) => d.type === t)!.version;
    const notice = docs.find((d) => d.type === "simulator_notice")!;
    return {
      maintenance: cfg.maintenance,
      minAppVersion: cfg.minAppVersion,
      proEnabled: cfg.proEnabled && (billingConfig().enabled || upiConfig() !== null),
      support: { email: cfg.supportEmail, phone: cfg.supportPhone, whatsApp: cfg.supportWhatsApp },
      legal: { terms: version("terms"), privacy: version("privacy"), refund: version("refund"), simulator_notice: version("simulator_notice") },
      simulatorNotice: { title: notice.title, body: notice.bodyMarkdown },
    };
  },
});
export { getPublic as public };

/** Home-screen banners for this account (audience: all / Pro / non-Pro, inside their schedule). */
export const announcements = query({
  args: { accountId: v.optional(v.string()) },
  returns: v.array(
    v.object({
      id: v.string(),
      title: v.string(),
      body: v.string(),
      ctaLabel: v.union(v.string(), v.null()),
      ctaRoute: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = accountId ? await ownedAccount(ctx, accountId) : null;
    // Minute resolution keeps the query cacheable while schedules still open and close on time.
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    const isPro = !!acc && acc.proUntil !== undefined && acc.proUntil > now;
    const rows = await ctx.db.query("announcements").withIndex("by_active", (q) => q.eq("active", true)).order("desc").take(20);
    return rows
      .filter((a) => a.startsAt <= now && (a.endsAt === null || a.endsAt > now))
      .filter((a) => a.audience === "all" || (a.audience === "pro" ? isPro : !isPro))
      .slice(0, 3)
      .map((a) => ({ id: a._id, title: a.title, body: a.body, ctaLabel: a.ctaLabel, ctaRoute: a.ctaRoute }));
  },
});
