"use client";

import { useQuery } from "convex/react";
import { useMemo } from "react";
import { accountMetrics, closePriceFor, feedStateOf, getSpec, pnlUsd, tierQuote, type AccountType, type FeedState } from "@protrade/shared";
import { api } from "@/lib/convex";

export type Board = NonNullable<ReturnType<typeof useBoard>>;

/** A position is valued on the quotes of the account type it opened under. */
type PositionLike = { symbol: string; side: "buy" | "sell"; lots: string; openPrice: string; margin: string; swap: string; accountType?: AccountType };

/**
 * The live price board (one small reactive document). Valuation happens here in the browser, so
 * equity and P/L update every tick without re-running admin queries.
 */
export function useBoard() {
  const board = useQuery(api.market.board, {});
  return useMemo(() => {
    if (!board) return undefined;
    // Browser-vs-server clock offset, measured when this board snapshot arrives. Deliberately
    // impure: it pins "now" for stale detection to the moment the data was received.
    // eslint-disable-next-line react-hooks/purity
    const skew = Date.now() - board.serverNow;
    const rates = (s: string) => {
      const q = board.quotes[s];
      return q ? { bid: q.bid, ask: q.ask } : undefined;
    };
    const quoteOf = (p: PositionLike) => {
      const q = board.quotes[p.symbol];
      return q ? tierQuote(q, p.accountType ?? "standard") : undefined;
    };
    const pnl = (p: PositionLike): number | null => {
      const spec = getSpec(p.symbol);
      const q = quoteOf(p);
      if (!spec || !q) return null;
      try {
        return pnlUsd({ spec, side: p.side, lots: p.lots, openPrice: p.openPrice, closePrice: closePriceFor(p.side, q), rates }).toNumber();
      } catch {
        return null;
      }
    };
    const metrics = (balance: string, positions: PositionLike[]) => {
      const m = accountMetrics(
        balance,
        positions.map((p) => ({ margin: p.margin, pnl: pnl(p) ?? 0, swap: p.swap })),
      );
      return {
        balance: m.balance.toNumber(),
        equity: m.equity.toNumber(),
        floating: m.floatingPnl.toNumber(),
        usedMargin: m.usedMargin.toNumber(),
        freeMargin: m.freeMargin.toNumber(),
        marginLevel: m.marginLevel?.toNumber() ?? null,
      };
    };
    const state = (symbol: string): FeedState => {
      const spec = getSpec(symbol);
      return spec ? feedStateOf(spec, board, Date.now() - skew) : "idle";
    };
    const price = (p: PositionLike) => {
      const q = quoteOf(p);
      return q ? closePriceFor(p.side, q) : null;
    };
    return { ...board, rates, pnl, metrics, state, price, skew };
  }, [board]);
}
