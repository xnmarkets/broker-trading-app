import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { ConvexError } from "convex/values";
import {
  accountById,
  addFunds as addFundsTx,
  availableOf,
  createAccount,
  reject,
  metrics,
  ordersOf,
  positionsOf,
  resetAccount,
  setLeverage as setLeverageTx,
  transferFunds as transferFundsTx,
  withdrawFunds as withdrawFundsTx,
} from "./lib/engine";
import { isAdminToken, ownedAccount, recentlyVerified, viewerId } from "./lib/auth";
import { getAppConfig } from "./lib/appConfig";
import type { KycState } from "./lib/kyc";
import { DEPOSIT_PAISE_PER_USD, FUNDS_PLAN } from "./billing";
import { MAX_TRADING_WALLETS, SYMBOLS, dec, money } from "@protrade/shared";
import { maskEmail, maskPhone, searchTextOf } from "./lib/ids";
import { emptyBoard, loadMarket, loadPricing, makeMarket } from "./lib/market";
import { withdrawRoutes } from "./lib/withdrawRoutes";

/** Amount shape withdrawFunds accepts; used only to compare with the crypto cap before it runs. */
const AMOUNT_OK = /^\d{1,9}(\.\d{1,2})?$/;
import { customSpreadV, orderV, positionV, rejectV, toOrder, toPosition, toTrade, tradeV } from "./lib/shape";
import { accountType, ledgerType, notificationKind, walletKind } from "./schema";

// Every account belongs to a signed-in user (Clerk email login). Account functions take the
// account id and check ownership; someone else's account looks the same as a missing one.

const okV = v.union(v.object({ ok: v.literal(true) }), rejectV);

/**
 * The signed-in user's account, created on first sign-in. A device that used the app before login
 * existed passes its old account id, and that account (balance, history, Pro) moves to the user,
 * as long as nobody has claimed it yet.
 */
export const claim = mutation({
  args: { deviceAccountId: v.optional(v.string()) },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, { deviceAccountId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in to open your account.");
    if (isAdminToken(identity)) throw new ConvexError("Admin accounts can't open a trading account.");
    const owner = identity.tokenIdentifier;
    const phone = identity.phoneNumber ? { phone: identity.phoneNumber } : {};
    const mine = await ctx.db
      .query("accounts")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_TRADING_WALLETS + 3);
    // Reopen the wallet this device was last trading on, when it is still one of theirs.
    const preferred = mine.find((a) => a._id === deviceAccountId && a.kind !== "fiat");
    const existing = preferred ?? mine.find((a) => a.kind !== "fiat" && !a.demo) ?? mine[0];
    if (existing) {
      // Users from before wallets existed have no fiat wallet; open their cash hub on this sign-in.
      if (!mine.some((a) => a.kind === "fiat")) {
        const signedUpAt = Math.min(...mine.map((a) => a.createdAt ?? a._creationTime));
        await openFiatWallet(ctx, owner, phone, signedUpAt, mine);
      }
      return { id: existing._id };
    }
    const legacy = deviceAccountId ? await accountById(ctx, deviceAccountId) : null;
    // A new live trading wallet starts empty: real money comes in by deposit (to the Fiat Wallet) and
    // transfer. Only the demo wallet gets the practice starting balance (see openDemo).
    const id = legacy && legacy.owner === undefined ? legacy._id : await createAccount(ctx, { funded: false });
    const acc = (await ctx.db.get(id))!;
    await ctx.db.patch(id, { owner, kind: "trading", ...phone, search: searchTextOf({ number: acc.number, owner, ...phone }) });
    const fiat = await openFiatWallet(ctx, owner, phone, undefined, [(await ctx.db.get(id))!]);
    // A device account's own spread settings were keyed by the account; they follow it to its owner.
    const spread = await ctx.db.query("spreadClients").withIndex("by_clientKey", (q) => q.eq("clientKey", id)).unique();
    if (spread) await ctx.db.patch(spread._id, { clientKey: owner, accountId: fiat });
    await ctx.db.insert("activity", {
      kind: "signup",
      accountId: id,
      text: `${identity.phoneNumber ? maskPhone(identity.phoneNumber) : maskEmail(identity.email)} signed up · #${acc.number}`,
      refId: null,
    });
    return { id };
  },
});

