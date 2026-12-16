import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { extendPro, formatDay } from "./lib/billing";
import { patchAccount, recordPaidPayment } from "./lib/aggregates";
import { patchOwned } from "./lib/owner";
import { needsKyc } from "./lib/kyc";
import { getAppConfig } from "./lib/appConfig";
import { ownedAccount, viewerId } from "./lib/auth";
import { accountById, ledger, notify } from "./lib/engine";
import { emailUser } from "./lib/email";
import { maskPhone } from "./lib/ids";
import { allPlans, checkCoupon, planByCode } from "./lib/plans";
import { D, dec, money } from "@protrade/shared";
import { bankAccountV, cryptoDepositV, paymentFields, paymentStatus } from "./schema";
import { depositRate, withdrawRate, normalizeTxHash, normalizeUtr, PROOF_MAX_BYTES, PROOF_TYPES, UPI_ORDER_TTL_MS, upiConfig, upiLink, upiRef, type UpiConfig } from "./lib/upi";
import { rateLimiter } from "./lib/limits";
import { CRYPTO_MAX_USD, DEFAULT_LIMITS, DEPOSIT_MAX_INR, limitsFor, minInrFor, platformLimits, type ClientLimits } from "./lib/clientLimits";

// Every payment is direct UPI, no gateway. The app asks for an order (createUpiOrder for Pro,
// createUpiDepositOrder for funds) and opens a upi://pay link to our merchant VPA. After paying, the
// user submits the 12-digit UTR (submitUtr). An admin finds that UTR in the merchant statement and
// approves it (admin.payments.upiApprove → markPaid), which activates Pro or credits the funds.

const failV = v.object({ ok: v.literal(false), message: v.string() });
const paymentDocV = v.object({ _id: v.id("payments"), _creationTime: v.number(), ...paymentFields });
const fail = (message: string) => ({ ok: false as const, message });
type Fail = ReturnType<typeof fail>;
const upiMinUsd = (lim: ClientLimits) => lim.upiMinUsd ?? (DEFAULT_LIMITS.upiMinUsd as number);
const cryptoMinUsd = (lim: ClientLimits) => lim.cryptoMinUsd ?? (DEFAULT_LIMITS.cryptoMinUsd as number);

/** Orders an account may create per hour, so a stuck client can't pile up open orders. */
const MAX_ORDERS_PER_HOUR = 10;
/** `plan` of a payment that buys virtual demo funds instead of Pro. */
export const FUNDS_PLAN = "funds";
/**
 * Paise per $1 on deposits made before the rupee deposit flow (their rows have no `credit`). New
 * deposits are entered in rupees and credited at the admin-set rate (lib/upi.ts depositRate).
 */
export const DEPOSIT_PAISE_PER_USD = 1;

/** Active plans from the `plans` table (the admin edits them), in display order. */
export const plans = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    couponsEnabled: v.boolean(),
    /** Where UPI payments go (null = payments off). */
    upi: v.union(v.null(), v.object({ vpa: v.string(), payee: v.string(), qrUrl: v.union(v.string(), v.null()), bank: v.union(bankAccountV, v.null()) })),
    plans: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        days: v.number(),
        amount: v.number(),
        currency: v.literal("INR"),
        badge: v.union(v.string(), v.null()),
        featureBullets: v.array(v.string()),
      }),
    ),
  }),
  handler: async (ctx) => {
    const app = await getAppConfig(ctx);
    const upi = upiConfig(app);
    const enabled = app.proEnabled && upi !== null;
    return {
      enabled,
      couponsEnabled: app.couponsEnabled,
      upi: enabled && upi ? { ...upi, qrUrl: app.upiQrId ? await ctx.storage.getUrl(app.upiQrId) : null, bank: app.bankAccount ?? null } : null,
      plans: (await allPlans(ctx))
        .filter((p) => p.active)
        .map((p) => ({
          id: p.code,
          label: p.name,
          days: p.durationDays,
          amount: p.priceInr,
          currency: "INR" as const,
          badge: p.badge,
          featureBullets: p.featureBullets,
        })),
    };
  },
});

/** The price of a plan with a coupon applied, for the Pro screen. */
export const previewCoupon = query({
  args: { accountId: v.string(), plan: v.string(), code: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), amount: v.number(), discount: v.number(), code: v.string() }),
    failV,
  ),
  handler: async (ctx, { accountId, plan, code }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    if (!(await getAppConfig(ctx)).couponsEnabled) return fail("Coupons aren’t available right now.");
    const p = await planByCode(ctx, plan);
    if (!p || !p.active) return fail("That plan isn’t available.");
    const res = await checkCoupon(ctx, code, p, acc._id, Date.now());
    return res.ok ? { ok: true as const, amount: res.amount, discount: res.discount, code: res.coupon.code } : fail(res.message);
  },
});

