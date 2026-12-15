import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { ACCOUNT_TYPES, SYMBOLS, dec, describeRule, feedStateOf, getSpec, pickRule, pointOf, rulesProblem, spreadBreakdown, type SpreadRule, type SymbolSpec } from "@protrade/shared";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { clientRecord } from "../lib/clientLimits";
import { positionsOf, typeOf } from "../lib/engine";
import { loadMarket, loadPricing, readBoard, spreadClientKey, type Pricing } from "../lib/market";
import { ownedSiblings } from "../lib/owner";
import { recordSpreadChange, repriceBoard, type SpreadState, type StateOf } from "../lib/spreads";
import { accountType, spreadRuleV, spreadScope, spreadStateV } from "../schema";
import { accountOr404, audit, clientLookup, invalid, requireAdmin, requireReason, type Me } from "./lib";
import { checkSettings, overridesOf, settingsOf, symbolSpreadOf, type Settings } from "./markets";
import { pageV } from "./shape";

// Spread control (Master Admin). Every client's spread on a symbol is the symbol's base spread
// changed by at most one rule, the first that exists of: client, client group, global (and at each
// level the symbol's own rule before the all-symbols one). The engine resolves it for every fill,
// valuation, SL/TP and stop-out check (lib/market.ts); nothing here is display only.
//
// Open positions: a change never touches a position's open price, margin, commission or recorded
// spread cost, or any closed trade. From the moment it is saved, the price a position is valued,
// checked and closed at is the new one, as it would be for any other move in the spread.

const MAX_GROUPS = 100;
const ruleOrNull = v.union(spreadRuleV, v.null());
const nullableString = v.union(v.string(), v.null());

const readGlobal = async (ctx: QueryCtx) => (await ctx.db.query("spreadGlobal").first()) ?? { enabled: true, rules: [] as SpreadRule[] };

const specsOf = (pricing: Pricing): SymbolSpec[] => SYMBOLS.map((s) => pricing.spec(s.symbol)!);

/** Rules in the catalogue's order, all-symbols first, so equal settings always compare equal. */
function tidy(rules: SpreadRule[]): SpreadRule[] {
  const order = (r: SpreadRule) => (r.symbol === null ? -1 : SYMBOLS.findIndex((s) => s.symbol === r.symbol));
  return rules.map((r) => ({ symbol: r.symbol, mode: r.mode, unit: r.unit, value: r.value })).sort((a, b) => order(a) - order(b));
}

function checkRules(rules: SpreadRule[], specs: SymbolSpec[]): SpreadRule[] {
  const problem = rulesProblem(rules, specs);
  if (problem) throw invalid(problem);
  return tidy(rules);
}

/** Deep equality that ignores key order: the database returns an object's fields in its own order. */
function same(a: unknown, b: unknown): boolean {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k]));
}

// ---------------- reading ----------------

export const global = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    /** The all-symbols default; applies only while enabled. */
    rule: ruleOrNull,
    /** Each symbol's own additional spread. */
    symbolRules: v.array(spreadRuleV),
    updatedAt: v.union(v.number(), v.null()),
    groups: v.number(),
    clients: v.number(),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const doc = await ctx.db.query("spreadGlobal").first();
    return {
      enabled: doc?.enabled ?? true,
      rule: doc?.rules.find((r) => r.symbol === null) ?? null,
      symbolRules: (doc?.rules ?? []).filter((r) => r.symbol !== null),
      updatedAt: doc?.updatedAt ?? null,
      groups: (await ctx.db.query("spreadGroups").take(MAX_GROUPS)).length,
      clients: (await ctx.db.query("spreadClients").take(1000)).length,
    };
  },
});

const COUNT_CAP = 1000;

export const groups = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("spreadGroups"),
      name: v.string(),
      rules: v.array(spreadRuleV),
      /** Counted up to 1,000. */
      clients: v.number(),
      updatedAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx, "dashboard.view");
    const out = [];
    for (const g of await ctx.db.query("spreadGroups").withIndex("by_nameKey").take(MAX_GROUPS)) {
      const members = await ctx.db.query("spreadClients").withIndex("by_groupId", (q) => q.eq("groupId", g._id)).take(COUNT_CAP);
      out.push({ id: g._id, name: g.name, rules: g.rules, clients: members.length, updatedAt: g.updatedAt });
    }
    return out;
  },
});

