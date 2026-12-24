import {
  ConversionUnavailableError,
  D,
  ACCOUNT_TYPE_INFO,
  REJECT_MESSAGES,
  accountMetrics,
  closePriceFor,
  commissionSides,
  dec,
  money,
  openPriceFor,
  pendingSide,
  pendingTriggered,
  pnlUsd,
  requiredMargin,
  spreadCostUsd,
  stopHit,
  stopOutPlan,
  validatePendingPrice,
  validateStops,
  validateVolume,
  type AccountType,
  type BidAsk,
  type CloseReason,
  type LedgerType,
  type NotificationKind,
  type PendingOrder,
  type PendingType,
  type PlaceOrderRequest,
  type PlaceOrderResult,
  type Position,
  type RejectCode,
  type Side,
  type SymbolSpec,
  type Trade,
  type WalletKind,
} from "@protrade/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { addAccount } from "./aggregates";
import { getAppConfig } from "./appConfig";
import { cryptoPayoutLabel, payoutLabel, usdToInr, withdrawRate } from "./upi";
import { emailUser, emailWithdrawalAlert } from "./email";
import { limitsFor, tradingMinFor } from "./clientLimits";
import type { AccountPrices, Market } from "./market";
import { toOrder, toPosition, toTrade } from "./shape";

// The internal execution engine. Each public operation runs inside one Convex mutation, i.e. one
// serializable transaction: operations on an account are atomic and can't interleave.

export type Reject = { ok: false; code: RejectCode; message: string };
export type Result<T> = ({ ok: true } & T) | Reject;

export const reject = (code: RejectCode, detail?: string): Reject => ({
  ok: false,
  code,
  message: detail ? `${REJECT_MESSAGES[code]}: ${detail}` : REJECT_MESSAGES[code],
});

/** A positive USD amount with at most two decimals, as the funds mutations accept it. */
const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;

const SIDE_LABEL: Record<Side, string> = { buy: "Buy", sell: "Sell" };
const TYPE_LABEL: Record<PendingType, string> = {
  buy_limit: "Buy Limit",
  sell_limit: "Sell Limit",
  buy_stop: "Buy Stop",
  sell_stop: "Sell Stop",
};
const REASON_LABEL: Record<CloseReason, string> = {
  manual: "closed",
  sl: "stop loss",
  tp: "take profit",
  stop_out: "stop out",
  reset: "reset",
  admin: "closed",
  outage: "feed outage, closed at the last valid price",
};

const ticket = () => String(Math.floor(100_000_000 + Math.random() * 900_000_000));

/** The account type something trades under; unset (pre-account-types rows) = Standard. */
export const typeOf = (x: { accountType?: AccountType }): AccountType => x.accountType ?? "standard";

/** Normalizes an optional price string to the symbol's digits; undefined when malformed. */
function normPrice(spec: SymbolSpec, value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (!/^\d+(\.\d+)?$/.test(value)) return undefined;
  const d = dec(value);
  if (d.decimalPlaces() > spec.digits) return undefined;
  return d.toFixed(spec.digits);
}

// ---------------- accounts ----------------

export async function accountById(ctx: QueryCtx, id: string): Promise<Doc<"accounts"> | null> {
  const norm = ctx.db.normalizeId("accounts", id);
  return norm ? await ctx.db.get(norm) : null;
}

export async function positionsOf(ctx: QueryCtx, accountId: Id<"accounts">) {
  return await ctx.db
    .query("positions")
    .withIndex("by_account", (q) => q.eq("accountId", accountId))
    .take(500);
}

export async function ordersOf(ctx: QueryCtx, accountId: Id<"accounts">) {
  return await ctx.db
    .query("orders")
    .withIndex("by_account", (q) => q.eq("accountId", accountId))
    .take(500);
}

/** Appends a ledger entry and applies it to the balance. */
export async function ledger(
  ctx: MutationCtx,
  accountId: Id<"accounts">,
  type: LedgerType,
  amount: string,
  refId: string | null,
  note: string,
  extra: Pick<Doc<"ledger">, "payout" | "cryptoPayout" | "inr" | "withdrawal"> = {},
): Promise<string> {
  const acc = (await ctx.db.get(accountId))!;
  const after = money(dec(acc.balance).plus(amount));
  await ctx.db.patch(accountId, { balance: after });
  await ctx.db.insert("ledger", { accountId, type, amount, balanceAfter: after, refId, note, ...extra });
  return after;
}

export async function notify(
  ctx: MutationCtx,
  accountId: Id<"accounts">,
  kind: NotificationKind,
  title: string,
  body: string,
  symbol: string | null = null,
  refId: string | null = null,
) {
  await ctx.db.insert("notifications", { accountId, kind, title, body, symbol, refId, read: false });
}

/**
 * Opens a wallet. Live wallets (the fiat cash hub and trading wallets) start empty and are funded by
 * deposit and transfer; only the demo wallet is opened `funded`, with the practice starting balance.
 */
