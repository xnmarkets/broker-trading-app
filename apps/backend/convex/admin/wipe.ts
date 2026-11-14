import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { TableNames } from "../_generated/dataModel";
import { internalAction, internalMutation } from "../_generated/server";
import schema from "../schema";
import { isProdDeployment } from "../lib/config";
import { paidPayments, processedRefunds, usersByCreated, usersByFirstPaid, usersByProUntil, usersByStatus } from "../lib/aggregates";

// Wipes the dev deployment back to an empty database:
//   npx convex run admin/wipe:all
// Refuses to run on production. Deletes in batches because one mutation can only touch so many
// documents, and `candles` holds far more than that. The six aggregate components keep their own
// derived counts outside the tables, so they are cleared too — otherwise the admin dashboard goes
// on reporting users and revenue for rows that no longer exist.
//
// Clerk is a separate system: this leaves your Clerk users alone, so signing in afterwards just
// mints a fresh account. Admin logins live in `admins`, which this clears — re-bootstrap one with
// admin/bootstrap before using the admin site again.

const BATCH = 2000;

/** Deletes up to `limit` documents from one table. `done` is true once the table is empty. */
export const table = internalMutation({
  args: { table: v.string(), limit: v.optional(v.number()) },
  returns: v.object({ deleted: v.number(), done: v.boolean() }),
  handler: async (ctx, args) => {
    const limit = args.limit ?? BATCH;
    const rows = await ctx.db.query(args.table as TableNames).take(limit);
    for (const row of rows) await ctx.db.delete(row._id);
    return { deleted: rows.length, done: rows.length < limit };
  },
});

export const aggregates = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const agg of [usersByCreated, usersByStatus, usersByProUntil, usersByFirstPaid, paidPayments, processedRefunds]) {
      await agg.clearAll(ctx);
    }
    return null;
  },
});

export const all = internalAction({
  args: {},
  returns: v.string(),
  handler: async (ctx): Promise<string> => {
    if (isProdDeployment()) throw new Error("admin.wipe.all refuses to run on production.");
    const report: string[] = [];
    for (const name of Object.keys(schema.tables)) {
      let deleted = 0;
      for (;;) {
        const r: { deleted: number; done: boolean } = await ctx.runMutation(internal.admin.wipe.table, { table: name });
        deleted += r.deleted;
        if (r.done) break;
      }
      if (deleted > 0) report.push(`${name}: ${deleted}`);
    }
    await ctx.runMutation(internal.admin.wipe.aggregates, {});
    report.push("aggregates: cleared");
    return report.length ? report.join("\n") : "Already empty.";
  },
});