const clientRowV = v.object({
  accountId: v.id("accounts"),
  number: v.string(),
  name: nullableString,
  groupId: v.union(v.id("spreadGroups"), v.null()),
  groupName: nullableString,
  rules: v.array(spreadRuleV),
  updatedAt: v.number(),
});

/** Clients in a group or with their own spread, newest change first. Optionally one group's. */
export const clients = query({
  args: { paginationOpts: paginationOptsValidator, groupId: v.optional(v.id("spreadGroups")) },
  returns: pageV(clientRowV),
  handler: async (ctx, { paginationOpts, groupId }) => {
    await requireAdmin(ctx, "dashboard.view");
    const base = ctx.db.query("spreadClients");
    const res = await (groupId ? base.withIndex("by_groupId", (q) => q.eq("groupId", groupId)) : base).order("desc").paginate(paginationOpts);
    const clientOf = clientLookup(ctx);
    const page = [];
    for (const r of res.page) {
      const acc = await ctx.db.get(r.accountId);
      const group = r.groupId ? await ctx.db.get(r.groupId) : null;
      const c = await clientOf(acc);
      page.push({ accountId: r.accountId, number: c.id, name: c.name, groupId: r.groupId, groupName: group?.name ?? null, rules: r.rules, updatedAt: r.updatedAt });
    }
    return { ...res, page };
  },
});

const clientSpreadRow = (ctx: QueryCtx, record: Doc<"accounts">) =>
  ctx.db
    .query("spreadClients")
    .withIndex("by_clientKey", (q) => q.eq("clientKey", spreadClientKey(record)))
    .unique();

/** One client's spread settings, from any of their wallets. */
export const client = query({
  args: { accountId: v.id("accounts") },
  returns: v.union(
    v.null(),
    v.object({
      /** The client's fiat wallet, which their settings are shown under. */
      accountId: v.id("accounts"),
      number: v.string(),
      name: nullableString,
      groupId: v.union(v.id("spreadGroups"), v.null()),
      groupName: nullableString,
      rules: v.array(spreadRuleV),
      wallets: v.array(v.object({ id: v.id("accounts"), number: v.string(), accountType, demo: v.boolean(), openPositions: v.number() })),
    }),
  ),
  handler: async (ctx, { accountId }) => {
    await requireAdmin(ctx, "dashboard.view");
    const acc = await ctx.db.get(accountId);
    if (!acc) return null;
    const record = await clientRecord(ctx, acc);
    const row = await clientSpreadRow(ctx, record);
    const group = row?.groupId ? await ctx.db.get(row.groupId) : null;
    const c = await clientLookup(ctx)(record);
    const wallets = [];
    for (const w of await ownedSiblings(ctx, record)) {
      if (w.kind === "fiat") continue;
      wallets.push({ id: w._id, number: w.number, accountType: typeOf(w), demo: w.demo === true, openPositions: (await positionsOf(ctx, w._id)).length });
    }
    return { accountId: record._id, number: c.id, name: c.name, groupId: group?._id ?? null, groupName: group?.name ?? null, rules: row?.rules ?? [], wallets };
  },
});

/**
 * What the pricing engine gives a client right now on every symbol and account type, and where it
 * comes from. `bid` / `ask` are the quote an order would fill at: they come from the same call the
 * engine fills with, so this is the check that a change has reached it. No account = a client with
 * no settings of their own.
 */