export async function createAccount(
  ctx: MutationCtx,
  opts: { kind?: WalletKind; label?: string; funded?: boolean; opened?: boolean } = {},
): Promise<Id<"accounts">> {
  const { kind = "trading", label, funded = true, opened = false } = opts;
  const cfg = await getAppConfig(ctx);
  let number = String(Math.floor(50_000_000 + Math.random() * 10_000_000));
  while (await ctx.db.query("accounts").withIndex("by_number", (q) => q.eq("number", number)).first()) {
    number = String(Math.floor(50_000_000 + Math.random() * 10_000_000));
  }
  const id = await ctx.db.insert("accounts", {
    number,
    kind,
    ...(label === undefined ? {} : { label }),
    ...(opened ? { opened: true } : {}),
    leverage: cfg.defaultLeverage,
    balance: "0.00",
    status: "ACTIVE",
    marginCallLevel: "100",
    stopOutLevel: "50",
    marginCallActive: false,
    tradeCount: 0,
    realizedPnl: "0.00",
    search: number,
    createdAt: Date.now(),
  });
  await addAccount(ctx, id);
  if (funded) await ledger(ctx, id, "DEPOSIT", money(cfg.demoStartingBalance), null, "Starting balance");
  return id;
}

export async function addFunds(ctx: MutationCtx, accountId: string, amount: string): Promise<Result<{}>> {
  const acc = await accountById(ctx, accountId);
  if (!acc) return reject("NOT_FOUND");
  if (!AMOUNT_RE.test(amount) || dec(amount).lte(0)) return reject("INVALID_REQUEST", "amount");
  const min = acc.kind === "fiat" ? dec(0) : dec(tradingMinFor(await limitsFor(ctx, acc), acc.accountType));
  if (min.gt(0) && dec(amount).lt(min)) {
    const name = ACCOUNT_TYPE_INFO[acc.accountType!].name;
    return reject("INVALID_REQUEST", `minimum deposit on a ${name} account is $${money(min)}`);
  }
  const cap = (await getAppConfig(ctx)).maxVirtualBalance;
  if (dec(acc.balance).plus(amount).gt(cap)) {
    return reject("INVALID_REQUEST", `balance is capped at $${Number(cap).toLocaleString("en-US")}`);
  }
  await ledger(ctx, acc._id, "DEPOSIT", money(amount), null, "Funds added");
  await notify(ctx, acc._id, "funds_added", "Funds added", `$${money(amount)} credited to your account.`);
  return { ok: true };
}

/**
 * What can actually leave a wallet right now. On the fiat wallet that is simply its balance; on a
 * trading wallet the open positions keep their margin, so only free margin (never more than the
 * balance, at the last valid quotes) can go.
 */
export async function availableOf(ctx: QueryCtx, market: Market, acc: Doc<"accounts">) {
  if (acc.kind === "fiat") {
    const b = dec(acc.balance);
    return b.gt(0) ? b.toDecimalPlaces(2, D.ROUND_DOWN) : dec(0);
  }
  const { m } = await metrics(market, acc, await positionsOf(ctx, acc._id));
  const cap = m.freeMargin.lt(acc.balance) ? m.freeMargin : dec(acc.balance);
  return cap.gt(0) ? cap.toDecimalPlaces(2, D.ROUND_DOWN) : dec(0);
}

/**
 * Moves virtual funds between two wallets of the same user, in one transaction: the debit and the
 * credit either both land or neither does. Both ledger rows share a transfer id so the two halves
 * can be matched up later. The caller must already have checked that both wallets are the user's.
 */
export async function transferFunds(
  ctx: MutationCtx,
  market: Market,
  from: Doc<"accounts">,
  to: Doc<"accounts">,
  amount: string,
): Promise<Result<{}>> {
  if (from._id === to._id) return reject("INVALID_REQUEST", "pick two different wallets");
  if (from.status === "BLOCKED" || to.status === "BLOCKED") return reject("ACCOUNT_BLOCKED");
  if (!AMOUNT_RE.test(amount) || dec(amount).lte(0)) return reject("INVALID_REQUEST", "amount");
  const minIn = to.kind === "fiat" ? dec(0) : dec(tradingMinFor(await limitsFor(ctx, to), to.accountType));
  if (minIn.gt(0) && dec(amount).lt(minIn)) {
    const name = ACCOUNT_TYPE_INFO[to.accountType!].name;
    return reject("INVALID_REQUEST", `minimum deposit into a ${name} wallet is $${money(minIn)}`);
  }
  const available = await availableOf(ctx, market, from);
  if (dec(amount).gt(available)) {
    return reject("NOT_ENOUGH_MONEY", `available to transfer $${money(available)}`);
  }
  const cap = (await getAppConfig(ctx)).maxVirtualBalance;
  if (dec(to.balance).plus(amount).gt(cap)) {
    return reject("INVALID_REQUEST", `balance is capped at $${Number(cap).toLocaleString("en-US")}`);
  }
  const transferId = crypto.randomUUID();
  await ledger(ctx, from._id, "TRANSFER_OUT", money(dec(amount).neg()), transferId, `Transfer to #${to.number}`);
  await ledger(ctx, to._id, "TRANSFER_IN", money(amount), transferId, `Transfer from #${from.number}`);
  await notify(ctx, to._id, "funds_added", "Transfer received", `$${money(amount)} moved in from #${from.number}.`);
  return { ok: true };
}

/**
 * Takes funds out of the balance as a pending withdrawal request; an admin pays it out and approves
 * it, or rejects it and the amount goes back. Open positions keep their margin: only free margin
 * (equity minus used margin, at the last valid quotes) can be withdrawn.
 */