const upiOrderV = v.object({
  orderId: v.string(),
  plan: v.string(),
  amount: v.number(),
  createdAt: v.number(),
  state: v.union(v.literal("awaiting_utr"), v.literal("review"), v.literal("rejected")),
  utr: v.union(v.string(), v.null()),
  reason: v.union(v.string(), v.null()),
  link: v.union(v.string(), v.null()),
  /** Funds orders: virtual USD it credits. */
  credit: v.union(v.string(), v.null()),
  /** "crypto" for a USDT deposit (its `utr` is the transaction hash); otherwise UPI / bank transfer. */
  method: v.union(v.string(), v.null()),
});

type UpiOrder = typeof upiOrderV.type;

function upiOrdersOf(rows: Doc<"payments">[], now: number, cfg: UpiConfig | null): UpiOrder[] {
  return rows
    .filter((r) => r.provider === "upi" && r.dismissedAt === undefined)
    .flatMap((r): UpiOrder[] => {
      const base = {
        orderId: r.orderId,
        plan: r.plan,
        amount: r.amount,
        createdAt: r._creationTime,
        utr: r.utr ?? null,
        reason: r.rejectReason ?? null,
        credit: r.credit ?? null,
        method: r.method,
      };
      if (r.status === "created" && r.utr) return [{ ...base, state: "review" as const, link: null }];
      if (r.status === "created" && now - r._creationTime < UPI_ORDER_TTL_MS)
        return [{ ...base, state: "awaiting_utr" as const, link: cfg ? upiLink(cfg, r.amount, r.orderId, r.plan === FUNDS_PLAN ? "Deposit" : "Pro") : null }];
      if (r.status === "failed" && r.rejectReason && now - r._creationTime < 7 * 86_400_000) return [{ ...base, state: "rejected" as const, link: null }];
      return [];
    })
    .slice(0, 10);
}

/** Pro expiry, paid receipts and open UPI orders (Pro and deposits) for an account. */
export const status = query({
  args: { accountId: v.string() },
  returns: v.object({
    proUntil: v.union(v.number(), v.null()),
    receipts: v.array(
      v.object({
        id: v.string(),
        plan: v.string(),
        amount: v.number(),
        currency: v.literal("INR"),
        paymentId: v.union(v.string(), v.null()),
        method: v.union(v.string(), v.null()),
        paidAt: v.number(),
        status: paymentStatus,
        amountRefunded: v.number(),
      }),
    ),
    /** Open UPI orders, Pro and deposits ("funds"): waiting for a UTR, under review, or rejected (last 7 days). */
    upiOrders: v.array(upiOrderV),
  }),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return { proUntil: null, receipts: [], upiOrders: [] };
    const rows = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(100);
    return {
      proUntil: acc.proUntil ?? null,
      receipts: rows
        .filter((r) => r.plan !== FUNDS_PLAN && r.paidAt !== null && r.status !== "created" && r.status !== "failed")
        .map((r) => ({
          id: r._id,
          plan: r.plan,
          amount: r.amount,
          currency: r.currency,
          paymentId: r.paymentId,
          method: r.method,
          paidAt: r.paidAt ?? r._creationTime,
          status: r.status,
          amountRefunded: r.amountRefunded ?? 0,
        })),
      upiOrders: upiOrdersOf(rows, Date.now(), upiConfig(await getAppConfig(ctx))),
    };
  },
});