export const effective = query({
  args: { accountId: v.optional(v.id("accounts")), accountType },
  returns: v.array(
    v.object({
      symbol: v.string(),
      state: v.string(),
      source: v.union(v.literal("client"), v.literal("group"), v.literal("global"), v.literal("base")),
      rule: ruleOrNull,
      /** Null until the symbol has had a market quote. */
      live: v.union(
        v.null(),
        v.object({
          marketPoints: v.number(),
          basePoints: v.number(),
          adjustPoints: v.number(),
          finalPoints: v.number(),
          held: v.union(v.literal("min"), v.literal("max"), v.literal("news"), v.literal("rollover"), v.null()),
          bid: v.string(),
          ask: v.string(),
          at: v.number(),
        }),
      ),
    }),
  ),
  handler: async (ctx, { accountId, accountType: type }) => {
    await requireAdmin(ctx, "dashboard.view");
    const market = await loadMarket(ctx);
    const { pricing } = market;
    const board = await readBoard(ctx);
    const own = accountId ? await pricing.client(accountId) : null;
    const prices = accountId ? await market.forAccount(accountId) : null;
    return SYMBOLS.map(({ symbol }) => {
      const spec = pricing.spec(symbol)!;
      const q = board.quotes[symbol];
      const globalRule = pickRule(pricing.global, symbol);
      const applied = own?.rule(symbol) ?? (globalRule ? { level: "global" as const, rule: globalRule } : null);
      const row = { symbol, state: feedStateOf(spec, board, market.now), source: applied?.level ?? ("base" as const), rule: applied?.rule ?? null };
      if (q?.rawBid === undefined || q.rawAsk === undefined) return { ...row, live: null };
      const b = spreadBreakdown({ bid: q.rawBid, ask: q.rawAsk }, spec, type, q.at, row.rule);
      const quote = prices?.lastQuote(symbol, type) ?? (type === "standard" || !q.tiers ? { bid: q.bid, ask: q.ask } : q.tiers[type]);
      return {
        ...row,
        live: {
          marketPoints: b.marketPoints,
          basePoints: b.basePoints,
          adjustPoints: b.adjustPoints,
          finalPoints: dec(quote.ask).minus(quote.bid).div(pointOf(spec)).toNumber(),
          held: b.held,
          bid: quote.bid,
          ask: quote.ask,
          at: q.at,
        },
      };
    });
  },
});

/** The spread history: who changed what, when, from what to what. Newest first. */
export const history = query({
  args: { paginationOpts: paginationOptsValidator, scope: v.optional(spreadScope), target: v.optional(v.string()) },
  returns: pageV(
    v.object({
      id: v.id("spreadChanges"),
      at: v.number(),
      scope: spreadScope,
      target: v.string(),
      label: v.string(),
      before: v.union(spreadStateV, v.null()),
      after: v.union(spreadStateV, v.null()),
      adminId: v.id("admins"),
      adminEmail: v.string(),
      reason: v.string(),
      restored: v.boolean(),
    }),
  ),
  handler: async (ctx, { paginationOpts, scope, target }) => {
    await requireAdmin(ctx, "dashboard.view");
    const base = ctx.db.query("spreadChanges");
    const q =
      scope && target
        ? base.withIndex("by_scope_and_target", (x) => x.eq("scope", scope).eq("target", target))
        : scope
          ? base.withIndex("by_scope", (x) => x.eq("scope", scope))
          : base;
    const res = await q.order("desc").paginate(paginationOpts);
    return {
      ...res,
      page: res.page.map((c) => ({
        id: c._id,
        at: c._creationTime,
        scope: c.scope,
        target: c.target,
        label: c.label,
        before: c.before,
        after: c.after,
        adminId: c.adminId,
        adminEmail: c.adminEmail,
        reason: c.reason,
        restored: c.restoredFrom !== null,
      })),
    };
  },
});

// ---------------- changing ----------------

type Write = { me: Me; why: string; restoredFrom?: Id<"spreadChanges"> };