/**
 * Opens the user's one fiat wallet: the cash hub deposits land in. Starts empty. `signedUpAt` dates
 * it to when the person actually signed up, which matters for users who predate wallets and get
 * theirs opened on a later sign-in — the sign-up metrics count one fiat wallet per person.
 */
async function openFiatWallet(
  ctx: MutationCtx,
  owner: string,
  phone: { phone?: string },
  signedUpAt?: number,
  siblings: Doc<"accounts">[] = [],
) {
  const id = await createAccount(ctx, { kind: "fiat", label: "Fiat Wallet", funded: false });
  const acc = (await ctx.db.get(id))!;
  await ctx.db.patch(id, {
    owner,
    ...phone,
    ...(signedUpAt === undefined ? {} : { createdAt: signedUpAt }),
    // Verification and Pro are the user's, not the wallet's: the cash hub starts where they are.
    ...ownerStanding(siblings),
    search: searchTextOf({ number: acc.number, owner, ...phone }),
  });
  return id;
}

/** The per-person flags a newly opened wallet inherits, read across the wallets the owner has. */
function ownerStanding(mine: Doc<"accounts">[]): { kycStatus?: KycState; proUntil?: number } {
  // The owner's standing: approved beats a review in progress.
  const kycStatus =
    mine.find((a) => a.kycStatus === "approved")?.kycStatus ?? mine.find((a) => a.kycStatus !== undefined && a.kycStatus !== "none")?.kycStatus;
  const proUntil = mine.reduce<number | undefined>(
    (best, a) => (a.proUntil === undefined ? best : best === undefined ? a.proUntil : Math.max(best, a.proUntil)),
    undefined,
  );
  return { ...(kycStatus ? { kycStatus } : {}), ...(proUntil === undefined ? {} : { proUntil }) };
}

/** Every wallet the signed-in user owns, fiat first and then trading wallets oldest-first. */
async function myWallets(ctx: QueryCtx, owner: string) {
  const rows = await ctx.db
    .query("accounts")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .take(MAX_TRADING_WALLETS + 3);
  return rows.sort((a, b) => {
    if ((a.kind === "fiat") !== (b.kind === "fiat")) return a.kind === "fiat" ? -1 : 1;
    return a._creationTime - b._creationTime;
  });
}

const walletV = v.object({
  id: v.string(),
  number: v.string(),
  kind: walletKind,
  label: v.union(v.string(), v.null()),
  accountType: v.union(accountType, v.null()),
  balance: v.string(),
  equity: v.string(),
  available: v.string(),
  demo: v.boolean(),
  archived: v.boolean(),
  openPositions: v.number(),
  createdAt: v.number(),
});

/**
 * The user's wallets, for the switcher and the transfer From/To pickers. `available` is what can
 * leave each wallet right now, so the transfer sheet can cap the amount without a second call.
 */
export const wallets = query({
  args: {},
  returns: v.array(walletV),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    if (!owner) return [];
    const rows = await myWallets(ctx, owner);
    if (rows.length === 0) return [];
    const held = await Promise.all(rows.map((acc) => (acc.kind === "fiat" ? [] : positionsOf(ctx, acc._id))));
    // Prices matter only to open positions. Without any, leave the board out, so this query
    // doesn't run again on every tick for as long as the app is open.
    const market = held.some((p) => p.length > 0) ? await loadMarket(ctx) : makeMarket(emptyBoard(), Date.now(), await loadPricing(ctx));
    const out = [];
    for (const [i, acc] of rows.entries()) {
      const positions = held[i]!;
      const { m } = await metrics(market, acc, positions);
      out.push({
        id: acc._id,
        number: acc.number,
        kind: acc.kind ?? ("trading" as const),
        label: acc.label ?? null,
        accountType: acc.kind === "fiat" ? null : (acc.accountType ?? null),
        balance: acc.balance,
        equity: m.equity.toFixed(2),
        available: (await availableOf(ctx, market, acc)).toFixed(2),
        demo: acc.demo === true,
        archived: acc.archived === true,
        openPositions: positions.length,
        createdAt: Math.floor(acc._creationTime),
      });
    }
    return out;
  },
});

