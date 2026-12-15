import { v } from "convex/values";
import type { PendingOrder, Position, Trade } from "@protrade/shared";
import type { Doc } from "../_generated/dataModel";
import { accountType, closeReason, pendingType, side } from "../schema";

// Client-facing shapes: ids are plain strings, Convex bookkeeping fields are dropped.

/** A client's own spread on one symbol, resolved (CustomSpread in @protrade/shared). */
export const customSpreadV = v.object({
  symbol: v.string(),
  spreadType: v.union(v.literal("floating"), v.literal("fixed")),
  spreadPoints: v.object({ standard: v.number(), zero: v.number(), raw: v.number() }),
});

export const positionV = v.object({
  id: v.string(),
  ticket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  openPrice: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  margin: v.string(),
  commission: v.string(),
  commissionPerSide: v.string(),
  spreadCost: v.string(),
  swap: v.string(),
  accountType,
  openedAt: v.number(),
});

export const orderV = v.object({
  id: v.string(),
  ticket: v.string(),
  symbol: v.string(),
  type: pendingType,
  lots: v.string(),
  price: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  expiresAt: v.union(v.number(), v.null()),
  createdAt: v.number(),
});

export const tradeV = v.object({
  id: v.string(),
  positionTicket: v.string(),
  symbol: v.string(),
  side,
  lots: v.string(),
  openPrice: v.string(),
  closePrice: v.string(),
  sl: v.union(v.string(), v.null()),
  tp: v.union(v.string(), v.null()),
  commission: v.string(),
  spreadCost: v.string(),
  swap: v.string(),
  profit: v.string(),
  accountType,
  openedAt: v.number(),
  closedAt: v.number(),
  reason: closeReason,
});

export const rejectV = v.object({ ok: v.literal(false), code: v.string(), message: v.string() });

export const toPosition = (p: Doc<"positions">): Position => ({
  id: p._id,
  ticket: p.ticket,
  symbol: p.symbol,
  side: p.side,
  lots: p.lots,
  openPrice: p.openPrice,
  sl: p.sl,
  tp: p.tp,
  margin: p.margin,
  commission: p.commission,
  commissionPerSide: p.commissionPerSide ?? "0.00",
  spreadCost: p.spreadCost ?? "0.00",
  swap: p.swap,
  accountType: p.accountType ?? "standard",
  openedAt: p.openedAt,
});

export const toOrder = (o: Doc<"orders">): PendingOrder => ({
  id: o._id,
  ticket: o.ticket,
  symbol: o.symbol,
  type: o.type,
  lots: o.lots,
  price: o.price,
  sl: o.sl,
  tp: o.tp,
  expiresAt: o.expiresAt,
  createdAt: o.createdAt,
});

export const toTrade = (t: Doc<"trades">): Trade => ({
  id: t._id,
  positionTicket: t.positionTicket,
  symbol: t.symbol,
  side: t.side,
  lots: t.lots,
  openPrice: t.openPrice,
  closePrice: t.closePrice,
  sl: t.sl,
  tp: t.tp,
  commission: t.commission,
  spreadCost: t.spreadCost ?? "0.00",
  swap: t.swap,
  profit: t.profit,
  accountType: t.accountType ?? "standard",
  openedAt: t.openedAt,
  closedAt: t.closedAt,
  reason: t.reason,
});