/** Re-prices the board, then writes the history and audit rows, all in the change's transaction. */
async function commit(ctx: MutationCtx, w: Write, c: { target: string; label: string; before: SpreadState | null; after: SpreadState | null }) {
  if (same(c.before, c.after)) throw invalid("Nothing to change: these settings are already in effect.");
  const scope = (c.after ?? c.before)!.scope;
  // Client and group spreads are priced per account; only these two change the shared board.
  if (scope === "global" || scope === "symbol") await repriceBoard(ctx);
  await recordSpreadChange(ctx, w.me.admin, { ...c, reason: w.why, ...(w.restoredFrom ? { restoredFrom: w.restoredFrom } : {}) });
  await audit(ctx, w.me, {
    action: w.restoredFrom ? "spread.restore" : c.after === null ? "spread.delete_group" : `spread.set_${scope}`,
    targetType: scope === "client" ? "account" : scope === "group" ? "spread_group" : scope === "symbol" ? "symbol" : "spread",
    targetId: c.target,
    ...(c.before ? { before: auditView(c.before) } : {}),
    ...(c.after ? { after: auditView(c.after) } : {}),
    reason: w.why,
  });
}

const rulesText = (rules: SpreadRule[]) => Object.fromEntries(rules.map((r) => [r.symbol ?? "All symbols", describeRule(r)]));

function auditView(s: SpreadState): Record<string, unknown> {
  switch (s.scope) {
    case "global":
      return { enabled: s.enabled, allSymbols: describeRule(s.rule) };
    case "symbol":
      return { ...s.spread, rule: describeRule(s.spread.rule) };
    case "group":
      return { name: s.name, spreads: rulesText(s.rules) };
    case "client":
      return { group: s.groupName, spreads: rulesText(s.rules) };
  }
}

async function writeGlobal(ctx: MutationCtx, next: { enabled: boolean; rules: SpreadRule[] }) {
  const doc = await ctx.db.query("spreadGlobal").first();
  const value = { enabled: next.enabled, rules: tidy(next.rules), updatedAt: Date.now() };
  if (doc) await ctx.db.patch(doc._id, value);
  else await ctx.db.insert("spreadGlobal", value);
}

async function applyGlobal(ctx: MutationCtx, w: Write, next: { enabled: boolean; rule: SpreadRule | null }) {
  const cur = await readGlobal(ctx);
  const own = cur.rules.filter((r) => r.symbol !== null);
  const before: StateOf<"global"> = { scope: "global", enabled: cur.enabled, rule: cur.rules.find((r) => r.symbol === null) ?? null };
  const [rule = null] = next.rule ? tidy([next.rule]) : [];
  // Always possible to switch off, even if a symbol's limits have since moved past the saved value.
  const onlyOff = !next.enabled && same(rule, before.rule);
  if (rule && !onlyOff) checkRules([rule], specsOf(await loadPricing(ctx)));
  const after: StateOf<"global"> = { scope: "global", enabled: next.enabled, rule };
  await writeGlobal(ctx, { enabled: next.enabled, rules: rule ? [...own, rule] : own });
  await commit(ctx, w, { target: "all", label: "All clients", before, after });
}

async function applySymbol(ctx: MutationCtx, w: Write, symbol: string, next: StateOf<"symbol">["spread"]) {
  const base = getSpec(symbol);
  if (!base) throw invalid("Unknown symbol.");
  const cur = (await loadPricing(ctx)).spec(symbol)!;
  const current = settingsOf(cur);
  const settings: Settings = {
    ...current,
    spreadType: next.spreadType,
    pricing: {
      standard: { ...current.pricing.standard, spreadPoints: next.standard },
      zero: { ...current.pricing.zero, spreadPoints: next.zero },
      raw: { ...current.pricing.raw, spreadPoints: next.raw },
    },
    minSpreadPoints: next.minSpreadPoints,
    maxSpreadPoints: next.maxSpreadPoints,
    newsSpreadPoints: next.newsSpreadPoints,
    rolloverSpreadPoints: next.rolloverSpreadPoints,
  };
  checkSettings(base, settings);
  const global = await readGlobal(ctx);
  const ruleBefore = global.rules.find((r) => r.symbol === symbol) ?? null;
  if (next.rule && next.rule.symbol !== symbol) throw invalid("The additional spread must be for this symbol.");
  const [rule = null] = next.rule ? checkRules([next.rule], [{ ...cur, ...settings }]) : [];
  for (const t of ACCOUNT_TYPES) {
    const points = settings.pricing[t].spreadPoints;
    if (settings.maxSpreadPoints !== null && points > settings.maxSpreadPoints) {
      throw invalid(`${symbol}: the ${t} base spread of ${points} points is above the maximum of ${settings.maxSpreadPoints} points.`);
    }
  }
  const row = await ctx.db.query("symbolSettings").withIndex("by_symbol", (q) => q.eq("symbol", symbol)).unique();
  const stored = { ...overridesOf(settingsOf(base), settings), updatedAt: Date.now() };
  if (row) await ctx.db.patch(row._id, stored);
  else await ctx.db.insert("symbolSettings", { symbol, tradingPaused: false, note: null, ...stored });
  await writeGlobal(ctx, { enabled: global.enabled, rules: [...global.rules.filter((r) => r.symbol !== symbol), ...(rule ? [rule] : [])] });
  await commit(ctx, w, {
    target: symbol,
    label: symbol,
    before: { scope: "symbol", spread: symbolSpreadOf(current, ruleBefore) },
    after: { scope: "symbol", spread: symbolSpreadOf(settings, rule) },
  });
}

