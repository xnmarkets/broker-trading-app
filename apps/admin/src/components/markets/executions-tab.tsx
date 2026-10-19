"use client";

import { ACCOUNT_TYPE_INFO, getSpec, inQuoteCcy, pointsToPrice } from "@protrade/shared";
import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { ReceiptText } from "lucide-react";
import { parseAsString, useQueryStates } from "nuqs";
import { useMemo } from "react";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { FilterSelect } from "@/components/data-table/filters";
import { AccountLink } from "@/components/users/account-link";
import { Side } from "@/components/users/user-tabs";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { dateTime } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.markets.executions>["page"][number];

const REASON: Record<Row["reason"], string> = {
  market: "Market order",
  pending: "Pending order",
  manual: "Closed by user",
  sl: "Stop loss",
  tp: "Take profit",
  stop_out: "Stop-out",
  reset: "Account reset",
  admin: "Closed by support",
  outage: "Feed outage",
};

/** Slippage with its unit, signed: positive = worse for the user. */
function slippageOf(r: Row): { text: string; tone: string } | null {
  const spec = getSpec(r.symbol);
  if (!spec || r.slippage === null) return null;
  const n = Number(r.slippage);
  const text = `${n > 0 ? "+" : n < 0 ? "−" : ""}${inQuoteCcy(r.slippage.replace("-", ""), spec)}`;
  return { text, tone: n > 0 ? "text-destructive" : n < 0 ? "text-success" : "text-muted-foreground" };
}

/** Markup as a price difference with its unit; null when the quote predates the log. */
function markupOf(r: Row): string | null {
  const spec = getSpec(r.symbol);
  if (!spec || r.markupPoints === null) return null;
  return inQuoteCcy(pointsToPrice(r.markupPoints, spec), spec);
}

function Pair({ bid, ask }: { bid: string | null; ask: string | null }) {
  if (bid === null || ask === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="num whitespace-nowrap">
      {bid} <span className="text-muted-foreground">/</span> {ask}
    </span>
  );
}

/**
 * Every fill (open and close) and rejected order, with the market quote, the account type's client
 * quote, the markup, the requested and executed price, slippage and commission. Buys fill at the
 * client Ask and close at the Bid; sells the other way round.
 */
export function ExecutionsTab() {
  const [f, setF] = useQueryStates({ symbol: parseAsString, ticket: parseAsString });
  const symbols = useQuery(api.admin.markets.symbols);
  const ticket = f.ticket?.trim() ?? "";
  const args = ticket ? { ticket } : f.symbol ? { symbol: f.symbol } : {};
  const { results, status, loadMore } = usePaginatedQuery(api.admin.markets.executions, args, { initialNumItems: 50 });
  const onExport = useTableExport<Row>(
    "executions",
    [
      "time",
      "ticket",
      "account",
      "account_type",
      "symbol",
      "side",
      "lots",
      "action",
      "reason",
      "market_bid",
      "market_ask",
      "markup_points",
      "client_bid",
      "client_ask",
      "requested_price",
      "executed_price",
      "slippage",
      "commission_usd",
      "reject_code",
      "reject_message",
    ],
    (r) => [
      dateTime(r.at),
      r.ticket,
      r.accountNumber,
      r.accountType,
      r.symbol,
      r.side,
      r.lots,
      r.action,
      r.reason,
      r.rawBid,
      r.rawAsk,
      r.markupPoints,
      r.bid,
      r.ask,
      r.requestedPrice,
      r.price,
      r.slippage,
      r.commission,
      r.rejectCode,
      r.message,
    ],
  );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { id: "at", header: "Time", accessorKey: "at", cell: ({ row }) => <DateTime ms={row.original.at} /> },
      { id: "ticket", header: "Ticket", accessorKey: "ticket", cell: ({ row }) => <span className="num text-xs">{row.original.ticket ?? "—"}</span> },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "type", header: "Account type", accessorKey: "accountType", cell: ({ row }) => <span className="text-xs whitespace-nowrap">{ACCOUNT_TYPE_INFO[row.original.accountType].name}</span> },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      { id: "side", header: "Side", accessorKey: "side", cell: ({ row }) => <Side side={row.original.side} /> },
      { id: "lots", header: "Lots", accessorFn: (r) => Number(r.lots), meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.lots}</span> },
      {
        id: "action",
        header: "Fill",
        accessorKey: "action",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Badge variant={row.original.action === "open" ? "success" : row.original.action === "reject" ? "danger" : "muted"}>
              {row.original.action === "open" ? "Open" : row.original.action === "reject" ? "Rejected" : "Close"}
            </Badge>
            {row.original.action === "reject" ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="cursor-help text-xs text-muted-foreground">{row.original.rejectCode}</span>
                </TooltipTrigger>
                <TooltipContent>{row.original.message}</TooltipContent>
              </Tooltip>
            ) : (
              <span className="text-xs text-muted-foreground">{REASON[row.original.reason]}</span>
            )}
          </div>
        ),
      },
      { id: "market", header: "Market Bid / Ask", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <Pair bid={row.original.rawBid} ask={row.original.rawAsk} /> },
      {
        id: "markup",
        header: "Markup",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const m = markupOf(row.original);
          return m === null ? <span className="text-muted-foreground">—</span> : <span className="num">{m}</span>;
        },
      },
      { id: "client", header: "Client Bid / Ask", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <Pair bid={row.original.bid} ask={row.original.ask} /> },
      { id: "requested", header: "Requested", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.requestedPrice ?? "—"}</span> },
      { id: "price", header: "Executed", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num font-medium">{row.original.price ?? "—"}</span> },
      {
        id: "slippage",
        header: "Slippage",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const s = slippageOf(row.original);
          return s ? <span className={`num ${s.tone}`}>{s.text}</span> : <span className="text-muted-foreground">—</span>;
        },
      },
      {
        id: "commission",
        header: "Commission",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => <span className="num">{row.original.commission === null ? "—" : `$${row.original.commission}`}</span>,
      },
    ],
    [],
  );
  return (
    <DataTable<Row>
      id="executions"
      columns={columns}
      data={results}
      paging={{ status, loadMore }}
      getRowId={(r) => r.id}
      rowHref={(r) => `/users/${r.accountId}?tab=positions`}
      search={{ value: f.ticket ?? "", onChange: (v) => void setF({ ticket: v || null }), placeholder: "Find a ticket…" }}
      filters={<FilterSelect label="Symbol" value={f.symbol} onChange={(v) => void setF({ symbol: v })} options={(symbols ?? []).map((s) => ({ value: s.symbol, label: s.symbol }))} />}
      filtered={f.symbol !== null}
      onClearFilters={() => void setF({ symbol: null })}
      onExport={onExport}
      savedViews={false}
      initialHidden={["client", "commission"]}
      empty={{
        icon: ReceiptText,
        title: "No executions yet",
        body: "Each time a position opens or closes, or an order is rejected, the market quote, client quote, markup, requested and executed price are logged here.",
      }}
    />
  );
}
