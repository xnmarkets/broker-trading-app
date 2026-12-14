/// <reference types="vite/client" />
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { expect, vi } from "vitest";
import { getSpec } from "@protrade/shared";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { Role } from "../convex/admin/permissions";
import { approveKyc, fund, setupTest } from "./setup";

// Helpers for the admin test suites.

export const ADMIN_ISSUER = "https://admin.clerk.test";
export const APP_ISSUER = "https://clerk.test";

export const ALICE = { issuer: APP_ISSUER, tokenIdentifier: `${APP_ISSUER}|user_alice`, subject: "user_alice", phoneNumber: "+919812345210", fva: [0, -1] };
export const BOB = { issuer: APP_ISSUER, tokenIdentifier: `${APP_ISSUER}|user_bob`, subject: "user_bob", phoneNumber: "+919800000002", fva: [0, -1] };

export type T = ReturnType<typeof setupTest>;
export type As = ReturnType<T["withIdentity"]>;

export function stubAdminEnv() {
  vi.stubEnv("CLERK_ADMIN_JWT_ISSUER_DOMAIN", ADMIN_ISSUER);
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", APP_ISSUER);
}

export function adminIdentity(role: Role, suffix = "") {
  const subject = `user_${role}${suffix}`;
  return { issuer: ADMIN_ISSUER, tokenIdentifier: `${ADMIN_ISSUER}|${subject}`, subject, email: `${role}${suffix}@protrade.test`, emailVerified: true };
}

/** Inserts an active admin with this role and returns a client signed in as them. */
export async function asAdmin(t: T, role: Role, suffix = ""): Promise<{ as: As; id: Id<"admins"> }> {
  const identity = adminIdentity(role, suffix);
  const id = await t.run(async (ctx) =>
    ctx.db.insert("admins", {
      tokenIdentifier: identity.tokenIdentifier,
      clerkUserId: identity.subject,
      email: identity.email,
      name: `${role} ${suffix}`.trim(),
      role,
      active: true,
      invitedBy: null,
      createdAt: Date.now(),
      lastSeenAt: null,
    }),
  );
  return { as: t.withIdentity(identity), id };
}

export function errorCode(e: unknown): string | undefined {
  if (e instanceof ConvexError) return (e.data as { code?: string })?.code;
  const m = String((e as Error)?.message ?? e).match(/"code":"(\w+)"/);
  return m?.[1];
}

export async function expectCode(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    expect(errorCode(e), String((e as Error).message)).toBe(code);
    return;
  }
  throw new Error(`expected ${code}, but the call succeeded`);
}

/** A live board so trading works in tests. */
export async function seedBoard(t: T, quotes: Record<string, [string, string]>, at = Date.now()) {
  await t.run(async (ctx) => {
    const q: Record<string, { bid: string; ask: string; ts: number; at: number; streamed: boolean }> = {};
    const live: Record<string, number> = {};
    for (const [s, [bid, ask]] of Object.entries(quotes)) {
      q[s] = { bid, ask, ts: at, at, streamed: true };
      live[s] = at - 60_000;
    }
    const existing = await ctx.db.query("board").first();
    const doc = {
      quotes: q,
      live,
      recent: [],
      feed: { provider: "mock" as const, plan: "simulated", maxLive: null, runnerId: "test-runner", heartbeatAt: at, connected: true, outage: false, nextMaintenanceAt: 0 },
    };
    if (existing) await ctx.db.replace(existing._id, doc);
    else await ctx.db.insert("board", doc);
  });
}

export async function claim(t: T, who: typeof ALICE = ALICE) {
  const id = (await t.withIdentity(who).mutation(api.accounts.claim, {})).id as Id<"accounts">;
  await approveKyc(t, id);
  await fund(t, id);
  return id;
}

let k = 0;
/** A symbol's default admin settings (for updateSymbol), with changes applied. */
export function symbolSettings(symbol: string, patch: Partial<SymbolSettings> = {}): SymbolSettings {
  const s = getSpec(symbol)!;
  return {
    spreadType: s.spreadType,
    pricing: s.pricing,
    minSpreadPoints: s.minSpreadPoints,
    maxSpreadPoints: s.maxSpreadPoints,
    newsSpreadPoints: s.newsSpreadPoints,
    rolloverSpreadPoints: s.rolloverSpreadPoints,
    minLot: s.minLot,
    maxLot: s.maxLot,
    tradingHours: s.tradingHours,
    maxLeverage: s.maxLeverage,
    ...patch,
  };
}
type SymbolSettings = FunctionArgs<typeof api.admin.markets.updateSymbol>["settings"];

export const key = () => `test-key-${Date.now()}-${++k}`;

/**
 * A fixed instant when every symbol's session is open (Wednesday 12:00 UTC).
 *
 * Trading is gated on real market hours, so any suite that places orders must pin the
 * clock here — otherwise it passes on a weekday and fails on weekends and overnight.
 */
export const WED_NOON = Date.UTC(2026, 8, 30, 12, 0, 0);

/** Pins the clock to {@link WED_NOON} for the current test. Pair with `vi.useRealTimers()`. */
export function pinMarketOpen() {
  vi.setSystemTime(WED_NOON);
}