async function applyGroup(ctx: MutationCtx, w: Write, groupId: Id<"spreadGroups"> | null, next: { name: string; rules: SpreadRule[] }): Promise<Id<"spreadGroups">> {
  const name = next.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) throw invalid("Group name: 2–40 characters.");
  const nameKey = name.toLowerCase();
  const taken = await ctx.db.query("spreadGroups").withIndex("by_nameKey", (q) => q.eq("nameKey", nameKey)).first();
  if (taken && taken._id !== groupId) throw invalid(`There is already a group called “${taken.name}”.`);
  const rules = checkRules(next.rules, specsOf(await loadPricing(ctx)));
  const row = groupId ? await ctx.db.get(groupId) : null;
  if (groupId && !row) throw invalid("That group no longer exists.");
  const value = { name, nameKey, rules, updatedAt: Date.now() };
  let id = groupId;
  if (id) await ctx.db.patch(id, value);
  else {
    if ((await ctx.db.query("spreadGroups").take(MAX_GROUPS)).length >= MAX_GROUPS) throw invalid(`At most ${MAX_GROUPS} groups.`);
    id = await ctx.db.insert("spreadGroups", value);
  }
  await commit(ctx, w, {
    target: id,
    label: name,
    before: row ? { scope: "group", name: row.name, rules: row.rules } : null,
    after: { scope: "group", name, rules },
  });
  return id;
}

async function applyClient(ctx: MutationCtx, w: Write, accountId: Id<"accounts">, next: { groupId?: Id<"spreadGroups"> | null; rules?: SpreadRule[] }) {
  const record = await clientRecord(ctx, await accountOr404(ctx, accountId));
  const row = await clientSpreadRow(ctx, record);
  const oldGroup = row?.groupId ? await ctx.db.get(row.groupId) : null;
  const groupId = next.groupId === undefined ? (oldGroup?._id ?? null) : next.groupId;
  const group = groupId ? await ctx.db.get(groupId) : null;
  if (groupId && !group) throw invalid("That group no longer exists.");
  const rules = next.rules === undefined ? (row?.rules ?? []) : checkRules(next.rules, specsOf(await loadPricing(ctx)));
  const value = { clientKey: spreadClientKey(record), accountId: record._id, groupId, rules, updatedAt: Date.now() };
  // Nothing of their own left: the client inherits the global spread again.
  if (!groupId && rules.length === 0) {
    if (row) await ctx.db.delete(row._id);
  } else if (row) await ctx.db.patch(row._id, value);
  else await ctx.db.insert("spreadClients", value);
  const who = await clientLookup(ctx)(record);
  await commit(ctx, w, {
    target: record._id,
    label: `#${who.id}${who.name ? ` ${who.name}` : ""}`,
    before: { scope: "client", groupId: oldGroup?._id ?? null, groupName: oldGroup?.name ?? null, rules: row?.rules ?? [] },
    after: { scope: "client", groupId, groupName: group?.name ?? null, rules },
  });
}

const write = async (ctx: MutationCtx, reason: string): Promise<Write> => ({ me: await requireAdmin(ctx, "spreads.manage"), why: requireReason(reason) });