/** Opens another trading wallet, up to MAX_TRADING_WALLETS. The fiat wallet doesn't count. */
export const createWallet = mutation({
  args: { label: v.optional(v.string()), type: v.optional(accountType) },
  returns: v.union(v.object({ ok: v.literal(true), id: v.string() }), rejectV),
  handler: async (ctx, { label, type }) => {
    const owner = await viewerId(ctx);
    if (!owner) return notMine();
    const mine = await myWallets(ctx, owner);
    const first = mine[0];
    if (!first) return notMine();
    const trading = mine.filter((a) => a.kind !== "fiat" && !a.demo).length;
    if (trading >= MAX_TRADING_WALLETS) {
      return reject("INVALID_REQUEST", `you can have at most ${MAX_TRADING_WALLETS} trading wallets`);
    }
    const name = label?.trim();
    if (name !== undefined && name.length > 40) return reject("INVALID_REQUEST", "name is too long");
    const standing = ownerStanding(mine);
    const id = await createAccount(ctx, {
      kind: "trading",
      funded: false,
      opened: true,
      ...(name ? { label: name } : {}),
    });
    const acc = (await ctx.db.get(id))!;
    const phone = first.phone ? { phone: first.phone } : {};
    await ctx.db.patch(id, {
      owner,
      ...phone,
      ...(type ? { accountType: type } : {}),
      // Verification and Pro are the user's, not the wallet's: a new wallet starts where they are.
      ...standing,
      search: searchTextOf({ number: acc.number, owner, ...phone }),
    });
    return { ok: true as const, id };
  },
});

/** Renames a wallet. An empty name clears it, falling back to the generated label. */
export const renameWallet = mutation({
  args: { accountId: v.string(), label: v.string() },
  returns: okV,
  handler: async (ctx, { accountId, label }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    const name = label.trim();
    if (name.length > 40) return reject("INVALID_REQUEST", "name is too long");
    await ctx.db.patch(acc._id, name ? { label: name } : { label: undefined });
    return { ok: true as const };
  },
});

/**
 * Archives a trading wallet: it moves to the Archive list and can't trade until enabled again. Only
 * an idle wallet (no open positions or orders), and never the user's last wallet of its kind, so
 * there is always one left to trade on.
 */
export const archiveWallet = mutation({
  args: { accountId: v.string() },
  returns: okV,
  handler: async (ctx, { accountId }) => {
    const owner = await viewerId(ctx);
    const acc = await ownedAccount(ctx, accountId);
    if (!owner || !acc) return notMine();
    if (acc.kind === "fiat") return reject("INVALID_REQUEST", "the Fiat Wallet can't be archived");
    if (acc.archived) return { ok: true as const };
    if ((await positionsOf(ctx, acc._id)).length > 0 || (await ordersOf(ctx, acc._id)).length > 0) {
      return { ok: false as const, code: "INVALID_REQUEST" as const, message: "Close its positions and cancel its orders before archiving it." };
    }
    const others = (await myWallets(ctx, owner)).filter(
      (w) => w._id !== acc._id && w.kind !== "fiat" && w.archived !== true && (w.demo === true) === (acc.demo === true),
    );
    if (others.length === 0) {
      return { ok: false as const, code: "INVALID_REQUEST" as const, message: `This is your only ${acc.demo ? "demo" : "live"} wallet, so it can't be archived.` };
    }
    await ctx.db.patch(acc._id, { archived: true });
    return { ok: true as const };
  },
});

/** "Enable": brings an archived wallet back to the user's list, ready to trade. */
export const restoreWallet = mutation({
  args: { accountId: v.string() },
  returns: okV,
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    if (acc.archived) await ctx.db.patch(acc._id, { archived: undefined });
    return { ok: true as const };
  },
});