/** Whether deposits can be paid right now, and their price, for the wallet's deposit sheet. */
export const depositInfo = query({
  /** The wallet being funded (the fiat wallet). Its owner's own limits apply; without it, the defaults. */
  args: { accountId: v.optional(v.string()) },
  returns: v.object({
    enabled: v.boolean(),
    /** Merchant UPI ID deposits are paid to. */
    vpa: v.union(v.string(), v.null()),
    /** Payee name sent in the UPI link. */
    payee: v.union(v.string(), v.null()),
    /** Payment QR image, if an admin uploaded one. */
    qrUrl: v.union(v.string(), v.null()),
    /** Bank account to pay into instead of UPI, if an admin set one. */
    bank: v.union(bankAccountV, v.null()),
    /** Rupees per $1 credited. */
    inrPerUsd: v.string(),
    /** Rupees paid out per $1 withdrawn. */
    withdrawInrPerUsd: v.string(),
    /** Fewest rupees accepted: the client's UPI minimum (default $25) at the current deposit rate. */
    minInr: v.number(),
    maxInr: v.number(),
    /** Smallest UPI deposit and smallest withdrawal, in dollars. */
    minUsd: v.number(),
    minWithdrawUsd: v.number(),
    /** Largest withdrawal, in dollars, or null for no limit. */
    maxWithdrawUsd: v.union(v.number(), v.null()),
    /** Smallest and largest crypto deposit, in USDT. */
    cryptoMinUsd: v.number(),
    cryptoMaxUsd: v.number(),
    /** Smallest deposit / transfer into a trading wallet of each type, in dollars. */
    tradingMinUsd: v.object({ standard: v.number(), zero: v.number(), raw: v.number() }),
    /** USDT address for crypto deposits (1 USDT = $1), or null when an admin hasn't set one. */
    crypto: v.union(cryptoDepositV, v.null()),
    /** Crypto deposit QR image an admin uploaded, or null (the app builds one from the address). */
    cryptoQrUrl: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, { accountId }) => {
    const app = await getAppConfig(ctx);
    const upi = upiConfig(app);
    const qrUrl = upi && app.upiQrId ? await ctx.storage.getUrl(app.upiQrId) : null;
    const acc = accountId ? await ownedAccount(ctx, accountId) : null;
    const lim = acc ? await limitsFor(ctx, acc) : await platformLimits(ctx);
    const upiMin = upiMinUsd(lim);
    return {
      enabled: upi !== null,
      vpa: upi?.vpa ?? null,
      payee: upi?.payee ?? null,
      qrUrl,
      bank: upi ? (app.bankAccount ?? null) : null,
      inrPerUsd: depositRate(app),
      withdrawInrPerUsd: withdrawRate(app),
      minInr: minInrFor(upiMin, depositRate(app)),
      maxInr: lim.upiMaxInr ?? DEPOSIT_MAX_INR,
      minUsd: upiMin,
      minWithdrawUsd: lim.withdrawMinUsd ?? (DEFAULT_LIMITS.withdrawMinUsd as number),
      maxWithdrawUsd: lim.withdrawMaxUsd,
      cryptoMinUsd: cryptoMinUsd(lim),
      cryptoMaxUsd: lim.cryptoMaxUsd ?? CRYPTO_MAX_USD,
      tradingMinUsd: { standard: lim.standardMinUsd ?? 0, zero: lim.zeroMinUsd ?? 0, raw: lim.rawMinUsd ?? 0 },
      crypto: app.cryptoDeposit ?? null,
      cryptoQrUrl: app.cryptoDeposit && app.cryptoQrId ? await ctx.storage.getUrl(app.cryptoQrId) : null,
    };
  },
});

type OrderGuard =
  | null
  | { ok: false; message: string }
  | {
      ok: true;
      id: Id<"accounts">;
      recentOrders: number;
      amount: number;
      listAmount: number;
      days: number;
      label: string;
      couponId: Id<"coupons"> | null;
      couponCode: string | null;
    };

/**
 * Starts a direct UPI order for Pro: a row with a readable reference, and the upi://pay link the app
 * opens. Nothing activates until the user submits the UTR and an admin approves it.
 */
export const createUpiOrder = action({
  args: { accountId: v.string(), plan: v.string(), couponCode: v.optional(v.string()) },
  returns: v.union(
    v.object({ ok: v.literal(true), orderId: v.string(), amount: v.number(), vpa: v.string(), payee: v.string(), link: v.string() }),
    failV,
  ),
  handler: async (ctx, { accountId, plan, couponCode }): Promise<
    { ok: true; orderId: string; amount: number; vpa: string; payee: string; link: string } | Fail
  > => {
    const upi: UpiConfig | null = await ctx.runQuery(internal.billing.upiSettings, {});
    if (!upi) return fail("UPI payments aren’t available right now.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to buy Pro.");
    const guard: OrderGuard = await ctx.runQuery(internal.billing.orderGuard, { accountId, owner, plan, couponCode });
    if (!guard) return fail("Account not found.");
    if (!guard.ok) return fail(guard.message);
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    const orderId: string = await ctx.runMutation(internal.billing.openUpiOrder, {
      accountId: guard.id,
      plan,
      amount: guard.amount,
      listAmount: guard.listAmount,
      days: guard.days,
      orderId: upiRef(),
      ...(guard.couponId ? { couponId: guard.couponId } : {}),
    });
    return { ok: true as const, orderId, amount: guard.amount, vpa: upi.vpa, payee: upi.payee, link: upiLink(upi, guard.amount, orderId, "Pro") };
  },
});

/** Starts a direct UPI order for funds. They're credited only after an admin confirms the UTR. */
export const createUpiDepositOrder = action({
  /** `amount`: whole rupees the user pays. */
  args: { accountId: v.string(), amount: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), orderId: v.string(), amount: v.number(), credit: v.string(), vpa: v.string(), payee: v.string(), link: v.string() }),
    failV,
  ),
  handler: async (ctx, { accountId, amount }): Promise<
    { ok: true; orderId: string; amount: number; credit: string; vpa: string; payee: string; link: string } | Fail
  > => {
    const upi: UpiConfig | null = await ctx.runQuery(internal.billing.upiSettings, {});
    if (!upi) return fail("UPI payments aren’t available right now.");
    const owner = await viewerId(ctx);
    if (!owner) return fail("Sign in to deposit.");
    const guard: DepositGuard = await ctx.runQuery(internal.billing.depositGuard, { accountId, owner, amount });
    if (!guard) return fail("Account not found.");
    if (!guard.ok) return fail(guard.message);
    if (guard.recentOrders >= MAX_ORDERS_PER_HOUR) return fail("Too many payment attempts. Try again in an hour.");
    const orderId: string = await ctx.runMutation(internal.billing.openUpiOrder, {
      accountId: guard.id,
      plan: FUNDS_PLAN,
      amount: guard.paise,
      listAmount: guard.paise,
      days: 0,
      orderId: upiRef(),
      credit: guard.credit,
    });
    return {
      ok: true as const,
      orderId,
      amount: guard.paise,
      credit: guard.credit,
      vpa: upi.vpa,
      payee: upi.payee,
      link: upiLink(upi, guard.paise, orderId, "Deposit"),
    };
  },
});

