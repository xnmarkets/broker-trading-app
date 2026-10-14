import { paginationOptsValidator, type PaginationResult } from "convex/server";
import { v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { usersByCreated, usersByProUntil } from "../lib/aggregates";
import { DAY_MS } from "../lib/ids";
import { rateLimiter } from "../lib/limits";
import { audience, segment } from "../schema";
import { audit, invalid, requireAdmin } from "./lib";
import { pageV } from "./shape";
import { ROUTE_RE } from "./users";

// Notifications & announcements (admin section 6.8). A broadcast fans out in batches of 200
// accounts per scheduled mutation, so no transaction gets near Convex's limits, and the progress
// updates live. Messages are product news and account notices only: never trading tips or advice.

type Segment = Infer<typeof segment>;
const BATCH = 200;

function validateMessage(title: string, body: string, route: string | null) {
  if (title.trim().length < 2 || title.length > 80) throw invalid("Title: 2–80 characters.");
  if (body.trim().length < 2 || body.length > 1000) throw invalid("Message: 2–1000 characters.");
  if (route && !ROUTE_RE.test(route)) throw invalid("Deep link must be an app screen like /pro.");
}

/** How many accounts a segment reaches (exact where an aggregate can count it). */
export const segmentSize = query({
  args: { segment },
  returns: v.object({ count: v.union(v.number(), v.null()), exact: v.boolean() }),
  handler: async (ctx, { segment: seg }) => {
    await requireAdmin(ctx, "messages.send");
    return await estimate(ctx, seg);
  },
});

async function estimate(ctx: QueryCtx, seg: Segment): Promise<{ count: number | null; exact: boolean }> {
  const now = Date.now();
  const total = await usersByCreated.count(ctx);
  switch (seg.kind) {
    case "all":
      return { count: total, exact: true };
    case "pro":
      return { count: await usersByProUntil.count(ctx, { bounds: { lower: { key: now, inclusive: false } } }), exact: true };
    case "non_pro":
      return { count: total - (await usersByProUntil.count(ctx, { bounds: { lower: { key: now, inclusive: false } } })), exact: true };
    case "signed_up":
      return { count: await usersByCreated.count(ctx, { bounds: { lower: { key: seg.from, inclusive: true }, upper: { key: seg.to, inclusive: true } } }), exact: true };
    case "accounts":
      return { count: new Set(seg.numbers).size, exact: false };
    default:
      return { count: null, exact: false };
  }
}

const broadcastRowV = v.object({
  id: v.id("broadcasts"),
  title: v.string(),
  body: v.string(),
  route: v.union(v.string(), v.null()),
  segment,
  scheduledAt: v.number(),
  status: v.union(v.literal("scheduled"), v.literal("sending"), v.literal("done"), v.literal("cancelled")),
  targetCount: v.number(),
  sentCount: v.number(),
  progress: v.number(),
  createdAt: v.number(),
  createdBy: v.union(v.string(), v.null()),
  finishedAt: v.union(v.number(), v.null()),
});

const broadcastRow = async (ctx: QueryCtx, b: Doc<"broadcasts">) => ({
  id: b._id,
  title: b.title,
  body: b.body,
  route: b.route,
  segment: b.segment,
  scheduledAt: b.scheduledAt,
  status: b.status,
  targetCount: b.targetCount,
  sentCount: b.sentCount,
  progress: b.status === "done" ? 1 : b.toScan > 0 ? Math.min(0.99, b.scanned / b.toScan) : 0,
  createdAt: Math.floor(b._creationTime),
  createdBy: b.createdBy ? ((await ctx.db.get(b.createdBy))?.email ?? null) : null,
  finishedAt: b.finishedAt,
});

export const broadcasts = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: pageV(broadcastRowV),
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx, "messages.send");
    const res = await ctx.db.query("broadcasts").order("desc").paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((b) => broadcastRow(ctx, b))) };
  },
});