/** Moves funds between two of the user's own wallets. Both halves commit together or not at all. */
export const transfer = mutation({
  args: { fromAccountId: v.string(), toAccountId: v.string(), amount: v.string() },
  returns: okV,
  handler: async (ctx, { fromAccountId, toAccountId, amount }) => {
    const from = await ownedAccount(ctx, fromAccountId);
    const to = await ownedAccount(ctx, toAccountId);
    if (!from || !to) return notMine();
    if (from.demo || to.demo) return reject("LIVE_ONLY");
    // Money can leave an archived wallet, but not go into one.
    if (to.archived) return { ok: false as const, code: "INVALID_REQUEST" as const, message: "That wallet is archived. Enable it first." };
    return await transferFundsTx(ctx, await loadMarket(ctx), from, to, amount);
  },
});

const notMine = () => reject("NOT_FOUND");

/** Account, open positions and pending orders. Live P/L is computed on the client from the board. */
export const get = query({
  args: { accountId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      id: v.string(),
      number: v.string(),
      kind: walletKind,
      label: v.union(v.string(), v.null()),
      status: v.union(v.literal("ACTIVE"), v.literal("BLOCKED")),
      /** Null until the user picks one (priced as Standard meanwhile). */
      accountType: v.union(accountType, v.null()),
      leverage: v.number(),
      leverageOptions: v.array(v.number()),
      balance: v.string(),
      marginCallLevel: v.string(),
      stopOutLevel: v.string(),
      createdAt: v.number(),
      positions: v.array(positionV),
      orders: v.array(orderV),
      /** Symbols where this client has their own spread (client or group rule); the rest use the board quote. */
      spreads: v.array(customSpreadV),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    const positions = (await positionsOf(ctx, acc._id)).sort((a, b) => b.openedAt - a.openedAt);
    const orders = (await ordersOf(ctx, acc._id)).sort((a, b) => b.createdAt - a.createdAt);
    const spread = await (await loadPricing(ctx)).client(acc._id);
    return {
      id: acc._id,
      number: acc.number,
      kind: acc.kind ?? ("trading" as const),
      label: acc.label ?? null,
      status: acc.status,
      accountType: acc.accountType ?? null,
      leverage: acc.leverage,
      leverageOptions: (await getAppConfig(ctx)).leverageOptions,
      balance: acc.balance,
      marginCallLevel: acc.marginCallLevel,
      stopOutLevel: acc.stopOutLevel,
      createdAt: Math.floor(acc._creationTime),
      positions: positions.map(toPosition),
      orders: orders.map(toOrder),
      spreads: SYMBOLS.map((s) => spread.custom(s.symbol)).filter((s) => s !== null),
    };
  },
});

/**
 * Picks the account type (Standard, Zero Spread, Raw Spread). Positions and pending orders are
 * priced on the type they opened under, so switching needs none open.
 */
export const setAccountType = mutation({
  args: { accountId: v.string(), type: accountType },
  returns: okV,
  handler: async (ctx, { accountId, type }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    if (acc.status !== "ACTIVE") return reject("ACCOUNT_BLOCKED");
    if (acc.accountType === type) return { ok: true as const };
    const busy = (await positionsOf(ctx, acc._id)).length > 0 || (await ordersOf(ctx, acc._id)).length > 0;
    if (busy) return reject("INVALID_REQUEST", "close your open positions and pending orders before switching account type");
    await ctx.db.patch(acc._id, { accountType: type });
    return { ok: true as const };
  },
});

export const setLeverage = mutation({
  args: { accountId: v.string(), leverage: v.number() },
  returns: okV,
  handler: async (ctx, { accountId, leverage }) =>
    (await ownedAccount(ctx, accountId)) ? await setLeverageTx(ctx, accountId, leverage) : notMine(),
});

/** Free top-up, for tests and tooling only: users deposit over UPI (billing.createUpiDepositOrder). */
export const addFunds = internalMutation({
  args: { accountId: v.string(), amount: v.string() },
  returns: okV,
  handler: async (ctx, { accountId, amount }) => await addFundsTx(ctx, accountId, amount),
});

