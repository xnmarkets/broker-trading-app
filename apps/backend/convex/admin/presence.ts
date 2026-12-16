import { v } from "convex/values";
import { getSpec } from "@protrade/shared";
import { mutation } from "../_generated/server";
import { ensureFeed } from "../feed";
import { requireAdmin } from "./lib";

/** At most this many symbols per admin claim live slots (the free data plan streams only 5). */
const MAX_FOCUS = 3;

/**
 * Sent by the admin site every ~15 s while a page that shows prices is open and visible, and
 * whenever the symbol being traded changes. It keeps the market feed running even when no client
 * has the app open, so admins can place, close and close-all on live prices for offline clients.
 */
export const heartbeat = mutation({
  args: { focus: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { focus }) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const now = Date.now();
    const clean = [...new Set(focus.filter((s) => !!getSpec(s)))].slice(0, MAX_FOCUS);
    const row = await ctx.db
      .query("adminPresence")
      .withIndex("by_admin", (q) => q.eq("adminId", me.admin._id))
      .unique();
    if (row) await ctx.db.patch(row._id, { focus: clean, seenAt: now });
    else await ctx.db.insert("adminPresence", { adminId: me.admin._id, focus: clean, seenAt: now });
    await ensureFeed(ctx, now);
    return null;
  },
});

/** The price page closed or went to the background: stop counting this admin, so the feed can wind down. */
export const leave = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const row = await ctx.db
      .query("adminPresence")
      .withIndex("by_admin", (q) => q.eq("adminId", me.admin._id))
      .unique();
    if (row) await ctx.db.patch(row._id, { seenAt: 0, focus: [] });
    return null;
  },
});
