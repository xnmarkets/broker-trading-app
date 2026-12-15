import { clientQuotes } from "@protrade/shared";
import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { spreadStateV } from "../schema";
import { findBoard, loadPricing, saveBoard } from "./market";

export type SpreadState = Infer<typeof spreadStateV>;
export type StateOf<S extends SpreadState["scope"]> = Extract<SpreadState, { scope: S }>;

/**
 * Prices the board again from the market quotes it already holds, so a settings change is live in the
 * same transaction: symbols that aren't ticking (market closed, outside the data plan's live slots)
 * would otherwise keep the old spread until their next quote. Market prices, tick times, day range
 * and candles don't change.
 */
export async function repriceBoard(ctx: MutationCtx): Promise<void> {
  const board = await findBoard(ctx);
  if (!board) return;
  const pricing = await loadPricing(ctx);
  const quotes = { ...board.quotes };
  for (const [symbol, q] of Object.entries(quotes)) {
    const spec = pricing.boardSpec(symbol);
    if (!spec || q.rawBid === undefined || q.rawAsk === undefined) continue;
    const p = clientQuotes({ bid: q.rawBid, ask: q.rawAsk }, spec, q.at);
    quotes[symbol] = { ...q, bid: p.standard.bid, ask: p.standard.ask, tiers: { zero: p.zero, raw: p.raw } };
  }
  await saveBoard(ctx, board, { quotes });
}

/** Appends a spread history row. Call it in the same mutation as the change. */
export async function recordSpreadChange(
  ctx: MutationCtx,
  admin: Doc<"admins">,
  change: { target: string; label: string; before: SpreadState | null; after: SpreadState | null; reason: string; restoredFrom?: Id<"spreadChanges"> },
): Promise<void> {
  const { before, after, restoredFrom, ...rest } = change;
  await ctx.db.insert("spreadChanges", {
    ...rest,
    scope: (after ?? before)!.scope,
    before,
    after,
    adminId: admin._id,
    adminEmail: admin.email,
    restoredFrom: restoredFrom ?? null,
  });
}