export async function withdrawFunds(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  amount: string,
  /** A saved bank account (paid in rupees) or a saved USDT address (paid 1 USDT per $1). */
  to: { kind: "bank"; payout: Doc<"payoutAccounts"> } | { kind: "crypto"; wallet: Doc<"cryptoPayouts"> },
): Promise<Result<{}>> {
  const acc = await accountById(ctx, accountId);
  if (!acc) return reject("NOT_FOUND");
  if (acc.status === "BLOCKED") return reject("ACCOUNT_BLOCKED");
  if (!AMOUNT_RE.test(amount) || dec(amount).lte(0)) return reject("INVALID_REQUEST", "amount");
  const lim = await limitsFor(ctx, acc);
  const minOut = lim.withdrawMinUsd ?? 0;
  if (dec(amount).lt(minOut)) return { ok: false, code: "INVALID_REQUEST", message: `The minimum withdrawal is $${minOut.toLocaleString("en-US")}.` };
  if (lim.withdrawMaxUsd !== null && dec(amount).gt(lim.withdrawMaxUsd)) {
    return { ok: false, code: "INVALID_REQUEST", message: `The maximum withdrawal is $${lim.withdrawMaxUsd.toLocaleString("en-US")}.` };
  }
  const available = await availableOf(ctx, market, acc);
  if (dec(amount).gt(available)) {
    return reject("NOT_ENOUGH_MONEY", `available to withdraw $${money(available)}`);
  }
  if (to.kind === "crypto") {
    const w = to.wallet;
    await ledger(ctx, acc._id, "WITHDRAWAL", money(dec(amount).neg()), w._id, `Withdrawal to ${cryptoPayoutLabel(w)} · ${money(amount)} USDT at 1 USDT = $1`, {
      cryptoPayout: { network: w.network, address: w.address },
      withdrawal: "pending",
    });
    await notify(ctx, acc._id, "funds_withdrawn", "Withdrawal requested", `$${money(amount)} (${money(amount)} USDT on ${w.network}) to ${w.address} is being processed. We'll let you know once it's sent.`);
    await emailUser(ctx, acc._id, `withdrawal-requested/${acc._id}/${Date.now()}`, `Withdrawal requested: $${money(amount)}`, [
      `We received your request to withdraw $${money(amount)} (${money(amount)} USDT on ${w.network}) from wallet #${acc.number}.`,
      `To: ${w.address}`,
      `We'll email you again once it's sent. If you didn't request this, contact support right away.`,
    ]);
    await emailWithdrawalAlert(ctx, `withdrawal-alert/${acc._id}/${Date.now()}`, `New withdrawal request: $${money(amount)}`, [
      `A user asked to withdraw $${money(amount)} from wallet #${acc.number}.`,
      `Pay: ${money(amount)} USDT on ${w.network}`,
      `To: ${w.address}`,
      `Review it in the admin panel under Payments → Withdrawals.`,
    ]);
    return { ok: true };
  }
  const payout = to.payout;
  // The rupee value is fixed at the admin-set withdrawal rate when the request is made.
  const rate = withdrawRate(await getAppConfig(ctx));
  const inr = usdToInr(money(amount), rate);
  const toLabel = payoutLabel(payout);
  // A copy of the bank details goes on the entry, so it still says where the money went after the
  // user edits or removes the saved account.
  await ledger(ctx, acc._id, "WITHDRAWAL", money(dec(amount).neg()), payout._id, `Withdrawal to ${toLabel} · ₹${inr} at ₹${rate} = $1`, {
    payout: { holder: payout.holder, accountNumber: payout.accountNumber, ifsc: payout.ifsc },
    inr,
    withdrawal: "pending",
  });
  await notify(ctx, acc._id, "funds_withdrawn", "Withdrawal requested", `$${money(amount)} (₹${inr} at ₹${rate} = $1) to ${toLabel} (${payout.holder}) is being processed. We'll let you know once it's sent.`);
  await emailUser(ctx, acc._id, `withdrawal-requested/${acc._id}/${Date.now()}`, `Withdrawal requested: $${money(amount)}`, [
    `We received your request to withdraw $${money(amount)} (₹${inr} at ₹${rate} = $1) from wallet #${acc.number}.`,
    `To: ${toLabel} (${payout.holder})`,
    `We'll email you again once it's sent. If you didn't request this, contact support right away.`,
  ]);
  await emailWithdrawalAlert(ctx, `withdrawal-alert/${acc._id}/${Date.now()}`, `New withdrawal request: $${money(amount)}`, [
    `A user asked to withdraw $${money(amount)} from wallet #${acc.number}.`,
    `Pay: ₹${inr} (at ₹${rate} = $1)`,
    `To: ${toLabel} (${payout.holder})`,
    `Review it in the admin panel under Payments → Withdrawals, where the full bank details are.`,
  ]);
  return { ok: true };
}

export async function setLeverage(ctx: MutationCtx, accountId: string, leverage: number): Promise<Result<{}>> {
  const acc = await accountById(ctx, accountId);
  if (!acc) return reject("NOT_FOUND");
  if (!(await getAppConfig(ctx)).leverageOptions.includes(leverage)) return reject("INVALID_REQUEST", "leverage");
  await ctx.db.patch(acc._id, { leverage });
  return { ok: true };
}

/** Closes everything at the last known price, cancels orders, and resets the balance. */
export async function resetAccount(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  balanceArg?: string,
): Promise<Result<{}>> {
  const acc = await accountById(ctx, accountId);
  if (!acc) return reject("NOT_FOUND");
  const balance = balanceArg ?? (await getAppConfig(ctx)).demoStartingBalance;
  const prices = await market.forAccount(acc._id);
  for (const p of await positionsOf(ctx, acc._id)) {
    const q = prices.lastQuote(p.symbol, typeOf(p));
    await closeInTx(ctx, market, p, q ? closePriceFor(p.side, q) : p.openPrice, "reset");
  }
  for (const o of await ordersOf(ctx, acc._id)) await ctx.db.delete(o._id);
  const now = (await ctx.db.get(acc._id))!;
  const delta = dec(money(balance)).minus(now.balance);
  await ledger(ctx, acc._id, "RESET", money(delta), null, "Account reset");
  await ctx.db.patch(acc._id, { marginCallActive: false });
  await notify(ctx, acc._id, "account_reset", "Account reset", `Balance reset to $${money(balance)}.`);
  return { ok: true };
}