/** The user paid over UPI and sends the 12-digit UTR. The order then waits for an admin to confirm it. */
/**
 * Opens a UPI order, or hands back the one already waiting for a UTR when it's for the same thing
 * (same plan, amount, coupon / credit). Any other order of the same kind that's still waiting is
 * closed, so the user only ever has one "finish your payment" card per kind (Pro, deposit).
 */
export const openUpiOrder = internalMutation({
  args: {
    accountId: v.id("accounts"),
    plan: v.string(),
    amount: v.number(),
    listAmount: v.number(),
    days: v.number(),
    orderId: v.string(),
    couponId: v.optional(v.id("coupons")),
    credit: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const isFunds = args.plan === FUNDS_PLAN;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", args.accountId))
      .order("desc")
      .take(50);
    const waiting = recent.filter((r) => r.provider === "upi" && r.status === "created" && !r.utr && (r.plan === FUNDS_PLAN) === isFunds);
    const same = waiting.find(
      (r) =>
        r.plan === args.plan &&
        r.amount === args.amount &&
        (r.couponId ?? null) === (args.couponId ?? null) &&
        (r.credit ?? null) === (args.credit ?? null) &&
        now - r._creationTime < UPI_ORDER_TTL_MS,
    );
    for (const r of waiting) if (r !== same) await ctx.db.patch(r._id, { status: "failed" });
    if (same) return same.orderId;
    await ctx.db.insert("payments", {
      ...args,
      currency: "INR",
      status: "created",
      paymentId: null,
      method: null,
      paidAt: null,
      provider: "upi",
    });
    return args.orderId;
  },
});

/**
 * The user closes a payment card: an order not paid yet is cancelled; a rejected one is hidden.
 * Orders under review can't be closed (the money may already be on its way to us).
 */
export const dismissUpiOrder = mutation({
  args: { accountId: v.string(), orderId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true) }), failV),
  handler: async (ctx, { accountId, orderId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const row = await ctx.db.query("payments").withIndex("by_order", (q) => q.eq("orderId", orderId)).unique();
    const owner = row ? await ctx.db.get(row.accountId) : null;
    if (!row || row.provider !== "upi" || !owner || owner.owner !== acc.owner) return fail("Unknown order.");
    if (row.status === "created" && row.utr) return fail("This payment is under review and can’t be closed.");
    if (row.status !== "created" && row.status !== "failed") return fail("This payment is already complete.");
    await ctx.db.patch(row._id, { status: "failed", dismissedAt: Date.now() });
    return { ok: true as const };
  },
});

