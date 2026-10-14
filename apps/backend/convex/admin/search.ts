import { v } from "convex/values";
import { query } from "../_generated/server";
import { maskPhone } from "../lib/ids";
import { requireAdmin } from "./lib";
import { can } from "./permissions";

// The ⌘K palette: users by account number, phone or Clerk id; payments by order / payment id;
// tickets by id. Pages and quick actions are matched on the client.

export const search = query({
  args: { q: v.string() },
  returns: v.object({
    users: v.array(v.object({ id: v.id("accounts"), number: v.string(), phone: v.string(), status: v.string() })),
    payments: v.array(v.object({ id: v.id("payments"), orderId: v.string(), paymentId: v.union(v.string(), v.null()), amount: v.number(), status: v.string() })),
    tickets: v.array(v.object({ id: v.id("supportTickets"), subject: v.string(), status: v.string() })),
  }),
  handler: async (ctx, { q }) => {
    const me = await requireAdmin(ctx, "dashboard.view");
    const term = q.trim().replace(/^[#+]/, "");
    const empty = { users: [], payments: [], tickets: [] };
    if (term.length < 2) return empty;
    const users = [];
    const exact = await ctx.db.query("accounts").withIndex("by_number", (x) => x.eq("number", term)).unique();
    if (exact) users.push(exact);
    const compact = term.replace(/\s+/g, "");
    if (/^[\w-]{3,}$/.test(compact)) {
      for (const a of await ctx.db.query("accounts").withSearchIndex("search", (x) => x.search("search", compact)).take(6)) {
        if (!users.some((u) => u._id === a._id)) users.push(a);
      }
    }
    const payments = [];
    if (can(me.role, "payments.view")) {
      if (term.startsWith("order_")) {
        const p = await ctx.db.query("payments").withIndex("by_order", (x) => x.eq("orderId", term)).unique();
        if (p) payments.push(p);
      } else if (term.startsWith("pay_")) {
        payments.push(...(await ctx.db.query("payments").withIndex("by_payment", (x) => x.eq("paymentId", term)).take(3)));
      }
    }
    const tickets = [];
    if (can(me.role, "support.inbox")) {
      const id = ctx.db.normalizeId("supportTickets", term);
      const t = id ? await ctx.db.get(id) : null;
      if (t) tickets.push(t);
    }
    return {
      users: users.slice(0, 6).map((a) => ({ id: a._id, number: a.number, phone: maskPhone(a.phone), status: a.status })),
      payments: payments.map((p) => ({ id: p._id, orderId: p.orderId, paymentId: p.paymentId, amount: p.amount, status: p.status })),
      tickets: tickets.map((t) => ({ id: t._id, subject: t.subject, status: t.status })),
    };
  },
});