// ---------------- valuation ----------------

/** Floating P/L at the last valid quote (frozen while a symbol is stale). Unrounded. */
function value(market: Market, prices: AccountPrices, p: Doc<"positions">): string {
  const spec = market.spec(p.symbol);
  const q = prices.lastQuote(p.symbol, typeOf(p));
  if (!spec || !q) return "0";
  try {
    return pnlUsd({
      spec,
      side: p.side,
      lots: p.lots,
      openPrice: p.openPrice,
      closePrice: closePriceFor(p.side, q),
      rates: market.rates,
    }).toFixed(8);
  } catch (e) {
    if (e instanceof ConversionUnavailableError) return "0";
    throw e;
  }
}

export async function metrics(market: Market, account: Doc<"accounts">, positions: Doc<"positions">[]) {
  const prices = await market.forAccount(account._id);
  const valued = positions.map((p) => ({ row: p, pnl: value(market, prices, p) }));
  const m = accountMetrics(
    account.balance,
    valued.map((x) => ({ margin: x.row.margin, pnl: x.pnl, swap: x.row.swap })),
  );
  return { m, valued };
}

// ---------------- orders ----------------

export async function placeOrder(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  req: PlaceOrderRequest,
): Promise<PlaceOrderResult> {
  const acc = await accountById(ctx, accountId);
  if (!acc) return reject("NOT_FOUND");
  // The fiat wallet is a cash hub, not a trading account: fund a trading wallet and trade there.
  if (acc.kind === "fiat") return reject("INVALID_REQUEST", "the fiat wallet can't trade — transfer to a trading wallet first");
  const key = req.idempotencyKey.slice(0, 100);
  const prior = await ctx.db
    .query("idempotency")
    .withIndex("by_account_key", (q) => q.eq("accountId", acc._id).eq("key", key))
    .unique();
  if (prior) return JSON.parse(prior.response) as PlaceOrderResult;
  const result = await placeOrderInner(ctx, market, acc, req);
  await ctx.db.insert("idempotency", { accountId: acc._id, key, response: JSON.stringify(result) });
  if (!result.ok) {
    const market_ = req.type === "buy" || req.type === "sell";
    await logExecution(
      ctx,
      market,
      { accountId: acc._id, ticket: null, symbol: req.symbol.slice(0, 20), side: market_ ? (req.type as Side) : pendingSide(req.type as PendingType), lots: req.lots.slice(0, 12), accountType: typeOf(acc) },
      { action: "reject", reason: market_ ? "market" : "pending", price: null, requested: (market_ ? req.expectedPrice : req.price)?.slice(0, 24) ?? null, rejectCode: result.code, message: result.message },
    );
  }
  return result;
}

async function placeOrderInner(
  ctx: MutationCtx,
  market: Market,
  acc: Doc<"accounts">,
  req: PlaceOrderRequest,
): Promise<PlaceOrderResult> {
  if (acc.status !== "ACTIVE") return reject("ACCOUNT_BLOCKED");
  if (acc.tradingDisabled) return reject("TRADING_DISABLED");
  const spec = market.spec(req.symbol);
  if (!spec) return reject("INVALID_SYMBOL");
  if (market.paused(spec.symbol)) return reject("TRADING_PAUSED");

  if (validateVolume(spec, req.lots)) {
    return reject("INVALID_VOLUME", `${spec.minLot}–${spec.maxLot} lots in steps of ${spec.lotStep}`);
  }
  const lots = dec(req.lots).toFixed(dec(spec.lotStep).decimalPlaces());
  const sl = normPrice(spec, req.sl);
  const tp = normPrice(spec, req.tp);
  if (sl === undefined || tp === undefined) return reject("INVALID_STOPS");

  const type = typeOf(acc);
  const t = (await market.forAccount(acc._id)).tradable(spec.symbol, type);
  if (!t.ok) return reject(t.code);

  if (req.type === "buy" || req.type === "sell") {
    const expected = normPrice(spec, req.expectedPrice) ?? null;
    return await openMarket(ctx, market, acc, spec, req.type, lots, sl, tp, t.quote, expected);
  }

  const price = normPrice(spec, req.price);
  if (!price) return reject("INVALID_PRICE");
  if (!validatePendingPrice({ spec, type: req.type, price, quote: t.quote })) {
    return reject("INVALID_PRICE", "price is on the wrong side of the market or too close");
  }
  const side = pendingSide(req.type);
  if (validateStops({ spec, side, ref: price, sl, tp })) return reject("INVALID_STOPS");
  const expiresAt = req.expiresAt ?? null;
  if (expiresAt !== null && (!Number.isInteger(expiresAt) || expiresAt <= market.now)) {
    return reject("INVALID_REQUEST", "expiry must be in the future");
  }
  const doc = {
    accountId: acc._id,
    ticket: ticket(),
    symbol: spec.symbol,
    type: req.type,
    lots,
    price,
    sl,
    tp,
    expiresAt,
    accountType: type,
    createdAt: market.now,
  };
  const id = await ctx.db.insert("orders", doc);
  await notify(ctx, acc._id, "order_filled", "Pending order placed", `${TYPE_LABEL[req.type]} ${lots} ${spec.symbol} @ ${price}`, spec.symbol, doc.ticket);
  return { ok: true, kind: "order", order: toOrder({ ...doc, _id: id, _creationTime: market.now }) };
}

