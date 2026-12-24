import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { env, mutation, query } from "../_generated/server";
import { ensureAppConfig, getAppConfig } from "../lib/appConfig";
import { upiConfig } from "../lib/upi";
import { deploymentName, marketConfig } from "../lib/config";
import { maskPhone } from "../lib/ids";
import { LEGAL_TYPES, latestDoc } from "../lib/legal";
import { legalDocType } from "../schema";
import { audit, diff, invalid, requireAdmin } from "./lib";
import { pageV } from "./shape";

// Content & app settings (admin section 6.10).

export const legalOverview = query({
  args: {},
  returns: v.array(
    v.object({
      type: legalDocType,
      version: v.number(),
      title: v.string(),
      bodyMarkdown: v.string(),
      publishedAt: v.union(v.number(), v.null()),
      versions: v.array(v.object({ version: v.number(), title: v.string(), publishedAt: v.number(), publishedBy: v.union(v.string(), v.null()), changeNote: v.union(v.string(), v.null()) })),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const out = [];
    for (const type of LEGAL_TYPES) {
      const cur = await latestDoc(ctx, type);
      const rows = await ctx.db.query("legalDocs").withIndex("by_type_version", (q) => q.eq("type", type)).order("desc").take(50);
      const versions = [];
      for (const r of rows) {
        versions.push({
          version: r.version,
          title: r.title,
          publishedAt: r.publishedAt,
          publishedBy: r.publishedBy ? ((await ctx.db.get(r.publishedBy))?.email ?? null) : null,
          changeNote: r.changeNote ?? null,
        });
      }
      out.push({ type, version: cur.version, title: cur.title, bodyMarkdown: cur.bodyMarkdown, publishedAt: cur.publishedAt, versions });
    }
    return out;
  },
});

export const legalVersion = query({
  args: { type: legalDocType, version: v.number() },
  returns: v.union(v.null(), v.object({ title: v.string(), bodyMarkdown: v.string() })),
  handler: async (ctx, { type, version }) => {
    await requireAdmin(ctx, "dashboard.view");
    const row = await ctx.db.query("legalDocs").withIndex("by_type_version", (q) => q.eq("type", type).eq("version", version)).unique();
    return row ? { title: row.title, bodyMarkdown: row.bodyMarkdown } : null;
  },
});

/** Publishing always creates a new version. Terms versions make the app ask users to accept again. */
export const publishLegal = mutation({
  args: { type: legalDocType, title: v.string(), bodyMarkdown: v.string(), changeNote: v.optional(v.string()) },
  returns: v.number(),
  handler: async (ctx, { type, title, bodyMarkdown, changeNote }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const t = title.trim();
    const b = bodyMarkdown.trim();
    if (t.length < 2 || t.length > 80) throw invalid("Title: 2–80 characters.");
    if (b.length < 20 || b.length > 60_000) throw invalid("The document needs at least 20 characters (and under 60,000).");
    if (type === "simulator_notice" && (b.length < 80 || !/virtual/i.test(b) || !/(no monetary value|not real money|no real money)/i.test(b))) {
      throw invalid("The practice-trading notice must stay: say the balances are virtual and have no monetary value.");
    }
    const cur = await latestDoc(ctx, type);
    const version = cur.version + 1;
    await ctx.db.insert("legalDocs", {
      type,
      version,
      title: t,
      bodyMarkdown: b,
      publishedAt: Date.now(),
      publishedBy: me.admin._id,
      ...(changeNote?.trim() ? { changeNote: changeNote.trim().slice(0, 200) } : {}),
    });
    await audit(ctx, me, { action: "legal.publish", targetType: "legal", targetId: type, before: { version: cur.version }, after: { version, title: t }, ...(changeNote ? { reason: changeNote } : {}) });
    return version;
  },
});

export const acceptances = query({
  args: { paginationOpts: paginationOptsValidator, version: v.number() },
  returns: pageV(v.object({ accountId: v.id("accounts"), accountNumber: v.string(), phone: v.string(), version: v.number(), acceptedAt: v.number() })),
  handler: async (ctx, { paginationOpts, version }) => {
    await requireAdmin(ctx, "dashboard.view");
    const res = await ctx.db
      .query("termsAcceptances")
      .withIndex("by_doc_version", (q) => q.eq("docType", "terms").eq("version", version))
      .order("desc")
      .paginate(paginationOpts);
    const page = [];
    for (const r of res.page) {
      const acc = await ctx.db.get(r.accountId);
      page.push({ accountId: r.accountId, accountNumber: acc?.number ?? "—", phone: maskPhone(acc?.phone), version: r.version, acceptedAt: r.acceptedAt });
    }
    return { ...res, page };
  },
});

/** Accepted counts per terms version (capped at 10,000 per version for the summary). */
export const acceptanceCounts = query({
  args: {},
  returns: v.array(v.object({ version: v.number(), count: v.number(), capped: v.boolean() })),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const cur = await latestDoc(ctx, "terms");
    const out = [];
    for (let ver = cur.version; ver >= Math.max(0, cur.version - 5); ver--) {
      const rows = await ctx.db.query("termsAcceptances").withIndex("by_doc_version", (q) => q.eq("docType", "terms").eq("version", ver)).take(10_000);
      out.push({ version: ver, count: rows.length, capped: rows.length === 10_000 });
    }
    return out;
  },
});

const configV = v.object({
  maintenance: v.object({ on: v.boolean(), message: v.string() }),
  minAppVersion: v.string(),
  demoStartingBalance: v.string(),
  defaultLeverage: v.number(),
  leverageOptions: v.array(v.number()),
  maxVirtualBalance: v.string(),
  proEnabled: v.boolean(),
  couponsEnabled: v.boolean(),
  supportEmail: v.string(),
  supportPhone: v.string(),
  supportWhatsApp: v.string(),
  kycRequired: v.boolean(),
});

export const config = query({
  args: {},
  returns: configV,
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const { upiVpa: _vpa, upiPayee: _payee, upiQrId: _qr, inrPerUsd: _rate, withdrawInrPerUsd: _wrate, withdrawalAlertEmail: _walert, bankAccount: _bank, cryptoDeposit: _crypto, cryptoQrId: _cqr, depositLimits: _limits, ...cfg } = await getAppConfig(ctx);
    return cfg;
  },
});

