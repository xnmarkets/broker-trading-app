import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { demoConfig } from "./config";

// App-wide settings the admin edits (Content → App settings). One document; until an admin saves
// it, the defaults below apply (seeded from the old env-based demo config).

export type AppConfig = Omit<Doc<"appConfig">, "_id" | "_creationTime" | "kycRequired"> & { kycRequired: boolean };

export function defaultAppConfig(): AppConfig {
  const demo = demoConfig();
  return {
    maintenance: { on: false, message: "XN Markets is down for scheduled maintenance. Please check back shortly." },
    minAppVersion: "0.0.0",
    demoStartingBalance: demo.startingBalance,
    defaultLeverage: demo.defaultLeverage,
    leverageOptions: [100, 200, 300, 400, 500, 1000, 2000],
    maxVirtualBalance: demo.maxBalance,
    proEnabled: true,
    couponsEnabled: false,
    supportEmail: "",
    supportPhone: "",
    supportWhatsApp: "",
    kycRequired: true,
  };
}

export async function getAppConfig(ctx: QueryCtx): Promise<AppConfig> {
  const doc = await ctx.db.query("appConfig").first();
  if (!doc) return defaultAppConfig();
  const { _id, _creationTime, ...cfg } = doc;
  return { ...cfg, kycRequired: cfg.kycRequired ?? true };
}

export async function ensureAppConfig(ctx: MutationCtx): Promise<Doc<"appConfig">> {
  const doc = await ctx.db.query("appConfig").first();
  if (doc) return doc;
  const id = await ctx.db.insert("appConfig", defaultAppConfig());
  return (await ctx.db.get(id))!;
}

/** Gets an email for every new withdrawal request until an admin sets another address. */
export const DEFAULT_WITHDRAWAL_ALERT_EMAIL = "xnmarkets@gmail.com";

/** Where new withdrawal requests are emailed. null = an admin turned the alert off. */
export function withdrawalAlertEmail(cfg: Pick<AppConfig, "withdrawalAlertEmail">): string | null {
  return (cfg.withdrawalAlertEmail ?? DEFAULT_WITHDRAWAL_ALERT_EMAIL) || null;
}

/** "1.2.10" vs "1.2.9": numeric segment compare. Negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
