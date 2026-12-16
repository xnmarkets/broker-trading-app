"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";
import { accountMetrics, accountQuote, closePriceFor, feedStateOf, getSpec, pnlUsd, withCustomSpread, type AccountType, type BidAsk, type CustomSpread, type FeedState, type SymbolSpec } from "@protrade/shared";
import { api } from "@/lib/convex";

export type Board = NonNullable<ReturnType<typeof useBoard>>;

/** A position is valued on the quotes of the account type it opened under, at the client's own spread if they have one. */
type PositionLike = { symbol: string; side: "buy" | "sell"; lots: string; openPrice: string; margin: string; swap: string; accountType?: AccountType; spread: CustomSpread | null };

/** Same cadence as the app's presence heartbeat; the server forgets a heartbeat after 45 s. */
const HEARTBEAT_MS = 15_000;

/**
 * Keeps the market feed running while this page is open and visible, even when no client has the
 * app open: without it the feed stops with the last client and every symbol goes idle, so admins
 * couldn't place or close a client's trades. `focus` (the symbols being worked on) is streamed first.
 */
function useFeedHeartbeat(focus: string[]) {
  const beat = useMutation(api.admin.presence.heartbeat);
  const leave = useMutation(api.admin.presence.leave);
  const key = [...new Set(focus)].join(",");
  useEffect(() => {
    const symbols = key ? key.split(",") : [];
    const send = () => {
      if (document.visibilityState === "visible") beat({ focus: symbols }).catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") send();
      else leave({}).catch(() => {});
    };
    send();
    const timer = setInterval(send, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [key, beat, leave]);
  // Leaving the page (not just changing focus) lets the feed wind down when nobody is watching.
  useEffect(() => () => void leave({}).catch(() => {}), [leave]);
}

/**
 * The live price board (one small reactive document). Valuation happens here in the browser, so
 * equity and P/L update every tick without re-running admin queries. While the page is open it
 * keeps the feed streaming, `focus` first.
 */
export function useBoard(focus: string[] = []) {
  useFeedHeartbeat(focus);
  const board = useQuery(api.market.board, {});
  const symbols = useQuery(api.market.symbols, {});
  const specs = useMemo(() => new Map<string, SymbolSpec>((symbols ?? []).map((s) => [s.symbol, s])), [symbols]);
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
    /** The quote an account of this type trades on, with the client's own spread when they have one. */
    const quote = (symbol: string, type: AccountType, spread: CustomSpread | null): BidAsk | undefined => {
      const q = board.quotes[symbol];
      if (!q) return undefined;
      const spec = specs.get(symbol);
      // Until the specs arrive there's no price to show rather than a wrong one.
      if (spread && !spec) return undefined;
      return accountQuote(q, type, spread && spec ? withCustomSpread(spec, spread) : null);
    };
    const quoteOf = (p: PositionLike) => quote(p.symbol, p.accountType ?? "standard", p.spread);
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
    return { ...board, specs, rates, quote, pnl, metrics, state, price, skew };
  }, [board, specs]);
}
