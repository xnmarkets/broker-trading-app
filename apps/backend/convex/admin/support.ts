import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { maskPhone } from "../lib/ids";
import { ticketCategory, ticketPriority, ticketStatus } from "../schema";
import { accountOr404, audit, invalid, requireAdmin } from "./lib";
import { pageV } from "./shape";
import { proStateOf, tradeRow, tradeRowV } from "./users";

// Support inbox (admin section 6.9). Tickets come from the app's Help & feedback screen. Each
// admin reply reaches the user as an in-app notification and shows in the app's ticket thread.

const ticketRowV = v.object({
  id: v.id("supportTickets"),
  subject: v.string(),
  category: ticketCategory,
  status: ticketStatus,
  priority: ticketPriority,
  assignee: v.union(v.object({ id: v.id("admins"), name: v.string() }), v.null()),
  accountId: v.id("accounts"),
  accountNumber: v.string(),
  phone: v.string(),
  createdAt: v.number(),
  updatedAt: v.number(),
  firstResponseAt: v.union(v.number(), v.null()),
  awaitingAdmin: v.boolean(),
});

async function ticketRow(ctx: QueryCtx, t: Doc<"supportTickets">) {
  const acc = await ctx.db.get(t.accountId);
  const a = t.assigneeId ? await ctx.db.get(t.assigneeId) : null;
  return {
    id: t._id,
    subject: t.subject,
    category: t.category,
    status: t.status,
    priority: t.priority,
    assignee: a ? { id: a._id, name: a.name } : null,
    accountId: t.accountId,
    accountNumber: acc?.number ?? "—",
    phone: maskPhone(acc?.phone),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    firstResponseAt: t.firstResponseAt,
    awaitingAdmin: t.awaitingAdmin,
  };
}

export const tickets = query({
  args: { paginationOpts: paginationOptsValidator, status: v.optional(ticketStatus), mine: v.optional(v.boolean()) },
  returns: pageV(ticketRowV),
  handler: async (ctx, { paginationOpts, status, mine }) => {
    const me = await requireAdmin(ctx, "support.inbox");
    const res = mine
      ? await ctx.db
          .query("supportTickets")
          .withIndex("by_assignee", (q) => (status ? q.eq("assigneeId", me.admin._id).eq("status", status) : q.eq("assigneeId", me.admin._id)))
          .order("desc")
          .paginate(paginationOpts)
      : status
        ? await ctx.db.query("supportTickets").withIndex("by_status_created", (q) => q.eq("status", status)).order("desc").paginate(paginationOpts)
        : await ctx.db.query("supportTickets").withIndex("by_updated").order("desc").paginate(paginationOpts);
    return { ...res, page: await Promise.all(res.page.map((t) => ticketRow(ctx, t))) };
  },
});

/** Counts for the inbox tabs and the bell (bounded: the bell only needs "some"). */
export const counts = query({
  args: {},
  returns: v.object({ open: v.number(), pending: v.number(), mine: v.number(), overdue: v.number() }),
  handler: async (ctx) => {
    const me = await requireAdmin(ctx, "support.inbox");
    const open = await ctx.db.query("supportTickets").withIndex("by_status_created", (q) => q.eq("status", "open")).take(500);
    const pending = await ctx.db.query("supportTickets").withIndex("by_status_created", (q) => q.eq("status", "pending")).take(500);
    const mine = await ctx.db.query("supportTickets").withIndex("by_assignee", (q) => q.eq("assigneeId", me.admin._id).eq("status", "open")).take(500);
    const cut = Date.now() - 24 * 3600_000;
    return { open: open.length, pending: pending.length, mine: mine.length, overdue: open.filter((t) => t.createdAt < cut).length };
  },
});