export const saveConfig = mutation({
  args: { config: configV, reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { config, reason }) => {
    const me = await requireAdmin(ctx, "settings.manage");
    const c = config;
    if (c.maintenance.message.trim().length < 5 || c.maintenance.message.length > 300) throw invalid("Maintenance message: 5–300 characters.");
    if (!/^\d+\.\d+\.\d+$/.test(c.minAppVersion)) throw invalid("Minimum version looks like 1.2.0.");
    for (const [label, val] of [["Starting balance", c.demoStartingBalance], ["Max virtual balance", c.maxVirtualBalance]] as const) {
      if (!/^\d{1,9}(\.\d{1,2})?$/.test(val)) throw invalid(`${label}: a virtual USD amount like 10000.`);
    }
    if (Number(c.demoStartingBalance) > Number(c.maxVirtualBalance)) throw invalid("The starting balance can't exceed the max virtual balance.");
    const opts = [...new Set(c.leverageOptions)].sort((a, b) => a - b);
    if (opts.length === 0 || opts.length > 12 || opts.some((x) => !Number.isInteger(x) || x < 1 || x > 2000)) throw invalid("Leverage options: 1–12 whole numbers between 1 and 2000.");
    if (!opts.includes(c.defaultLeverage)) throw invalid("The default leverage must be one of the options.");
    if (c.supportEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.supportEmail)) throw invalid("Support email doesn't look right.");
    for (const p of [c.supportPhone, c.supportWhatsApp]) if (p && !/^\+?\d[\d\s-]{6,16}$/.test(p)) throw invalid("Phone numbers look like +91 98765 43210.");
    const doc = await ensureAppConfig(ctx);
    const { _id, _creationTime, ...stored } = doc;
    const before = { ...stored, kycRequired: stored.kycRequired ?? true };
    const next = {
      ...c,
      leverageOptions: opts,
      maintenance: { on: c.maintenance.on, message: c.maintenance.message.trim() },
      // Edited on Payments → UPI review, not here: carry them over.
      ...(stored.upiVpa !== undefined ? { upiVpa: stored.upiVpa } : {}),
      ...(stored.upiPayee !== undefined ? { upiPayee: stored.upiPayee } : {}),
      ...(stored.upiQrId !== undefined ? { upiQrId: stored.upiQrId } : {}),
      ...(stored.inrPerUsd !== undefined ? { inrPerUsd: stored.inrPerUsd } : {}),
      ...(stored.withdrawInrPerUsd !== undefined ? { withdrawInrPerUsd: stored.withdrawInrPerUsd } : {}),
      ...(stored.withdrawalAlertEmail !== undefined ? { withdrawalAlertEmail: stored.withdrawalAlertEmail } : {}),
      ...(stored.bankAccount !== undefined ? { bankAccount: stored.bankAccount } : {}),
      ...(stored.cryptoDeposit !== undefined ? { cryptoDeposit: stored.cryptoDeposit } : {}),
      ...(stored.cryptoQrId !== undefined ? { cryptoQrId: stored.cryptoQrId } : {}),
      // Edited with the "Deposit & withdrawal limits" card: carry them over.
      ...(stored.depositLimits !== undefined ? { depositLimits: stored.depositLimits } : {}),
    };
    await ctx.db.replace(doc._id, next);
    const d = diff(before, next);
    if (Object.keys(d.after).length === 0) return null;
    const action = d.after.maintenance && before.maintenance.on !== next.maintenance.on ? (next.maintenance.on ? "config.maintenance_on" : "config.maintenance_off") : "config.update";
    await audit(ctx, me, { action, targetType: "config", targetId: "app", ...d, ...(reason ? { reason } : {}) });
    return null;
  },
});

