import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { viewerId } from "./lib/auth";
import { cleanCryptoAddress, cleanPayoutAccount } from "./lib/upi";
import { withdrawRoutes } from "./lib/withdrawRoutes";

// The bank accounts a user withdraws to. They belong to the signed-in user (not to one wallet), and
// a withdrawal must name one of them (accounts.withdraw).

/** How many payout accounts one user can keep. */
export const MAX_PAYOUT_ACCOUNTS = 5;

const payoutAccountV = v.object({
  id: v.id("payoutAccounts"),
  holder: v.string(),
  accountNumber: v.string(),
  ifsc: v.string(),
  createdAt: v.number(),
});

/** The signed-in user's payout accounts, oldest first. */
export const list = query({
  args: {},
  returns: v.array(payoutAccountV),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    if (!owner) return [];
    const rows = await ctx.db
      .query("payoutAccounts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_PAYOUT_ACCOUNTS);
    return rows.map((r) => ({ id: r._id, holder: r.holder, accountNumber: r.accountNumber, ifsc: r.ifsc, createdAt: Math.floor(r._creationTime) }));
  },
});

/** Adds a bank account to withdraw to. The account number is sent twice and must match. */
export const add = mutation({
  args: { holder: v.string(), accountNumber: v.string(), confirmAccountNumber: v.string(), ifsc: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), id: v.id("payoutAccounts") }), v.object({ ok: v.literal(false), message: v.string() })),
  handler: async (ctx, args) => {
    const owner = await viewerId(ctx);
    if (!owner) return { ok: false as const, message: "Sign in to add a bank account." };
    const r = cleanPayoutAccount(args);
    if (!r.ok) return { ok: false as const, message: r.message };
    const existing = await ctx.db
      .query("payoutAccounts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_PAYOUT_ACCOUNTS);
    const same = existing.find((e) => e.accountNumber === r.account.accountNumber && e.ifsc === r.account.ifsc);
    if (same) return { ok: false as const, message: "This bank account is already saved." };
    if (existing.length >= MAX_PAYOUT_ACCOUNTS) return { ok: false as const, message: `You can save up to ${MAX_PAYOUT_ACCOUNTS} bank accounts. Remove one first.` };
    const id = await ctx.db.insert("payoutAccounts", { owner, ...r.account });
    return { ok: true as const, id };
  },
});

/** Removes one of the user's payout accounts. Past withdrawals keep their note. */
export const remove = mutation({
  args: { id: v.id("payoutAccounts") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const owner = await viewerId(ctx);
    const row = await ctx.db.get(id);
    if (owner && row?.owner === owner) await ctx.db.delete(id);
    return null;
  },
});

// ---------------- crypto (USDT) payout addresses ----------------
// Users who deposited by crypto withdraw to a USDT address instead of (or as well as) a bank
// account; lib/withdrawRoutes.ts decides which is open and how much can go to USDT.

/** How many USDT addresses one user can keep. */
export const MAX_CRYPTO_PAYOUTS = 5;

const cryptoPayoutV = v.object({
  id: v.id("cryptoPayouts"),
  network: v.string(),
  address: v.string(),
  createdAt: v.number(),
});

/** The signed-in user's USDT payout addresses, oldest first. */
export const listCrypto = query({
  args: {},
  returns: v.array(cryptoPayoutV),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    if (!owner) return [];
    const rows = await ctx.db
      .query("cryptoPayouts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_CRYPTO_PAYOUTS);
    return rows.map((r) => ({ id: r._id, network: r.network, address: r.address, createdAt: Math.floor(r._creationTime) }));
  },
});

/** Adds a USDT address to withdraw to. The address is sent twice and must match. */
export const addCrypto = mutation({
  args: { network: v.string(), address: v.string(), confirmAddress: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), id: v.id("cryptoPayouts") }), v.object({ ok: v.literal(false), message: v.string() })),
  handler: async (ctx, args) => {
    const owner = await viewerId(ctx);
    if (!owner) return { ok: false as const, message: "Sign in to add a USDT address." };
    const r = cleanCryptoAddress(args);
    if (!r.ok) return { ok: false as const, message: r.message };
    if (args.confirmAddress.trim() !== r.wallet.address) return { ok: false as const, message: "The addresses don’t match." };
    const existing = await ctx.db
      .query("cryptoPayouts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_CRYPTO_PAYOUTS);
    if (existing.some((e) => e.network === r.wallet.network && e.address === r.wallet.address)) return { ok: false as const, message: "This address is already saved." };
    if (existing.length >= MAX_CRYPTO_PAYOUTS) return { ok: false as const, message: `You can save up to ${MAX_CRYPTO_PAYOUTS} USDT addresses. Remove one first.` };
    const id = await ctx.db.insert("cryptoPayouts", { owner, ...r.wallet });
    return { ok: true as const, id };
  },
});

/** Removes one of the user's USDT addresses. Past withdrawals keep their copy. */
export const removeCrypto = mutation({
  args: { id: v.id("cryptoPayouts") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const owner = await viewerId(ctx);
    const row = await ctx.db.get(id);
    if (owner && row?.owner === owner) await ctx.db.delete(id);
    return null;
  },
});

/** Where the signed-in user may withdraw to now: bank, USDT, and the most that can go to USDT. */
export const routes = query({
  args: {},
  returns: v.object({ bank: v.boolean(), crypto: v.boolean(), cryptoMax: v.union(v.string(), v.null()) }),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    if (!owner) return { bank: true, crypto: false, cryptoMax: null };
    return await withdrawRoutes(ctx, owner);
  },
});
