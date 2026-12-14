import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, env, internalMutation } from "./_generated/server";
import { isAdminToken, normIssuer, REVERIFY_WINDOW_MIN } from "./lib/auth";
import { verifyClerkToken } from "./lib/clerkJwt";

// Step-up check before withdrawals. The app reverifies the user with Clerk (an emailed code), then
// sends Clerk's fresh session token here. Its `fva` claim says how many minutes ago the code was
// entered; Convex doesn't pass that claim to ctx.auth, so this checks Clerk's signature itself and
// records the time for accounts.withdraw (lib/auth.ts recentlyVerified).

/**
 * Records a recent reverification from a Clerk session token. `ok` is false when the token isn't a
 * valid one for the caller or the code wasn't entered within the window; the withdrawal then asks
 * for a code.
 */
export const confirm = action({
  args: { sessionToken: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, { sessionToken }) => {
    const identity = await ctx.auth.getUserIdentity();
    const issuer = normIssuer(env.CLERK_JWT_ISSUER_DOMAIN);
    if (!identity || isAdminToken(identity) || !issuer || normIssuer(identity.issuer) !== issuer) return { ok: false };
    if (sessionToken.length > 8192) return { ok: false };
    const claims = await verifyClerkToken(sessionToken, issuer);
    // Same Clerk instance and same user as the caller: a token can't vouch for someone else.
    if (!claims || normIssuer(claims.iss) !== issuer || claims.sub !== identity.subject) return { ok: false };
    const fva = claims.fva;
    const minutes = Array.isArray(fva) ? fva[0] : undefined;
    if (typeof minutes !== "number" || minutes < 0 || minutes > REVERIFY_WINDOW_MIN) return { ok: false };
    // fva is measured when the token was issued.
    const issuedAt = typeof claims.iat === "number" ? claims.iat * 1000 : Date.now();
    await ctx.runMutation(internal.stepUp.record, { owner: identity.tokenIdentifier, verifiedAt: issuedAt - minutes * 60_000 });
    return { ok: true };
  },
});

export const record = internalMutation({
  args: { owner: v.string(), verifiedAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { owner, verifiedAt }) => {
    const row = await ctx.db
      .query("stepUps")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .unique();
    const at = Math.min(verifiedAt, Date.now());
    if (!row) await ctx.db.insert("stepUps", { owner, verifiedAt: at });
    else if (at > row.verifiedAt) await ctx.db.patch(row._id, { verifiedAt: at });
    return null;
  },
});