/**
 * Opens a market position for an admin workflow (the opposite leg of a reversal). Runs the same
 * checks and records as a user's market order, except the account's trading switch.
 */
export async function openForAdmin(
  ctx: MutationCtx,
  market: Market,
  acc: Doc<"accounts">,
  symbol: string,
  side: Side,
  lots: string,
  sl: string | null,
  tp: string | null,
): Promise<PlaceOrderResult> {
  if (acc.status !== "ACTIVE") return reject("ACCOUNT_BLOCKED");
  const spec = market.spec(symbol);
  if (!spec) return reject("INVALID_SYMBOL");
  if (market.paused(spec.symbol)) return reject("TRADING_PAUSED");
  if (validateVolume(spec, lots)) return reject("INVALID_VOLUME");
  const t = (await market.forAccount(acc._id)).tradable(spec.symbol, typeOf(acc));
  if (!t.ok) return reject(t.code);
  return await openMarket(ctx, market, acc, spec, side, lots, sl, tp, t.quote, null);
}

async function openMarket(
  ctx: MutationCtx,
  market: Market,
  acc: Doc<"accounts">,
  spec: SymbolSpec,
  side: Side,
  lots: string,
  sl: string | null,
  tp: string | null,
  quote: BidAsk,
  /** The price the user saw (market) or the order price (pending), for the slippage record. */
  requested: string | null,
  fromOrder?: Doc<"orders">,
): Promise<PlaceOrderResult> {
  const type = fromOrder ? typeOf(fromOrder) : typeOf(acc);
  const openPrice = openPriceFor(side, quote);
  // A triggered pending order keeps the stops validated at placement, even if the market gapped.
  if (!fromOrder && validateStops({ spec, side, ref: closePriceFor(side, quote), sl, tp })) {
    return reject("INVALID_STOPS");
  }
  let margin;
  try {
    margin = requiredMargin({ spec, lots, price: openPrice, leverage: acc.leverage, rates: market.rates });
  } catch {
    return reject("PRICES_UNAVAILABLE", "no conversion rate");
  }
  const perSide = spec.pricing[type].commissionPerSide;
  const commission = commissionSides(perSide, lots).open;
  let spreadCost = dec(0);
  try {
    spreadCost = spreadCostUsd({ spec, lots, quote, rates: market.rates });
  } catch {
    // No conversion rate: the record shows zero rather than blocking the fill.
  }
  const { m } = await metrics(market, acc, await positionsOf(ctx, acc._id));
  if (margin.plus(commission).gt(m.freeMargin)) {
    return reject("NOT_ENOUGH_MONEY", `requires $${margin.toFixed(2)}, free $${money(m.freeMargin)}`);
  }

  if (fromOrder) await ctx.db.delete(fromOrder._id);
  const doc = {
    accountId: acc._id,
    ticket: fromOrder?.ticket ?? ticket(),
    symbol: spec.symbol,
    side,
    lots,
    openPrice,
    sl,
    tp,
    margin: margin.toFixed(2),
    commission: commission.toFixed(2),
    commissionPerSide: money(perSide),
    spreadCost: spreadCost.toFixed(2),
    swap: "0.00",
    accountType: type,
    openedAt: market.now,
  };
  const id = await ctx.db.insert("positions", doc);
  await logExecution(ctx, market, doc, {
    action: "open",
    reason: fromOrder ? "pending" : "market",
    price: openPrice,
    requested,
    commission: commission.toFixed(2),
  });
  if (commission.gt(0)) {
    await ledger(ctx, acc._id, "COMMISSION", money(commission.neg()), doc.ticket, `Commission ${lots} ${spec.symbol} (open)`);
  }
  if (fromOrder) {
    await notify(ctx, acc._id, "pending_triggered", "Pending order triggered", `${TYPE_LABEL[fromOrder.type]} ${lots} ${spec.symbol} filled @ ${openPrice}`, spec.symbol, doc.ticket);
  } else {
    await notify(ctx, acc._id, "order_filled", "Order filled", `${SIDE_LABEL[side]} ${lots} ${spec.symbol} @ ${openPrice}`, spec.symbol, doc.ticket);
  }
  return { ok: true, kind: "position", position: toPosition({ ...doc, _id: id, _creationTime: market.now }) };
}

async function ownPosition(ctx: QueryCtx, accountId: string, positionId: string) {
  const acc = await accountById(ctx, accountId);
  const id = ctx.db.normalizeId("positions", positionId);
  const p = id ? await ctx.db.get(id) : null;
  return acc && p && p.accountId === acc._id ? p : null;
}

async function ownOrder(ctx: QueryCtx, accountId: string, orderId: string) {
  const acc = await accountById(ctx, accountId);
  const id = ctx.db.normalizeId("orders", orderId);
  const o = id ? await ctx.db.get(id) : null;
  return acc && o && o.accountId === acc._id ? o : null;
}

