import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ownedAccount } from "./lib/auth";
import { maskPhone } from "./lib/ids";
import { rateLimiter } from "./lib/limits";
import { ticketCategory, ticketStatus } from "./schema";

// The app's Help & feedback screen: a user's own support tickets. Every function checks that the
// account belongs to the signed-in user.

const fail = (message: string) => ({ ok: false as const, message });

export const create = mutation({
  args: { accountId: v.string(), category: ticketCategory, subject: v.string(), message: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), ticketId: v.id("supportTickets") }), v.object({ ok: v.literal(false), message: v.string() })),
  handler: async (ctx, { accountId, category, subject, message }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const s = subject.trim();
    const m = message.trim();
    if (s.length < 3 || s.length > 100) return fail("Subject: 3–100 characters.");
    if (m.length < 5 || m.length > 4000) return fail("Message: 5–4000 characters.");
    const limit = await rateLimiter.limit(ctx, "ticketCreate", { key: acc._id });
    if (!limit.ok) return fail("You've opened several tickets recently. Please wait a little before opening another.");
    const now = Date.now();
    const ticketId = await ctx.db.insert("supportTickets", {
      accountId: acc._id,
      category,
      subject: s,
      status: "open",
      assigneeId: null,
      priority: category === "pro" ? "high" : "normal",
      createdAt: now,
      updatedAt: now,
      firstResponseAt: null,
      awaitingAdmin: true,
    });
    await ctx.db.insert("ticketMessages", { ticketId, from: "user", adminId: null, body: m, createdAt: now });
    await ctx.db.insert("activity", { kind: "ticket", accountId: acc._id, text: `${maskPhone(acc.phone)} opened a ticket · ${s}`, refId: ticketId });
    return { ok: true as const, ticketId };
  },
});

export const mine = query({
  args: { accountId: v.string() },
  returns: v.array(
    v.object({ id: v.id("supportTickets"), subject: v.string(), category: ticketCategory, status: ticketStatus, updatedAt: v.number(), awaitingUser: v.boolean() }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return [];
    const rows = await ctx.db.query("supportTickets").withIndex("by_account", (q) => q.eq("accountId", acc._id)).order("desc").take(50);
    return rows.map((t) => ({ id: t._id, subject: t.subject, category: t.category, status: t.status, updatedAt: t.updatedAt, awaitingUser: !t.awaitingAdmin && t.status === "pending" }));
  },
});

export const thread = query({
  args: { accountId: v.string(), ticketId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      subject: v.string(),
      status: ticketStatus,
      category: ticketCategory,
      messages: v.array(v.object({ id: v.string(), from: v.union(v.literal("user"), v.literal("admin")), body: v.string(), createdAt: v.number() })),
    }),
  ),
  handler: async (ctx, { accountId, ticketId }) => {
    const acc = await ownedAccount(ctx, accountId);
    const id = ctx.db.normalizeId("supportTickets", ticketId);
    const t = id ? await ctx.db.get(id) : null;
    if (!acc || !t || t.accountId !== acc._id) return null;
    const msgs = await ctx.db.query("ticketMessages").withIndex("by_ticket", (q) => q.eq("ticketId", t._id)).take(500);
    return {
      subject: t.subject,
      status: t.status,
      category: t.category,
      messages: msgs.map((m) => ({ id: m._id, from: m.from, body: m.body, createdAt: m.createdAt })),
    };
  },
});

export const reply = mutation({
  args: { accountId: v.string(), ticketId: v.string(), body: v.string() },
  returns: v.union(v.object({ ok: v.literal(true) }), v.object({ ok: v.literal(false), message: v.string() })),
  handler: async (ctx, { accountId, ticketId, body }) => {
    const acc = await ownedAccount(ctx, accountId);
    const id = ctx.db.normalizeId("supportTickets", ticketId);
    const t = id ? await ctx.db.get(id) : null;
    if (!acc || !t || t.accountId !== acc._id) return fail("Ticket not found.");
    const b = body.trim();
    if (b.length < 1 || b.length > 4000) return fail("Messages are 1–4000 characters.");
    const limit = await rateLimiter.limit(ctx, "ticketMessage", { key: acc._id });
    if (!limit.ok) return fail("You're sending messages too quickly. Please wait a moment.");
    const now = Date.now();
    await ctx.db.insert("ticketMessages", { ticketId: t._id, from: "user", adminId: null, body: b, createdAt: now });
    await ctx.db.patch(t._id, { status: "open", updatedAt: now, awaitingAdmin: true });
    return { ok: true as const };
  },
});
