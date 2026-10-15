import { v } from "convex/values";
import { getSpec } from "@protrade/shared";
import { internalMutation, mutation } from "./_generated/server";
import { ensureFeed } from "./feed";
import { ownedAccount } from "./lib/auth";
import { PRESENCE_TTL_MS } from "./lib/config";
import { istDay } from "./lib/ids";

/** lastSeenAt is written at most this often, to keep heartbeats cheap. */
const SEEN_EVERY_MS = 10 * 60_000;

/**
 * Sent by the app every ~15 s while it's in the foreground, and whenever the symbol on screen
 * changes. Active clients keep the market feed running; their focus claims live slots.
 */
export const heartbeat = mutation({
  args: {
    clientId: v.string(),
    accountId: v.optional(v.string()),
    focus: v.array(v.string()),
    /** App version (for the minimum-version gate and the dashboard). */
    appVersion: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { clientId, accountId, focus, appVersion }) => {
    const now = Date.now();
    const clean = focus.filter((s) => !!getSpec(s)).slice(0, 3);
    const account = accountId ? ctx.db.normalizeId("accounts", accountId) : null;
    const version = appVersion?.slice(0, 32);
    const row = await ctx.db
      .query("presence")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    // A heartbeat after the client dropped out (or left) starts a new session.
    const fresh = !row || now - row.seenAt > PRESENCE_TTL_MS || row.onlineSince === undefined;
    const fields = { accountId: account, focus: clean, seenAt: now, ...(version ? { appVersion: version } : {}), ...(fresh ? { onlineSince: now } : {}) };
    if (row) await ctx.db.patch(row._id, fields);
    else await ctx.db.insert("presence", { clientId, ...fields });
    // Last seen and daily activity are recorded only for the signed-in owner of the account.
    const acc = accountId ? await ownedAccount(ctx, accountId) : null;
    if (acc && (acc.lastSeenAt === undefined || now - acc.lastSeenAt >= SEEN_EVERY_MS || (version && acc.appVersion !== version))) {
      await ctx.db.patch(acc._id, { lastSeenAt: now, ...(version ? { appVersion: version } : {}) });
      const day = istDay(now);
      const seenToday = await ctx.db
        .query("activeDays")
        .withIndex("by_account_day", (q) => q.eq("accountId", acc._id).eq("day", day))
        .unique();
      if (!seenToday) await ctx.db.insert("activeDays", { accountId: acc._id, day });
    }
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