export async function modifyPosition(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  positionId: string,
  sl: string | null,
  tp: string | null,
): Promise<Result<{ position: Position }>> {
  const p = await ownPosition(ctx, accountId, positionId);
  if (!p) return reject("NOT_FOUND");
  const spec = market.spec(p.symbol)!;
  const nsl = normPrice(spec, sl);
  const ntp = normPrice(spec, tp);
  if (nsl === undefined || ntp === undefined) return reject("INVALID_STOPS");
  const t = (await market.forAccount(p.accountId)).tradable(p.symbol, typeOf(p));
  if (!t.ok) return reject(t.code);
  const which = validateStops({ spec, side: p.side, ref: closePriceFor(p.side, t.quote), sl: nsl, tp: ntp });
  if (which) return reject("INVALID_STOPS", `${which} too close to market or on the wrong side`);
  await ctx.db.patch(p._id, { sl: nsl, tp: ntp });
  return { ok: true, position: toPosition({ ...p, sl: nsl, tp: ntp }) };
}

export async function modifyOrder(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  orderId: string,
  patch: { price?: string; sl: string | null; tp: string | null },
): Promise<Result<{ order: PendingOrder }>> {
  const o = await ownOrder(ctx, accountId, orderId);
  if (!o) return reject("NOT_FOUND");
  const spec = market.spec(o.symbol)!;
  const price = patch.price === undefined ? o.price : normPrice(spec, patch.price);
  const sl = normPrice(spec, patch.sl);
  const tp = normPrice(spec, patch.tp);
  if (!price) return reject("INVALID_PRICE");
  if (sl === undefined || tp === undefined) return reject("INVALID_STOPS");
  const t = (await market.forAccount(o.accountId)).tradable(o.symbol, typeOf(o));
  if (!t.ok) return reject(t.code);
  if (!validatePendingPrice({ spec, type: o.type, price, quote: t.quote })) return reject("INVALID_PRICE");
  if (validateStops({ spec, side: pendingSide(o.type), ref: price, sl, tp })) return reject("INVALID_STOPS");
  await ctx.db.patch(o._id, { price, sl, tp });
  return { ok: true, order: toOrder({ ...o, price, sl, tp }) };
}

export async function closePosition(
  ctx: MutationCtx,
  market: Market,
  accountId: string,
  positionId: string,
): Promise<Result<{ trade: Trade }>> {
  const p = await ownPosition(ctx, accountId, positionId);
  if (!p) return reject("NOT_FOUND");
  const t = (await market.forAccount(p.accountId)).tradable(p.symbol, typeOf(p));
  if (!t.ok) return reject(t.code);
  const trade = await closeInTx(ctx, market, p, closePriceFor(p.side, t.quote), "manual");
  return { ok: true, trade };
}

export async function cancelOrder(
  ctx: MutationCtx,
  accountId: string,
  orderId: string,
): Promise<Result<{ order: PendingOrder }>> {
  const o = await ownOrder(ctx, accountId, orderId);
  if (!o) return reject("NOT_FOUND");
  await ctx.db.delete(o._id);
  await notify(ctx, o.accountId, "order_cancelled", "Order cancelled", `${TYPE_LABEL[o.type]} ${o.lots} ${o.symbol} @ ${o.price}`, o.symbol, o.ticket);
  return { ok: true, order: toOrder(o) };
}

/**
 * Records a fill (or a rejected request) with the market quote, the account type's client quote,
 * the markup, the requested and executed prices and the slippage (the `executions` table).
 */
async function logExecution(
  ctx: MutationCtx,
  market: Market,
  p: { accountId: Id<"accounts">; ticket: string | null; symbol: string; side: Side; lots: string; accountType?: AccountType },
  e: {
    action: Doc<"executions">["action"];
    reason: Doc<"executions">["reason"];
    price: string | null;
    requested?: string | null;
    commission?: string;
    rejectCode?: string;
    message?: string;
  },
): Promise<void> {
  const type = typeOf(p);
  const q = (await market.forAccount(p.accountId)).quoteDetail(p.symbol, type);
  const requested = e.requested ?? null;
  let slippage: string | null = null;
  if (requested !== null && e.price !== null && /^\d+(\.\d+)?$/.test(requested)) {
    // Positive = worse for the user: paid more when buying (opening a buy, closing a sell), got less when selling.
    const buying = (e.action === "open") === (p.side === "buy");
    const diff = dec(e.price).minus(requested);
    slippage = (buying ? diff : diff.neg()).toFixed(market.spec(p.symbol)?.digits ?? 5);
  }
  await ctx.db.insert("executions", {
    accountId: p.accountId,
    ticket: p.ticket,
    symbol: p.symbol,
    side: p.side,
    lots: p.lots,
    action: e.action,
    accountType: type,
    reason: e.reason,
    rawBid: q?.rawBid ?? null,
    rawAsk: q?.rawAsk ?? null,
    bid: q?.bid ?? null,
    ask: q?.ask ?? null,
    markupPoints: q?.markupPoints ?? null,
    price: e.price,
    requestedPrice: requested,
    slippage,
    ...(e.commission !== undefined ? { commission: e.commission } : {}),
    ...(e.rejectCode !== undefined ? { rejectCode: e.rejectCode, message: (e.message ?? "").slice(0, 200) } : {}),
    at: market.now,
  });
}

/** Pro-rates a money field to a share of the volume. */
const share = (x: string, f: InstanceType<typeof D>) => dec(x).mul(f).toDecimalPlaces(2, D.ROUND_HALF_UP);

/**
 * Closes `lots` of an open position and keeps the rest open under the same ticket. The closed part
 * books its own trade (marked partial), execution and ledger rows exactly like a full close; margin,
 * opening commission, swap and spread cost are split pro rata. Closing the whole volume is a full close.
 */