/** A one-time URL the app uploads the payment screenshot to, before submitUtr. */
export const generateProofUploadUrl = mutation({
  args: { accountId: v.string() },
  returns: v.union(v.object({ ok: v.literal(true), url: v.string() }), failV),
  handler: async (ctx, { accountId }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const limit = await rateLimiter.limit(ctx, "upiProof", { key: acc._id });
    if (!limit.ok) return fail("Too many uploads. Try again in a little while.");
    return { ok: true as const, url: await ctx.storage.generateUploadUrl() };
  },
});

export const submitUtr = mutation({
  args: {
    accountId: v.string(),
    orderId: v.string(),
    utr: v.string(),
    /** Screenshot of the successful payment (uploaded with generateProofUploadUrl). */
    proof: v.id("_storage"),
  },
  returns: v.union(v.object({ ok: v.literal(true) }), failV),
  handler: async (ctx, { accountId, orderId, utr, proof }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    const u = normalizeUtr(utr);
    if (!u) return fail("Enter the 12-digit UPI reference (UTR), or the 16–22 character reference of your bank transfer.");
    const meta = await ctx.db.system.get("_storage", proof);
    if (!meta) return fail("The screenshot didn’t upload. Add it again.");
    if (meta.size > PROOF_MAX_BYTES) return fail("The screenshot must be 10 MB or smaller.");
    if (!meta.contentType || !(PROOF_TYPES as readonly string[]).includes(meta.contentType)) return fail("Add the screenshot as a JPG or PNG image.");
    const row = await ctx.db.query("payments").withIndex("by_order", (q) => q.eq("orderId", orderId)).unique();
    if (!row || row.provider !== "upi") return fail("Unknown order.");
    const owner = await ctx.db.get(row.accountId);
    if (!owner || owner.owner !== acc.owner) return fail("Unknown order.");
    if (row.status === "paid") return fail("This payment is already confirmed.");
    if (row.status !== "created" && !(row.status === "failed" && row.rejectReason)) return fail("This order can’t take a UTR any more. Start a new payment.");
    if (row.status === "created" && !row.utr && Date.now() - row._creationTime > UPI_ORDER_TTL_MS) return fail("This order expired. Start a new payment.");
    const taken = await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", u)).take(2);
    if (taken.some((t) => t._id !== row._id)) return fail("This UTR was already used for another payment. Contact support if that’s wrong.");
    await ctx.db.patch(row._id, { status: "created", utr: u, proofId: proof, submittedAt: Date.now(), rejectReason: undefined, method: "upi" });
    await ctx.db.insert("activity", {
      kind: "pro_purchase",
      accountId: acc._id,
      text: `${maskPhone(acc.phone)} submitted UPI payment ${row.orderId} · ₹${(row.amount / 100).toLocaleString("en-IN")} · awaiting review`,
      refId: row._id,
    });
    return { ok: true as const };
  },
});


/**
 * A crypto deposit: the user already sent USDT to the admin-set address and submits the amount, the
 * transaction hash and a screenshot. It joins the UPI review queue (provider "upi", method "crypto")
 * and is credited 1 USDT = $1 once an admin finds the transaction on the chain and approves it.
 */