export const createBroadcast = mutation({
  args: {
    title: v.string(),
    body: v.string(),
    route: v.union(v.string(), v.null()),
    segment,
    scheduledAt: v.optional(v.number()),
  },
  returns: v.id("broadcasts"),
  handler: async (ctx, { title, body, route, segment: seg, scheduledAt }) => {
    const me = await requireAdmin(ctx, "messages.broadcast");
    validateMessage(title, body, route);
    if (seg.kind === "accounts") {
      if (seg.numbers.length === 0 || seg.numbers.length > 10_000) throw invalid("Paste 1 to 10,000 account numbers.");
      if (seg.numbers.some((n) => !/^\d{6,12}$/.test(n))) throw invalid("Account numbers are digits only.");
    }
    if (seg.kind === "inactive" && (!Number.isInteger(seg.days) || seg.days < 1 || seg.days > 365)) throw invalid("Inactive for 1–365 days.");
    if (seg.kind === "signed_up" && seg.to <= seg.from) throw invalid("Pick a valid sign-up range.");
    const now = Date.now();
    const at = scheduledAt ?? now;
    if (at < now - 60_000 || at > now + 90 * DAY_MS) throw invalid("Schedule within the next 90 days.");
    await rateLimiter.limit(ctx, "broadcast", { key: me.admin._id, throws: true });
    const est = await estimate(ctx, seg);
    const id = await ctx.db.insert("broadcasts", {
      title: title.trim(),
      body: body.trim(),
      route,
      segment: seg,
      scheduledAt: at,
      status: "scheduled",
      targetCount: 0,
      sentCount: 0,
      scanned: 0,
      toScan: seg.kind === "accounts" ? new Set(seg.numbers).size : (await usersByCreated.count(ctx)) || 1,
      cursor: null,
      createdBy: me.admin._id,
      finishedAt: null,
    });
    await ctx.scheduler.runAt(at, internal.admin.messages.sendBatch, { broadcastId: id });
    await audit(ctx, me, { action: "broadcast.create", targetType: "broadcast", targetId: id, after: { title: title.trim(), segment: seg, scheduledAt: at, estimated: est.count } });
    return id;
  },
});

export const cancelBroadcast = mutation({
  args: { broadcastId: v.id("broadcasts") },
  returns: v.null(),
  handler: async (ctx, { broadcastId }) => {
    const me = await requireAdmin(ctx, "messages.broadcast");
    const b = await ctx.db.get(broadcastId);
    if (!b) throw invalid("Broadcast not found.");
    if (b.status === "done" || b.status === "cancelled") throw invalid(`This broadcast is already ${b.status}.`);
    await ctx.db.patch(broadcastId, { status: "cancelled", finishedAt: Date.now() });
    await audit(ctx, me, { action: "broadcast.cancel", targetType: "broadcast", targetId: broadcastId, before: { status: b.status, sentCount: b.sentCount }, after: { status: "cancelled" } });
    return null;
  },
});

async function pageFor(ctx: MutationCtx, seg: Segment, cursor: string | null): Promise<PaginationResult<Doc<"accounts">>> {
  const opts = { numItems: BATCH, cursor };
  const now = Date.now();
  switch (seg.kind) {
    case "pro":
      return await ctx.db.query("accounts").withIndex("by_proUntil", (q) => q.gt("proUntil", now)).paginate(opts);
    case "signed_up":
      return await ctx.db.query("accounts").withIndex("by_createdAt", (q) => q.gte("createdAt", seg.from).lte("createdAt", seg.to)).paginate(opts);
    case "inactive":
      return await ctx.db.query("accounts").withIndex("by_lastSeenAt", (q) => q.lt("lastSeenAt", now - seg.days * DAY_MS)).paginate(opts);
    default:
      return await ctx.db.query("accounts").paginate(opts);
  }
}

async function matches(ctx: MutationCtx, seg: Segment, acc: Doc<"accounts">, now: number): Promise<boolean> {
  if (acc.erasedAt !== undefined) return false;
  switch (seg.kind) {
    case "non_pro":
      return !(acc.proUntil !== undefined && acc.proUntil > now);
    case "open_positions":
      return (await ctx.db.query("positions").withIndex("by_account", (q) => q.eq("accountId", acc._id)).first()) !== null;
    default:
      return true;
  }
}