export const ticket = query({
  args: { ticketId: v.id("supportTickets") },
  returns: v.union(
    v.null(),
    v.object({
      row: ticketRowV,
      messages: v.array(v.object({ id: v.id("ticketMessages"), from: v.union(v.literal("user"), v.literal("admin")), author: v.union(v.string(), v.null()), body: v.string(), createdAt: v.number() })),
      account: v.object({
        balance: v.string(),
        leverage: v.number(),
        status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
        proState: v.union(v.literal("active"), v.literal("expired"), v.literal("never")),
        proUntil: v.union(v.number(), v.null()),
        createdAt: v.number(),
        lastSeenAt: v.union(v.number(), v.null()),
        tradeCount: v.number(),
        realizedPnl: v.string(),
        openPositions: v.number(),
      }),
      recentTrades: v.array(tradeRowV),
      payments: v.array(v.object({ id: v.id("payments"), plan: v.string(), amount: v.number(), status: v.string(), at: v.number() })),
      notes: v.array(v.object({ body: v.string(), pinned: v.boolean(), at: v.number() })),
    }),
  ),
  handler: async (ctx, { ticketId }) => {
    await requireAdmin(ctx, "support.inbox");
    const t = await ctx.db.get(ticketId);
    if (!t) return null;
    const acc = await accountOr404(ctx, t.accountId);
    const msgs = await ctx.db.query("ticketMessages").withIndex("by_ticket", (q) => q.eq("ticketId", ticketId)).take(500);
    const authors = new Map<Id<"admins">, string>();
    for (const m of msgs) if (m.adminId && !authors.has(m.adminId)) authors.set(m.adminId, (await ctx.db.get(m.adminId))?.name ?? "Support");
    const trades = await ctx.db.query("trades").withIndex("by_account_closedAt", (q) => q.eq("accountId", acc._id)).order("desc").take(5);
    const payments = await ctx.db.query("payments").withIndex("by_account", (q) => q.eq("accountId", acc._id)).order("desc").take(5);
    const notes = await ctx.db.query("adminNotes").withIndex("by_account", (q) => q.eq("accountId", acc._id)).order("desc").take(10);
    const open = await ctx.db.query("positions").withIndex("by_account", (q) => q.eq("accountId", acc._id)).take(500);
    return {
      row: await ticketRow(ctx, t),
      messages: msgs.map((m) => ({ id: m._id, from: m.from, author: m.adminId ? authors.get(m.adminId) ?? null : null, body: m.body, createdAt: m.createdAt })),
      account: {
        balance: acc.balance,
        leverage: acc.leverage,
        status: acc.status,
        proState: proStateOf(acc, Date.now()),
        proUntil: acc.proUntil ?? null,
        createdAt: acc.createdAt ?? Math.floor(acc._creationTime),
        lastSeenAt: acc.lastSeenAt ?? null,
        tradeCount: acc.tradeCount ?? 0,
        realizedPnl: acc.realizedPnl ?? "0.00",
        openPositions: open.length,
      },
      recentTrades: trades.map(tradeRow),
      payments: payments.map((p) => ({ id: p._id, plan: p.plan, amount: p.amount, status: p.status, at: p.paidAt ?? Math.floor(p._creationTime) })),
      notes: notes.sort((a, b) => Number(b.pinned) - Number(a.pinned)).map((n) => ({ body: n.body, pinned: n.pinned, at: n.createdAt })),
    };
  },
});

