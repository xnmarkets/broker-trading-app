/// <reference types="vite/client" />
import aggregateTest from "@convex-dev/aggregate/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest, type TestConvex as ConvexTestInstance } from "convex-test";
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