/**
 * Withdraws to one of the user's saved bank accounts (payouts.add) or USDT addresses (payouts.addCrypto). Both ids are optional
 * only so an older app gets a readable message instead of a validation error.
 */
export const withdraw = mutation({
  // Exactly one destination: a saved bank account or a saved USDT address. Which ones are allowed
  // depends on how the user deposited (lib/withdrawRoutes.ts).
  args: { accountId: v.string(), amount: v.string(), payoutAccountId: v.optional(v.id("payoutAccounts")), cryptoPayoutId: v.optional(v.id("cryptoPayouts")) },
  returns: okV,
  handler: async (ctx, { accountId, amount, payoutAccountId, cryptoPayoutId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc || !acc.owner) return notMine();
    if (acc.demo) return reject("LIVE_ONLY");
    // Step-up check: money leaves only if the user entered an emailed code in the last few minutes.
    if (!(await recentlyVerified(ctx))) return reject("REVERIFY_REQUIRED");
    const bad = (message: string) => ({ ok: false as const, code: "INVALID_REQUEST" as const, message });
    if (payoutAccountId && cryptoPayoutId) return bad("Pick one place to withdraw to.");
    const routes = await withdrawRoutes(ctx, acc.owner);
    if (cryptoPayoutId) {
      if (!routes.crypto) return bad("Crypto withdrawals are only for money deposited by crypto. Withdraw to your bank account.");
      const wallet = await ctx.db.get(cryptoPayoutId);
      if (!wallet || wallet.owner !== acc.owner) return bad("That USDT address is no longer saved. Pick another one.");
      if (routes.cryptoMax !== null && AMOUNT_OK.test(amount) && dec(amount).gt(routes.cryptoMax)) {
        return bad(
          dec(routes.cryptoMax).lte(0)
            ? "You've already withdrawn all your crypto deposits by crypto. Withdraw the rest to your bank account."
            : `You can withdraw up to $${routes.cryptoMax} by crypto (what you deposited in USDT). Withdraw the rest to your bank account.`,
        );
      }
      return await withdrawFundsTx(ctx, await loadMarket(ctx), accountId, amount, { kind: "crypto", wallet });
    }
    if (!routes.bank) return bad("You deposited by crypto, so withdrawals go to a USDT address. Add one to withdraw.");
    const payout = payoutAccountId ? await ctx.db.get(payoutAccountId) : null;
    if (!payout || payout.owner !== acc.owner) {
      return bad(payoutAccountId ? "That bank account is no longer saved. Pick another one." : "Add a bank account to withdraw to.");
    }
    return await withdrawFundsTx(ctx, await loadMarket(ctx), accountId, amount, { kind: "bank", payout });
  },
});

/**
 * The user's practice wallet, opened (with the demo starting balance) the first time they switch
 * to demo. It is isolated from live money: no deposits, withdrawals or transfers in or out.
 */
export const openDemo = mutation({
  args: {},
  returns: v.union(v.object({ ok: v.literal(true), id: v.string() }), rejectV),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    if (!owner) return notMine();
    const mine = await myWallets(ctx, owner);
    const existing = mine.find((a) => a.demo);
    if (existing) return { ok: true as const, id: existing._id };
    const first = mine[0];
    if (!first) return notMine();
    const id = await createAccount(ctx, { kind: "trading", label: "Demo", funded: true, opened: true });
    const acc = (await ctx.db.get(id))!;
    const phone = first.phone ? { phone: first.phone } : {};
    await ctx.db.patch(id, { owner, ...phone, demo: true, ...ownerStanding(mine), search: searchTextOf({ number: acc.number, owner, ...phone }) });
    return { ok: true as const, id };
  },
});

export const reset = mutation({
  args: { accountId: v.string(), balance: v.optional(v.string()) },
  returns: okV,
  handler: async (ctx, { accountId, balance }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return notMine();
    // Reset sets the balance to any amount the user picks: practice money only. On a live wallet it
    // would create balance from nothing (which could then be withdrawn). Admins reset live wallets
    // through admin.users, with an audit trail.
    if (!acc.demo) {
      return { ok: false as const, code: "INVALID_REQUEST" as const, message: "Reset is only available on your demo account." };
    }
    if (balance !== undefined && !/^\d{1,7}(\.\d{1,2})?$/.test(balance)) {
      return { ok: false as const, code: "INVALID_REQUEST", message: "Invalid balance" };
    }
    return await resetAccount(ctx, await loadMarket(ctx), accountId, balance);
  },
});

