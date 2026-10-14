import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { audit, invalid } from "./lib";

/**
 * Creates the first Owner. Works only while no admin exists. Run it once per deployment:
 *   npx convex run admin/bootstrap:createOwner '{"email":"you@example.com","name":"Your Name"}'
 * then invite that email in the XN Markets Admin Clerk app and sign in.
 */
export const createOwner = internalMutation({
  args: { email: v.string(), name: v.optional(v.string()) },
  returns: v.id("admins"),
  handler: async (ctx, { email, name }) => {
    if (await ctx.db.query("admins").first()) throw invalid("An admin already exists; invite more from the admin site.");
    const clean = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw invalid("That doesn't look like an email address.");
    const id = await ctx.db.insert("admins", {
      email: clean,
      name: name?.trim() || clean.split("@")[0]!,
      role: "owner",
      active: true,
      invitedBy: null,
      createdAt: Date.now(),
      lastSeenAt: null,
    });
    await audit(ctx, { system: "bootstrap" }, { action: "admin.bootstrap", targetType: "admin", targetId: id, after: { email: clean, role: "owner" } });
    return id;
  },
});