/** Sends one batch, then schedules the next. */
export const sendBatch = internalMutation({
  args: { broadcastId: v.id("broadcasts") },
  returns: v.null(),
  handler: async (ctx, { broadcastId }) => {
    const b = await ctx.db.get(broadcastId);
    if (!b || b.status === "cancelled" || b.status === "done") return null;
    const now = Date.now();
    const seg = b.segment;
    let targets: Doc<"accounts">[] = [];
    let scanned = 0;
    let nextCursor: string | null = null;
    let isDone: boolean;
    if (seg.kind === "accounts") {
      const numbers = [...new Set(seg.numbers)];
      const start = Number(b.cursor ?? 0);
      const slice = numbers.slice(start, start + BATCH);
      for (const n of slice) {
        const acc = await ctx.db.query("accounts").withIndex("by_number", (q) => q.eq("number", n)).unique();
        if (acc && acc.erasedAt === undefined) targets.push(acc);
      }
      scanned = slice.length;
      isDone = start + BATCH >= numbers.length;
      nextCursor = String(start + BATCH);
    } else {
      const page = await pageFor(ctx, seg, b.cursor);
      scanned = page.page.length;
      for (const acc of page.page) if (await matches(ctx, seg, acc, now)) targets.push(acc);
      isDone = page.isDone;
      nextCursor = page.continueCursor;
    }
    for (const acc of targets) {
      await ctx.db.insert("notifications", {
        accountId: acc._id,
        kind: "admin_message",
        title: b.title,
        body: b.body,
        symbol: null,
        refId: null,
        read: false,
        broadcastId,
        ...(b.route ? { route: b.route } : {}),
      });
    }
    await ctx.db.patch(broadcastId, {
      status: isDone ? "done" : "sending",
      targetCount: b.targetCount + targets.length,
      sentCount: b.sentCount + targets.length,
      scanned: b.scanned + scanned,
      cursor: nextCursor,
      ...(isDone ? { finishedAt: now, toScan: Math.max(b.toScan, b.scanned + scanned) } : {}),
    });
    if (!isDone) await ctx.scheduler.runAfter(0, internal.admin.messages.sendBatch, { broadcastId });
    return null;
  },
});

// ---------------- announcements (Home screen banner) ----------------

const announcementV = v.object({
  id: v.id("announcements"),
  title: v.string(),
  body: v.string(),
  ctaLabel: v.union(v.string(), v.null()),
  ctaRoute: v.union(v.string(), v.null()),
  audience,
  startsAt: v.number(),
  endsAt: v.union(v.number(), v.null()),
  active: v.boolean(),
  createdAt: v.number(),
});

export const announcements = query({
  args: {},
  returns: v.array(announcementV),
  handler: async (ctx) => {
    await requireAdmin(ctx, "messages.send");
    const rows = await ctx.db.query("announcements").order("desc").take(200);
    return rows.map((a) => ({
      id: a._id,
      title: a.title,
      body: a.body,
      ctaLabel: a.ctaLabel,
      ctaRoute: a.ctaRoute,
      audience: a.audience,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      active: a.active,
      createdAt: Math.floor(a._creationTime),
    }));
  },
});

export const saveAnnouncement = mutation({
  args: {
    id: v.optional(v.id("announcements")),
    title: v.string(),
    body: v.string(),
    ctaLabel: v.union(v.string(), v.null()),
    ctaRoute: v.union(v.string(), v.null()),
    audience,
    startsAt: v.number(),
    endsAt: v.union(v.number(), v.null()),
    active: v.boolean(),
  },
  returns: v.id("announcements"),
  handler: async (ctx, { id, ...a }) => {
    const me = await requireAdmin(ctx, "messages.broadcast");
    if (a.title.trim().length < 2 || a.title.length > 60) throw invalid("Title: 2–60 characters.");
    if (a.body.trim().length < 2 || a.body.length > 240) throw invalid("Text: 2–240 characters (it's a banner).");
    if ((a.ctaLabel === null) !== (a.ctaRoute === null)) throw invalid("Set both the button label and its screen, or neither.");
    if (a.ctaLabel !== null && a.ctaLabel.length > 24) throw invalid("Button label: up to 24 characters.");
    if (a.ctaRoute !== null && !ROUTE_RE.test(a.ctaRoute)) throw invalid("Button screen must be like /pro.");
    if (a.endsAt !== null && a.endsAt <= a.startsAt) throw invalid("The end must be after the start.");
    const clean = { ...a, title: a.title.trim(), body: a.body.trim() };
    if (id) {
      const before = await ctx.db.get(id);
      if (!before) throw invalid("Announcement not found.");
      await ctx.db.patch(id, clean);
      const { _id, _creationTime, createdBy: _c, ...prev } = before;
      await audit(ctx, me, { action: "announcement.update", targetType: "announcement", targetId: id, before: prev, after: clean });
      return id;
    }
    const newId = await ctx.db.insert("announcements", { ...clean, createdBy: me.admin._id });
    await audit(ctx, me, { action: "announcement.create", targetType: "announcement", targetId: newId, after: clean });
    return newId;
  },
});