/** Read-only integration status. Never returns a secret. */
export const integrations = query({
  args: {},
  returns: v.object({
    /** Direct UPI: where payments go. vpa null = payments off (UPI_VPA=off). */
    upi: v.object({ vpa: v.union(v.string(), v.null()), payee: v.union(v.string(), v.null()), awaitingReview: v.number() }),
    clerk: v.object({ appIssuerSet: v.boolean(), adminIssuerSet: v.boolean(), appSecretSet: v.boolean(), adminSecretSet: v.boolean(), dashboardUrlSet: v.boolean() }),
    alltick: v.object({ provider: v.string(), plan: v.string(), licensedSymbols: v.array(v.string()), tokenSet: v.boolean() }),
    deployment: v.string(),
    siteUrl: v.string(),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const upi = upiConfig(await getAppConfig(ctx));
    const open = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "created")).take(500);
    const m = marketConfig();
    const set = (x: string | undefined) => !!x && x.trim() !== "";
    return {
      upi: {
        vpa: upi?.vpa ?? null,
        payee: upi?.payee ?? null,
        awaitingReview: open.filter((p) => p.provider === "upi" && p.utr).length,
      },
      clerk: {
        appIssuerSet: set(env.CLERK_JWT_ISSUER_DOMAIN),
        adminIssuerSet: set(env.CLERK_ADMIN_JWT_ISSUER_DOMAIN),
        appSecretSet: set(env.CLERK_APP_SECRET_KEY),
        adminSecretSet: set(env.CLERK_ADMIN_SECRET_KEY),
        dashboardUrlSet: set(env.CLERK_APP_DASHBOARD_URL),
      },
      alltick: { provider: m.provider, plan: m.plan, licensedSymbols: m.symbols, tokenSet: m.token !== "" },
      deployment: deploymentName(),
      siteUrl: env.CONVEX_SITE_URL,
    };
  },
});