export const submitCryptoDeposit = mutation({
  args: {
    accountId: v.string(),
    /** USDT sent, e.g. "100" or "250.50". */
    amount: v.string(),
    txHash: v.string(),
    proof: v.id("_storage"),
  },
  returns: v.union(v.object({ ok: v.literal(true), orderId: v.string() }), failV),
  handler: async (ctx, { accountId, amount, txHash, proof }) => {
    const acc = await ownedAccount(ctx, accountId);
    if (!acc) return fail("Account not found.");
    if (acc.demo) return fail("Switch to your live account to deposit.");
    if (acc.status !== "ACTIVE") return fail("Your account is blocked. Contact support.");
    if (await needsKyc(ctx, acc)) return fail("Verify your identity (KYC) before you deposit.");
    const app = await getAppConfig(ctx);
    const crypto = app.cryptoDeposit;
    if (!crypto) return fail("Crypto deposits aren’t available right now.");
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(amount.trim())) return fail("Enter the USDT amount you sent, like 100 or 250.50.");
    const usd = dec(amount.trim());
    const lim = await limitsFor(ctx, acc);
    const minUsd = cryptoMinUsd(lim);
    const maxUsd = lim.cryptoMaxUsd ?? CRYPTO_MAX_USD;
    if (usd.lt(minUsd)) return fail(`The minimum deposit is ${minUsd.toLocaleString("en-US")} USDT.`);
    if (usd.gt(maxUsd)) return fail(`The maximum deposit is ${maxUsd.toLocaleString("en-US")} USDT.`);
    if (dec(acc.balance).plus(usd).gt(app.maxVirtualBalance)) return fail(`Balance is capped at $${Number(app.maxVirtualBalance).toLocaleString("en-US")}.`);
    const hash = normalizeTxHash(txHash);
    if (!hash) return fail("Enter the transaction hash (TxID): 64 letters and numbers, from your wallet or exchange.");
    const meta = await ctx.db.system.get("_storage", proof);
    if (!meta) return fail("The screenshot didn’t upload. Add it again.");
    if (meta.size > PROOF_MAX_BYTES) return fail("The screenshot must be 10 MB or smaller.");
    if (!meta.contentType || !(PROOF_TYPES as readonly string[]).includes(meta.contentType)) return fail("Add the screenshot as a JPG or PNG image.");
    const taken = await ctx.db.query("payments").withIndex("by_utr", (q) => q.eq("utr", hash)).take(1);
    if (taken.length) return fail("This transaction was already submitted. Contact support if that’s wrong.");
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    if (recent.filter((r) => r._creationTime > since).length >= MAX_ORDERS_PER_HOUR) return fail("Too many deposit attempts. Try again in an hour.");
    const credit = money(usd.toDecimalPlaces(2, D.ROUND_DOWN));
    // Payments are kept in paise; a crypto deposit records its rupee value at today's deposit rate.
    const paise = Math.round(Number(credit) * Number(depositRate(app)) * 100);
    const orderId = upiRef();
    const now = Date.now();
    const id = await ctx.db.insert("payments", {
      accountId: acc._id,
      plan: FUNDS_PLAN,
      amount: paise,
      listAmount: paise,
      days: 0,
      currency: "INR",
      orderId,
      status: "created",
      paymentId: null,
      method: "crypto",
      paidAt: null,
      provider: "upi",
      credit,
      utr: hash,
      proofId: proof,
      submittedAt: now,
    });
    await ctx.db.insert("activity", {
      kind: "pro_purchase",
      accountId: acc._id,
      text: `${maskPhone(acc.phone)} submitted crypto deposit ${orderId} · ${credit} USDT (${crypto.network}) · awaiting review`,
      refId: id,
    });
    return { ok: true as const, orderId };
  },
});

/** Where UPI payments go right now (for actions, which can't read appConfig themselves). */
export const upiSettings = internalQuery({
  args: {},
  returns: v.union(v.null(), v.object({ vpa: v.string(), payee: v.string() })),
  handler: async (ctx) => upiConfig(await getAppConfig(ctx)),
});

/** Marks unsubmitted UPI orders past their TTL as failed (cron). */
export const expireUpi = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = Date.now() - UPI_ORDER_TTL_MS;
    const rows = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "created")).take(500);
    let n = 0;
    for (const r of rows) {
      // Every order is direct UPI now; older rows (from before the provider field, or Razorpay) that
      // were never paid would otherwise sit in "created" — and show as a pending deposit — forever.
      if (!r.utr && r._creationTime < cutoff) {
        await ctx.db.patch(r._id, { status: "failed" });
        n++;
      }
    }
    return n;
  },
});

