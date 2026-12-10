/// <reference types="vite/client" />
import aggregateTest from "@convex-dev/aggregate/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest, type TestConvex as ConvexTestInstance } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const AGGREGATES = ["usersByCreated", "usersByStatus", "usersByProUntil", "usersByFirstPaid", "paidPayments", "processedRefunds"];

/** A convex-test instance with this app's components registered. */
export function setupTest(modules: Record<string, () => Promise<any>>): ConvexTestInstance<typeof schema> {
  const t = convexTest(schema, modules);
  for (const name of AGGREGATES) aggregateTest.register(t, name);
  rateLimiterTest.register(t, "rateLimiter");
  return t;
}


/** Marks an account KYC-approved, so trading and deposit tests aren't stopped by the KYC gate. */
export async function approveKyc(t: { run: ConvexTestInstance<typeof schema>["run"] }, accountId: string) {
  await t.run(async (ctx) => {
    await ctx.db.patch(ctx.db.normalizeId("accounts", accountId)!, { kycStatus: "approved" });
  });
}

/**
 * Puts money on a live wallet the way a confirmed deposit would. New live wallets start empty (only
 * the demo wallet gets the practice balance), so tests that trade or withdraw fund the account first.
 */
export async function fund(t: { mutation: ConvexTestInstance<typeof schema>["mutation"] }, accountId: string, amount = "10000") {
  const r = await t.mutation(internal.accounts.addFunds, { accountId, amount });
  if (!r.ok) throw new Error(r.message);
}

/** Saves a bank account for the signed-in user (`as` carries the identity) and returns its id, for withdrawals. */
export async function addPayoutAccount(as: { mutation: ConvexTestInstance<typeof schema>["mutation"] }) {
  const r = await as.mutation(api.payouts.add, { holder: "Alice Example", accountNumber: "123456789012", confirmAccountNumber: "123456789012", ifsc: "SBIN0001234" });
  if (!r.ok) throw new Error(r.message);
  return r.id;
}
