import { v } from "convex/values";
import { query } from "../_generated/server";
import { PRESENCE_TTL_MS } from "../lib/config";
import { maskPhone } from "../lib/ids";
import { clientLookup, requireAdmin } from "./lib";

// Who has the app open right now (admin "Live now" page). The app sends a presence heartbeat every
// ~15 s while it's in the foreground; a client counts as live until PRESENCE_TTL_MS after its last
// one. Leaving the app (background) ends the session immediately.

const MAX = 500;

const clientV = v.object({
  clientId: v.string(),
  accountId: v.union(v.id("accounts"), v.null()),
  accountNumber: v.union(v.string(), v.null()),
  /** The person's name from their KYC, or null before they submit it. */
  name: v.union(v.string(), v.null()),
  phone: v.union(v.string(), v.null()),
  status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED"), v.null()),
  pro: v.boolean(),
  openPositions: v.number(),
  focus: v.array(v.string()),
  appVersion: v.union(v.string(), v.null()),
  seenAt: v.number(),
  onlineSince: v.union(v.number(), v.null()),
});

export const online = query({
  args: {
    /** The admin's clock, rounded (re-subscribes so idle clients age out even with no new heartbeats). */
    now: v.number(),
  },
  returns: v.object({ clients: v.array(clientV), capped: v.boolean() }),
  handler: async (ctx, { now }) => {
    await requireAdmin(ctx, "dashboard.view");
    // Never trust the browser clock past the server's.
    const at = Math.min(now, Date.now());
    const rows = await ctx.db
      .query("presence")
      .withIndex("by_seenAt", (q) => q.gte("seenAt", at - PRESENCE_TTL_MS))
      .order("desc")
      .take(MAX + 1);
    const clients = [];
    const clientOf = clientLookup(ctx);
    for (const p of rows.slice(0, MAX)) {
      const acc = p.accountId ? await ctx.db.get(p.accountId) : null;
      const positions = acc ? await ctx.db.query("positions").withIndex("by_account", (q) => q.eq("accountId", acc._id)).take(100) : [];
      clients.push({
        clientId: p.clientId,
        accountId: acc?._id ?? null,
        accountNumber: acc?.number ?? null,
        name: acc ? (await clientOf(acc)).name : null,
        phone: acc ? maskPhone(acc.phone) : null,
        status: acc?.status ?? null,
        pro: !!acc && acc.proUntil !== undefined && acc.proUntil > at,
        openPositions: positions.length,
        focus: p.focus,
        appVersion: p.appVersion ?? null,
        seenAt: p.seenAt,
        onlineSince: p.onlineSince ?? null,
      });
    }
    return { clients, capped: rows.length > MAX };
  },
});