/** Checks an account may buy this plan now, and prices it (coupon included). Null = not the owner's account. */
export const orderGuard = internalQuery({
  args: { accountId: v.string(), owner: v.string(), plan: v.optional(v.string()), couponCode: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({ ok: v.literal(false), message: v.string() }),
    v.object({
      ok: v.literal(true),
      id: v.id("accounts"),
      recentOrders: v.number(),
      amount: v.number(),
      listAmount: v.number(),
      days: v.number(),
      label: v.string(),
      couponId: v.union(v.id("coupons"), v.null()),
      couponCode: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { accountId, owner, plan, couponCode }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return null;
    const no = (message: string) => ({ ok: false as const, message });
    if (acc.status !== "ACTIVE") return no("Your account is blocked. Contact support.");
    const app = await getAppConfig(ctx);
    if (!app.proEnabled) return no("XN Markets Pro isn’t available right now.");
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    const p = plan === undefined ? null : await planByCode(ctx, plan);
    if (!p || !p.active) return no("That plan isn’t available.");
    let amount = p.priceInr;
    let coupon: Doc<"coupons"> | null = null;
    if (couponCode && couponCode.trim() !== "") {
      if (!app.couponsEnabled) return no("Coupons aren’t available right now.");
      const c = await checkCoupon(ctx, couponCode, p, acc._id, Date.now());
      if (!c.ok) return no(c.message);
      amount = c.amount;
      coupon = c.coupon;
    }
    return {
      ok: true as const,
      id: acc._id,
      recentOrders: recent.filter((r) => r._creationTime > since).length,
      amount,
      listAmount: p.priceInr,
      days: p.durationDays,
      label: p.name,
      couponId: coupon?._id ?? null,
      couponCode: coupon?.code ?? null,
    };
  },
});

type DepositGuard =
  | null
  | { ok: false; message: string }
  | { ok: true; id: Id<"accounts">; recentOrders: number; paise: number; credit: string };

/** Checks an account may deposit these rupees now, and works out the $ credit. Null = not the owner's account. */
export const depositGuard = internalQuery({
  args: { accountId: v.string(), owner: v.string(), amount: v.string() },
  returns: v.union(
    v.null(),
    v.object({ ok: v.literal(false), message: v.string() }),
    v.object({ ok: v.literal(true), id: v.id("accounts"), recentOrders: v.number(), paise: v.number(), credit: v.string() }),
  ),
  handler: async (ctx, { accountId, owner, amount }) => {
    const acc = await accountById(ctx, accountId);
    if (!acc || acc.owner !== owner) return null;
    const no = (message: string) => ({ ok: false as const, message });
    if (acc.demo) return no("Switch to your live account to deposit.");
    if (acc.status !== "ACTIVE") return no("Your account is blocked. Contact support.");
    if (await needsKyc(ctx, acc)) return no("Verify your identity (KYC) before you deposit.");
    if (!/^\d{1,9}$/.test(amount)) return no("Enter a whole-rupee amount.");
    const inr = Number(amount);
    const app = await getAppConfig(ctx);
    const lim = await limitsFor(ctx, acc);
    const minUsd = upiMinUsd(lim);
    const maxInr = lim.upiMaxInr ?? DEPOSIT_MAX_INR;
    const minInr = minInrFor(minUsd, depositRate(app));
    if (inr < minInr) return no(`The minimum deposit is $${minUsd.toLocaleString("en-US")} (₹${minInr.toLocaleString("en-IN")}).`);
    if (inr > maxInr) return no(`The maximum deposit is ₹${maxInr.toLocaleString("en-IN")}.`);
    // Credited at the current rate, rounded down to the cent; fixed on the order when it's created.
    const credit = dec(inr).div(depositRate(app)).toDecimalPlaces(2, D.ROUND_DOWN);
    if (credit.lte(0)) return no("That amount is too small.");
    const cap = app.maxVirtualBalance;
    if (dec(acc.balance).plus(credit).gt(cap)) return no(`Balance is capped at $${Number(cap).toLocaleString("en-US")}.`);
    const since = Date.now() - 3600_000;
    const recent = await ctx.db
      .query("payments")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .order("desc")
      .take(MAX_ORDERS_PER_HOUR + 1);
    return {
      ok: true as const,
      id: acc._id,
      recentOrders: recent.filter((r) => r._creationTime > since).length,
      paise: inr * 100,
      credit: money(credit),
    };
  },
});

export const paymentByOrder = internalQuery({
  args: { orderId: v.string() },
  returns: v.union(v.null(), paymentDocV),
  handler: async (ctx, { orderId }) =>
    await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique(),
});

/**
 * Marks an order paid and extends Pro. Idempotent: confirm, sync and the webhook may all report the
 * same payment. Returns null if the order is unknown or the amount doesn't match.
 */
export const markPaid = internalMutation({
  args: {
    orderId: v.string(),
    paymentId: v.string(),
    amount: v.number(),
    currency: v.string(),
    method: v.union(v.string(), v.null()),
    fee: v.optional(v.number()),
    tax: v.optional(v.number()),
  },
  returns: v.union(v.null(), v.object({ proUntil: v.number(), fresh: v.boolean() })),
  handler: async (ctx, { orderId, paymentId, amount, currency, method, fee, tax }) => {
    const row = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .unique();
    if (!row || row.amount !== amount || row.currency !== currency) return null;
    const acc = await ctx.db.get(row.accountId);
    if (!acc) return null;
    if (row.status !== "created" && row.status !== "failed") {
      if (fee !== undefined && row.fee === undefined) await ctx.db.patch(row._id, { fee, ...(tax !== undefined ? { tax } : {}) });
      return { proUntil: acc.proUntil ?? 0, fresh: false };
    }
    const now = Date.now();
    if (row.plan === FUNDS_PLAN) return await creditDeposit(ctx, row, acc, { paymentId, method, now, fee, tax });
    const days = row.days ?? (await planByCode(ctx, row.plan))?.durationDays ?? 30;
    const proUntil = extendPro(acc.proUntil, now, days);
    await ctx.db.patch(row._id, {
      status: "paid",
      paymentId,
      method,
      paidAt: now,
      days,
      ...(fee !== undefined ? { fee } : {}),
      ...(tax !== undefined ? { tax } : {}),
    });
    // Pro is bought by the person, so it applies across every wallet they own.
    await patchOwned(ctx, acc, { proUntil, ...(acc.firstPaidAt === undefined ? { firstPaidAt: now } : {}) });
    await recordPaidPayment(ctx, (await ctx.db.get(row._id))!);
    if (row.couponId) {
      const coupon = await ctx.db.get(row.couponId);
      if (coupon) {
        await ctx.db.patch(coupon._id, { redemptions: coupon.redemptions + 1 });
        await ctx.db.insert("couponRedemptions", {
          couponId: coupon._id,
          accountId: acc._id,
          paymentId: row._id,
          discount: (row.listAmount ?? row.amount) - row.amount,
        });
      }
    }
    // A payment that activates late closes any "paid but not activated" alert for it.
    for (const alert of await ctx.db
      .query("alerts")
      .withIndex("by_ref", (q) => q.eq("refType", "payment").eq("refId", row._id))
      .take(10)) {
      if (alert.resolvedAt === null && alert.kind === "payment_not_activated") await ctx.db.patch(alert._id, { resolvedAt: now });
    }
    const rupees = `₹${(amount / 100).toLocaleString("en-IN")}`;
    await ctx.db.insert("activity", {
      kind: "pro_purchase",
      accountId: acc._id,
      text: `${maskPhone(acc.phone)} bought Pro · ${days >= 360 ? "12 months" : `${days} days`} · ${rupees}`,
      refId: row._id,
    });
    await ctx.db.insert("notifications", {
      accountId: acc._id,
      kind: "pro_activated",
      title: "XN Markets Pro is active",
      body: `Payment received. Pro is active until ${formatDay(proUntil)}.`,
      symbol: null,
      refId: paymentId,
      read: false,
      route: "/pro",
    });
    return { proUntil, fresh: true };
  },
});

/** Marks a demo-funds payment paid and credits its virtual funds to the balance. */
async function creditDeposit(
  ctx: MutationCtx,
  row: Doc<"payments">,
  acc: Doc<"accounts">,
  { paymentId, method, now, fee, tax }: { paymentId: string; method: string | null; now: number; fee?: number; tax?: number },
): Promise<{ proUntil: number; fresh: boolean }> {
  const credit = money(row.credit ?? dec(row.amount).div(DEPOSIT_PAISE_PER_USD));
  await ctx.db.patch(row._id, {
    status: "paid",
    paymentId,
    method,
    paidAt: now,
    ...(fee !== undefined ? { fee } : {}),
    ...(tax !== undefined ? { tax } : {}),
  });
  // A deposit is the user's own money, not a sale: it doesn't make them a "paying user" (firstPaidAt
  // drives Pro conversion) and isn't counted as revenue (recordPaidPayment skips deposits).
  await ledger(ctx, acc._id, "DEPOSIT", credit, paymentId, method === "crypto" ? "Deposit via crypto (USDT)" : "Deposit via UPI");
  for (const alert of await ctx.db
    .query("alerts")
    .withIndex("by_ref", (q) => q.eq("refType", "payment").eq("refId", row._id))
    .take(10)) {
    if (alert.resolvedAt === null && alert.kind === "payment_not_activated") await ctx.db.patch(alert._id, { resolvedAt: now });
  }
  await ctx.db.insert("activity", {
    kind: "deposit",
    accountId: acc._id,
    text: `${maskPhone(acc.phone)} deposited $${Number(credit).toLocaleString("en-US")} · ₹${(row.amount / 100).toLocaleString("en-IN")}`,
    refId: row._id,
  });
  await notify(ctx, acc._id, "funds_added", "Deposit received", `Payment received. $${credit} credited to your account.`, null, paymentId);
  await emailUser(ctx, acc._id, `deposit-paid/${row._id}`, `Deposit received: $${credit}`, [
    method === "crypto"
      ? `We received your crypto (USDT) deposit and credited $${credit} to your wallet #${acc.number}.`
      : `We received your payment of ₹${(row.amount / 100).toLocaleString("en-IN")} via UPI and credited $${credit} to your wallet #${acc.number}.`,
    `Order: ${row.orderId}`,
    `If you didn't make this deposit, contact support right away.`,
  ]);
  return { proUntil: acc.proUntil ?? 0, fresh: true };
}