export async function partialCloseInTx(
  ctx: MutationCtx,
  market: Market,
  p: Doc<"positions">,
  lots: string,
  closePrice: string,
  reason: CloseReason,
): Promise<Result<{ trade: Trade; remaining: string }>> {
  const spec = market.spec(p.symbol);
  if (!spec) return reject("INVALID_SYMBOL");
  if (!/^\d+(\.\d+)?$/.test(lots) || dec(lots).lte(0)) return reject("INVALID_VOLUME");
  const step = dec(spec.lotStep);
  const part = dec(lots);
  if (!part.mod(step).isZero()) return reject("INVALID_VOLUME", `steps of ${spec.lotStep}`);
  if (part.gt(p.lots)) return reject("INVALID_VOLUME", `the position is ${p.lots} lots`);
  const places = step.decimalPlaces();
  if (part.eq(p.lots)) {
    const trade = await closeInTx(ctx, market, p, closePrice, reason);
    return { ok: true, trade, remaining: dec(0).toFixed(places) };
  }
  const rest = dec(p.lots).minus(part);
  if (rest.lt(spec.minLot)) return reject("INVALID_VOLUME", `at least ${spec.minLot} lots must stay open`);
  const f = part.div(p.lots);
  const closedPart: Doc<"positions"> = {
    ...p,
    lots: part.toFixed(places),
    margin: share(p.margin, f).toFixed(2),
    commission: share(p.commission, f).toFixed(2),
    swap: share(p.swap, f).toFixed(2),
    ...(p.spreadCost !== undefined ? { spreadCost: share(p.spreadCost, f).toFixed(2) } : {}),
  };
  const trade = await closeInTx(ctx, market, closedPart, closePrice, reason, { partial: true });
  const remaining = rest.toFixed(places);
  await ctx.db.patch(p._id, {
    lots: remaining,
    margin: money(dec(p.margin).minus(closedPart.margin)),
    commission: money(dec(p.commission).minus(closedPart.commission)),
    swap: money(dec(p.swap).minus(closedPart.swap)),
    ...(p.spreadCost !== undefined ? { spreadCost: money(dec(p.spreadCost).minus(closedPart.spreadCost!)) } : {}),
    originalLots: p.originalLots ?? p.lots,
    closedLots: dec(p.closedLots ?? "0").plus(part).toFixed(places),
    realizedPnl: money(dec(p.realizedPnl ?? "0").plus(trade.profit)),
  });
  return { ok: true, trade, remaining };
}

/** Realizes P/L through the ledger, moves the position to history, and notifies. */
export async function closeInTx(
  ctx: MutationCtx,
  market: Market,
  p: Doc<"positions">,
  closePrice: string,
  reason: CloseReason,
  opts: { partial?: boolean } = {},
): Promise<Trade> {
  const spec = market.spec(p.symbol)!;
  let profit = dec(0);
  try {
    profit = pnlUsd({ spec, side: p.side, lots: p.lots, openPrice: p.openPrice, closePrice, rates: market.rates });
  } catch {
    // No conversion rate at all: book zero rather than block the close.
  }
  const profitStr = money(profit);
  // The closing side of the commission, at the rate the position opened with.
  const closeCommission = p.commissionPerSide !== undefined ? commissionSides(p.commissionPerSide, p.lots).close : dec(0);
  if (!opts.partial) await ctx.db.delete(p._id);
  const requested = reason === "sl" ? p.sl : reason === "tp" ? p.tp : null;
  await logExecution(ctx, market, p, { action: "close", reason, price: closePrice, requested, commission: closeCommission.toFixed(2) });
  const doc = {
    accountId: p.accountId,
    positionTicket: p.ticket,
    symbol: p.symbol,
    side: p.side,
    lots: p.lots,
    openPrice: p.openPrice,
    closePrice,
    sl: p.sl,
    tp: p.tp,
    commission: money(dec(p.commission).plus(closeCommission)),
    ...(p.spreadCost !== undefined ? { spreadCost: p.spreadCost } : {}),
    swap: p.swap,
    profit: profitStr,
    ...(p.accountType !== undefined ? { accountType: p.accountType } : {}),
    openedAt: p.openedAt,
    closedAt: market.now,
    reason,
    ...(opts.partial ? { partial: true } : {}),
  };
  const id = await ctx.db.insert("trades", doc);
  const why = (reason === "manual" || reason === "admin" ? "" : ` · ${REASON_LABEL[reason]}`) + (opts.partial ? " · partial" : "");
  await ledger(ctx, p.accountId, "TRADE_PNL", profitStr, p.ticket, `${SIDE_LABEL[p.side]} ${p.lots} ${p.symbol}${why}`);
  if (closeCommission.gt(0)) {
    await ledger(ctx, p.accountId, "COMMISSION", money(closeCommission.neg()), p.ticket, `Commission ${p.lots} ${p.symbol} (close)`);
  }
  const acc = (await ctx.db.get(p.accountId))!;
  await ctx.db.patch(p.accountId, {
    tradeCount: (acc.tradeCount ?? 0) + 1,
    realizedPnl: money(dec(acc.realizedPnl ?? "0").plus(profitStr)),
  });

  const kinds: Record<CloseReason, [NotificationKind, string]> = {
    manual: ["position_closed", "Position closed"],
    sl: ["sl_hit", "Stop loss hit"],
    tp: ["tp_hit", "Take profit hit"],
    stop_out: ["stop_out", "Stop out"],
    reset: ["position_closed", "Position closed"],
    admin: ["position_closed", "Position closed"],
    outage: ["position_closed", "Position closed: price feed outage"],
  };
  const [kind, baseTitle] = kinds[reason];
  const title = opts.partial ? `${baseTitle} (partial)` : baseTitle;
  // Net of commission (both sides) and swap, as the app's History shows the trade.
  const net = profit.minus(doc.commission).plus(doc.swap);
  // U+2060 (word joiner) keeps the sign on the same line as the amount.
  const amt = `${net.gte(0) ? "+" : "−"}⁠$${net.abs().toFixed(2)}`;
  await notify(ctx, p.accountId, kind, title, `${SIDE_LABEL[p.side]} ${p.lots} ${p.symbol} closed @ ${closePrice} · ${amt} net`, p.symbol, p.ticket);
  return toTrade({ ...doc, _id: id, _creationTime: market.now });
}