export const reply = mutation({
  args: { ticketId: v.id("supportTickets"), body: v.string(), status: v.optional(ticketStatus) },
  returns: v.null(),
  handler: async (ctx, { ticketId, body, status }) => {
    const me = await requireAdmin(ctx, "support.inbox");
    const b = body.trim();
    if (b.length < 1 || b.length > 4000) throw invalid("Replies are 1–4000 characters.");
    const t = await ctx.db.get(ticketId);
    if (!t) throw invalid("Ticket not found.");
    const now = Date.now();
    await ctx.db.insert("ticketMessages", { ticketId, from: "admin", adminId: me.admin._id, body: b, createdAt: now });
    const next = status ?? "pending";
    await ctx.db.patch(ticketId, {
      status: next,
      updatedAt: now,
      awaitingAdmin: false,
      firstResponseAt: t.firstResponseAt ?? now,
      assigneeId: t.assigneeId ?? me.admin._id,
    });
    await ctx.db.insert("notifications", {
      accountId: t.accountId,
      kind: "support_reply",
      title: "Support replied",
      body: `Re: ${t.subject}`,
      symbol: null,
      refId: ticketId,
      read: false,
      route: `/support/${ticketId}`,
    });
    await audit(ctx, me, { action: "ticket.reply", targetType: "ticket", targetId: ticketId, before: { status: t.status }, after: { status: next } });
    return null;
  },
});

export const update = mutation({
  args: {
    ticketId: v.id("supportTickets"),
    status: v.optional(ticketStatus),
    priority: v.optional(ticketPriority),
    assigneeId: v.optional(v.union(v.id("admins"), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, { ticketId, ...patch }) => {
    const me = await requireAdmin(ctx, "support.inbox");
    const t = await ctx.db.get(ticketId);
    if (!t) throw invalid("Ticket not found.");
    if (patch.assigneeId) {
      const a = await ctx.db.get(patch.assigneeId);
      if (!a || !a.active) throw invalid("Pick an active admin.");
    }
    const changes = Object.fromEntries(Object.entries(patch).filter(([, val]) => val !== undefined));
    if (Object.keys(changes).length === 0) return null;
    await ctx.db.patch(ticketId, { ...changes, updatedAt: Date.now() });
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, t[k as keyof typeof t] ?? null]));
    await audit(ctx, me, { action: "ticket.update", targetType: "ticket", targetId: ticketId, before, after: changes });
    return null;
  },
});

export const savedReplies = query({
  args: {},
  returns: v.array(v.object({ id: v.id("savedReplies"), title: v.string(), body: v.string() })),
  handler: async (ctx) => {
    await requireAdmin(ctx, "support.inbox");
    return (await ctx.db.query("savedReplies").take(200)).map((r) => ({ id: r._id, title: r.title, body: r.body }));
  },
});

export const saveReply = mutation({
  args: { id: v.optional(v.id("savedReplies")), title: v.string(), body: v.string() },
  returns: v.id("savedReplies"),
  handler: async (ctx, { id, title, body }) => {
    const me = await requireAdmin(ctx, "support.inbox");
    if (title.trim().length < 2 || title.length > 60) throw invalid("Title: 2–60 characters.");
    if (body.trim().length < 2 || body.length > 4000) throw invalid("Reply: 2–4000 characters.");
    if (id) {
      await ctx.db.patch(id, { title: title.trim(), body: body.trim() });
      await audit(ctx, me, { action: "saved_reply.update", targetType: "saved_reply", targetId: id });
      return id;
    }
    const newId = await ctx.db.insert("savedReplies", { title: title.trim(), body: body.trim(), createdBy: me.admin._id });
    await audit(ctx, me, { action: "saved_reply.create", targetType: "saved_reply", targetId: newId });
    return newId;
  },
});

export const deleteReply = mutation({
  args: { id: v.id("savedReplies") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const me = await requireAdmin(ctx, "support.inbox");
    await ctx.db.delete(id);
    await audit(ctx, me, { action: "saved_reply.delete", targetType: "saved_reply", targetId: id });
    return null;
  },
});

/** Active admins who can be assigned tickets. */
export const assignees = query({
  args: {},
  returns: v.array(v.object({ id: v.id("admins"), name: v.string(), role: v.string() })),
  handler: async (ctx) => {
    await requireAdmin(ctx, "support.inbox");
    const rows = await ctx.db.query("admins").take(200);
    return rows.filter((a) => a.active && ["owner", "admin", "support"].includes(a.role)).map((a) => ({ id: a._id, name: a.name, role: a.role }));
  },
});