/** The default for all clients and symbols, and its on/off switch. A null rule removes it. */
export const setGlobal = mutation({
  args: { enabled: v.boolean(), rule: ruleOrNull, reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { enabled, rule, reason }) => {
    const w = await write(ctx, reason);
    if (rule && rule.symbol !== null) throw invalid("The default spread covers all symbols. Set one symbol's spread on the Symbols tab.");
    await applyGlobal(ctx, w, { enabled, rule });
    return null;
  },
});

/** One symbol's base spread per account type, its limits, and its additional spread for all clients. */
export const setSymbol = mutation({
  args: {
    symbol: v.string(),
    spreadType: v.union(v.literal("floating"), v.literal("fixed")),
    standard: v.number(),
    zero: v.number(),
    raw: v.number(),
    minSpreadPoints: v.number(),
    maxSpreadPoints: v.union(v.number(), v.null()),
    rule: ruleOrNull,
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { symbol, reason, ...next }) => {
    const w = await write(ctx, reason);
    const spec = (await loadPricing(ctx)).spec(symbol);
    if (!spec) throw invalid("Unknown symbol.");
    await applySymbol(ctx, w, symbol, { ...next, newsSpreadPoints: spec.newsSpreadPoints, rolloverSpreadPoints: spec.rolloverSpreadPoints });
    return null;
  },
});

/** Creates a group (no id) or changes its name and spreads. Applies to every client in it. */
export const saveGroup = mutation({
  args: { groupId: v.union(v.id("spreadGroups"), v.null()), name: v.string(), rules: v.array(spreadRuleV), reason: v.string() },
  returns: v.id("spreadGroups"),
  handler: async (ctx, { groupId, name, rules, reason }) => await applyGroup(ctx, await write(ctx, reason), groupId, { name, rules }),
});

/** Deletes an empty group. Its clients must be moved out first, so nobody's spread changes by surprise. */
export const deleteGroup = mutation({
  args: { groupId: v.id("spreadGroups"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { groupId, reason }) => {
    const w = await write(ctx, reason);
    const row = await ctx.db.get(groupId);
    if (!row) throw invalid("That group no longer exists.");
    const member = await ctx.db.query("spreadClients").withIndex("by_groupId", (q) => q.eq("groupId", groupId)).first();
    if (member) throw invalid("Move its clients out of the group first.");
    await ctx.db.delete(groupId);
    await commit(ctx, w, { target: groupId, label: row.name, before: { scope: "group", name: row.name, rules: row.rules }, after: null });
    return null;
  },
});

/**
 * One client's group and own spreads, for all their wallets. A field left out stays as it is; no
 * rules = back to the group's or the global spread.
 */
export const setClient = mutation({
  args: { accountId: v.id("accounts"), groupId: v.optional(v.union(v.id("spreadGroups"), v.null())), rules: v.optional(v.array(spreadRuleV)), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { accountId, groupId, rules, reason }) => {
    await applyClient(ctx, await write(ctx, reason), accountId, { groupId, rules });
    return null;
  },
});

/**
 * Puts a setting back to what it was before a change. It's a new change itself: checked against
 * today's limits, recorded, and restorable in turn.
 */
export const restore = mutation({
  args: { changeId: v.id("spreadChanges"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { changeId, reason }) => {
    const w: Write = { ...(await write(ctx, reason)), restoredFrom: changeId };
    const change = await ctx.db.get(changeId);
    if (!change) throw invalid("That change no longer exists.");
    const to = change.before;
    if (!to || !change.after) throw invalid("Creating or deleting a group can’t be restored. Create or delete the group instead.");
    switch (to.scope) {
      case "global":
        await applyGlobal(ctx, w, to);
        break;
      case "symbol":
        await applySymbol(ctx, w, change.target, to.spread);
        break;
      case "group":
        await applyGroup(ctx, w, change.target as Id<"spreadGroups">, to);
        break;
      case "client":
        await applyClient(ctx, w, change.target as Id<"accounts">, to);
        break;
    }
    return null;
  },
});