export const trades = query({
  args: { accountId: v.string(), from: v.optional(v.number()) },
  returns: v.array(tradeV),
  handler: async (ctx, { accountId, from }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return [];
    const rows = await ctx.db
      .query("trades")
      .withIndex("by_account_closedAt", (q) => q.eq("accountId", acc._id).gte("closedAt", from ?? 0))
      .order("desc")
      .take(500);
    return rows.map(toTrade);
  },
});

export const ledger = query({
  args: { accountId: v.string() },
  returns: v.array(
    v.object({
      id: v.string(),
      type: ledgerType,
      amount: v.string(),
      balanceAfter: v.string(),
      refId: v.union(v.string(), v.null()),
      note: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return [];
    const rows = await ctx.db
      .query("ledger")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(200);
    return rows.map((r) => ({
      id: r._id,
      type: r.type,
      amount: r.amount,
      balanceAfter: r.balanceAfter,
      refId: r.refId,
      note: r.note,
      createdAt: Math.floor(r._creationTime),
    }));
  },
});

const fundingStatus = v.union(v.literal("successful"), v.literal("pending"), v.literal("failed"));

const fundingItemV = v.object({
  id: v.string(),
  kind: v.union(v.literal("deposit"), v.literal("withdrawal")),
  status: fundingStatus,
  /** Always positive; `kind` carries the direction. */
  amount: v.string(),
  walletNumber: v.string(),
  method: v.union(v.string(), v.null()),
  note: v.union(v.string(), v.null()),
  createdAt: v.number(),
});

/** Ledger rows per wallet read for the funding history. Deep enough to cover a long-lived account. */
const FUNDING_SCAN = 300;

/**
 * Wallet → History: every deposit and withdrawal across the user's wallets, newest first, with what
 * the successful ones add up to.
 *
 * Money that actually moved is in the ledger, so that is where the successful rows and both totals
 * come from. A deposit still being paid for, or one whose payment failed, never reaches the ledger;
 * those are read from the payments table so the user can tell a pending deposit from a lost one.
 */
export const funding = query({
  args: {},
  returns: v.object({
    totals: v.object({ deposits: v.string(), withdrawals: v.string() }),
    items: v.array(fundingItemV),
  }),
  handler: async (ctx) => {
    const owner = await viewerId(ctx);
    const empty = { totals: { deposits: "0.00", withdrawals: "0.00" }, items: [] };
    if (!owner) return empty;
    // The demo account is practice money with its own history; keep it out of the live wallets' list.
    const wallets = (await myWallets(ctx, owner)).filter((w) => w.demo !== true);
    if (wallets.length === 0) return empty;

    let deposits = dec(0);
    let withdrawals = dec(0);
    const items: Infer<typeof fundingItemV>[] = [];

    for (const acc of wallets) {
      const rows = await ctx.db
        .query("ledger")
        .withIndex("by_account", (q) => q.eq("accountId", acc._id))
        .order("desc")
        .take(FUNDING_SCAN);
      for (const r of rows) {
        if (r.type !== "DEPOSIT" && r.type !== "WITHDRAWAL") continue;
        // Withdrawals are stored negative; the screen shows the size and the direction separately.
        const amount = money(dec(r.amount).abs());
        // Only real deposits (backed by a payment, refId set) count towards the total; the virtual
        // starting balance and "Funds added" credits stay in the list but aren't money paid in.
        // A withdrawal is pending until an admin pays it out; a rejected one was returned to the
        // wallet. Only paid ones count towards the total withdrawn.
        const status =
          r.type === "WITHDRAWAL" && r.withdrawal === "pending"
            ? ("pending" as const)
            : r.type === "WITHDRAWAL" && r.withdrawal === "rejected"
              ? ("failed" as const)
              : ("successful" as const);
        if (r.type === "DEPOSIT") {
          if (r.refId !== null) deposits = deposits.plus(amount);
        }
        else if (status === "successful") withdrawals = withdrawals.plus(amount);
        items.push({
          id: r._id,
          kind: r.type === "DEPOSIT" ? ("deposit" as const) : ("withdrawal" as const),
          status,
          amount,
          walletNumber: acc.number,
          method: null,
          note: status === "failed" ? `Returned to wallet · ${r.rejectReason ?? "rejected"}` : r.note,
          createdAt: Math.floor(r.at ?? r._creationTime),
        });
      }

      // Deposits that haven't been credited: still paying (created) or the payment failed. A paid
      // one is already in the ledger above, so taking it here too would show it twice.
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_account", (q) => q.eq("accountId", acc._id))
        .order("desc")
        .take(FUNDING_SCAN);
      for (const p of payments) {
        if (p.plan !== FUNDS_PLAN) continue;
        if (p.status !== "created" && p.status !== "failed") continue;
        items.push({
          id: p._id,
          kind: "deposit" as const,
          status: p.status === "created" ? ("pending" as const) : ("failed" as const),
          amount: money(p.credit ?? dec(p.amount).div(DEPOSIT_PAISE_PER_USD)),
          walletNumber: acc.number,
          method: p.method,
          note: p.status === "created" ? "Payment in progress" : "Payment failed",
          createdAt: Math.floor(p.createdAt ?? p._creationTime),
        });
      }
    }

    items.sort((a, b) => b.createdAt - a.createdAt);
    return { totals: { deposits: money(deposits), withdrawals: money(withdrawals) }, items };
  },
});

/**
 * The accounts whose notifications make up this account's inbox. Deposits and withdrawals happen on
 * the owner's Fiat Wallet, which the app never selects, so a live trading account's inbox also shows
 * the Fiat Wallet's notices. A demo account keeps its own inbox.
 */
async function inboxAccounts(ctx: QueryCtx, acc: Doc<"accounts">): Promise<Id<"accounts">[]> {
  if (acc.demo === true || acc.kind === "fiat" || acc.owner === undefined) return [acc._id];
  const fiat = (await myWallets(ctx, acc.owner)).find((w) => w.kind === "fiat");
  return fiat ? [acc._id, fiat._id] : [acc._id];
}

export const notifications = query({
  args: { accountId: v.string() },
  returns: v.object({
    unread: v.number(),
    items: v.array(
      v.object({
        id: v.string(),
        kind: notificationKind,
        title: v.string(),
        body: v.string(),
        symbol: v.union(v.string(), v.null()),
        refId: v.union(v.string(), v.null()),
        route: v.union(v.string(), v.null()),
        createdAt: v.number(),
        read: v.boolean(),
      }),
    ),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return { unread: 0, items: [] };
    const rows = [];
    let unreadCount = 0;
    for (const id of await inboxAccounts(ctx, acc)) {
      rows.push(
        ...(await ctx.db
          .query("notifications")
          .withIndex("by_account", (q) => q.eq("accountId", id))
          .order("desc")
          .take(60)),
      );
      unreadCount += (
        await ctx.db
          .query("notifications")
          .withIndex("by_account_read", (q) => q.eq("accountId", id).eq("read", false))
          .take(100)
      ).length;
    }
    rows.sort((a, b) => b._creationTime - a._creationTime);
    rows.splice(60);
    return {
      unread: Math.min(unreadCount, 100),
      items: rows.map((n) => ({
        id: n._id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        symbol: n.symbol,
        refId: n.refId,
        route: n.route ?? null,
        createdAt: Math.floor(n._creationTime),
        read: n.read,
      })),
    };
  },
});

export const markRead = mutation({
  args: { accountId: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return null;
    for (const id of await inboxAccounts(ctx, acc)) {
      const unread = await ctx.db
        .query("notifications")
        .withIndex("by_account_read", (q) => q.eq("accountId", id).eq("read", false))
        .take(200);
      for (const n of unread) await ctx.db.patch(n._id, { read: true });
    }
    return null;
  },
});
