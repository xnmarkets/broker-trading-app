import { v } from "convex/values";
import { getSpec } from "@protrade/shared";
import { internalMutation, mutation } from "./_generated/server";
import { ensureFeed } from "./feed";

/**
 * Sent by the app every ~15 s while it's in the foreground, and whenever the symbol on screen
 * changes. Active clients keep the market feed running; their focus claims live slots.
 */
export const heartbeat = mutation({
  args: { clientId: v.string(), accountId: v.optional(v.string()), focus: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { clientId, accountId, focus }) => {
    const now = Date.now();
    const clean = focus.filter((s) => !!getSpec(s)).slice(0, 3);
    const account = accountId ? ctx.db.normalizeId("accounts", accountId) : null;
    const row = await ctx.db
      .query("presence")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    if (row) await ctx.db.patch(row._id, { accountId: account, focus: clean, seenAt: now });
    else await ctx.db.insert("presence", { clientId, accountId: account, focus: clean, seenAt: now });
    await ensureFeed(ctx, now);
    return null;
  },
});

/** The app went to the background: stop counting it, so the feed can wind down. */
export const leave = mutation({
  args: { clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, { clientId }) => {
    const row = await ctx.db
      .query("presence")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    if (row) await ctx.db.patch(row._id, { seenAt: 0, focus: [] });
    return null;
  },
});

export const prune = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("presence")
      .withIndex("by_seenAt", (q) => q.lt("seenAt", Date.now() - 7 * 86_400_000))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    return null;
  },
});