// ---------------- tick processing ----------------

/**
 * Runs after fresh ticks for `symbols`: pending triggers, SL/TP, then margin call / stop-out for the
 * accounts exposed to them. Nothing fires from stale or missing prices.
 */
export async function processTicks(ctx: MutationCtx, market: Market, symbols: string[]): Promise<void> {
  const exposedAccounts = new Set<Id<"accounts">>();
  for (const symbol of symbols) {
    if (market.closedReason(symbol)) continue;
    const spec = market.spec(symbol)!;

    const orders = await ctx.db.query("orders").withIndex("by_symbol", (x) => x.eq("symbol", symbol)).take(500);
    for (const o of orders) {
      const oq = (await market.forAccount(o.accountId)).lastQuote(symbol, typeOf(o))!;
      if (!pendingTriggered(o.type, o.price, oq)) continue;
      const acc = (await ctx.db.get(o.accountId))!;
      const res = await openMarket(ctx, market, acc, spec, pendingSide(o.type), o.lots, o.sl, o.tp, oq, o.price, o);
      if (!res.ok) {
        await logExecution(
          ctx,
          market,
          { accountId: o.accountId, ticket: o.ticket, symbol, side: pendingSide(o.type), lots: o.lots, accountType: typeOf(o) },
          { action: "reject", reason: "pending", price: null, requested: o.price, rejectCode: res.code, message: res.message },
        );
        await ctx.db.delete(o._id);
        await notify(ctx, o.accountId, "order_rejected", "Pending order cancelled", `${TYPE_LABEL[o.type]} ${o.lots} ${symbol} could not fill: ${res.message}`, symbol, o.ticket);
      }
    }

    const positions = await ctx.db.query("positions").withIndex("by_symbol", (x) => x.eq("symbol", symbol)).take(500);
    for (const p of positions) {
      const pq = (await market.forAccount(p.accountId)).lastQuote(symbol, typeOf(p))!;
      const hit = stopHit(p, pq);
      if (hit) await closeInTx(ctx, market, p, closePriceFor(p.side, pq), hit);
      else exposedAccounts.add(p.accountId);
    }
  }
  for (const accountId of exposedAccounts) await checkMargin(ctx, market, accountId);
}

async function checkMargin(ctx: MutationCtx, market: Market, accountId: Id<"accounts">): Promise<void> {
  const acc = await ctx.db.get(accountId);
  if (!acc) return;
  const rows = await positionsOf(ctx, accountId);
  const { m, valued } = await metrics(market, acc, rows);
  if (m.marginLevel === null) return;

  if (m.marginLevel.lt(acc.stopOutLevel)) {
    await ctx.db.insert("riskEvents", {
      accountId,
      kind: "stop_out",
      marginLevel: m.marginLevel.toFixed(2),
      symbol: null,
      at: market.now,
    });
    const plan = stopOutPlan(
      acc.balance,
      valued.map((x) => ({ id: x.row._id, margin: x.row.margin, pnl: x.pnl, closable: market.closedReason(x.row.symbol) === null })),
      acc.stopOutLevel,
    );
    const prices = await market.forAccount(accountId);
    for (const id of plan) {
      const row = rows.find((r) => r._id === id)!;
      const q = prices.lastQuote(row.symbol, typeOf(row))!;
      await closeInTx(ctx, market, row, closePriceFor(row.side, q), "stop_out");
    }
    return;
  }

  if (m.marginLevel.lt(acc.marginCallLevel)) {
    if (!acc.marginCallActive) {
      await ctx.db.patch(accountId, { marginCallActive: true });
      await ctx.db.insert("riskEvents", {
        accountId,
        kind: "margin_call",
        marginLevel: m.marginLevel.toFixed(2),
        symbol: null,
        at: market.now,
      });
      await notify(ctx, accountId, "margin_call", "Margin call", `Margin level is ${m.marginLevel.toFixed(0)}%. Positions are closed automatically below ${acc.stopOutLevel}%.`);
    }
  } else if (acc.marginCallActive) {
    await ctx.db.patch(accountId, { marginCallActive: false });
  }
}

/** Cancels pending orders past their expiry. */
export async function expireOrders(ctx: MutationCtx, now: number): Promise<number> {
  const rows = await ctx.db
    .query("orders")
    .withIndex("by_expiry", (q) => q.gt("expiresAt", 0).lte("expiresAt", now))
    .take(200);
  for (const o of rows) {
    await ctx.db.delete(o._id);
    await notify(ctx, o.accountId, "order_expired", "Order expired", `${TYPE_LABEL[o.type]} ${o.lots} ${o.symbol} @ ${o.price}`, o.symbol, o.ticket);
  }
  return rows.length;
}
