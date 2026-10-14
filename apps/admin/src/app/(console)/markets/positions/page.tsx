"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Activity, Clock } from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { DateTime, RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { FilterSelect } from "@/components/data-table/filters";
import { FeedBadge } from "@/components/markets/feed-badge";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Side } from "@/components/users/user-tabs";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBoard, type Board } from "@/hooks/use-board";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { dateTime } from "@/lib/format";

type Pos = FunctionReturnType<typeof api.admin.markets.positions>["page"][number];
type Ord = FunctionReturnType<typeof api.admin.markets.orders>["page"][number];

export default function GlobalPositionsPage() {
  const [f, setF] = useQueryStates({ tab: parseAsStringLiteral(["positions", "orders"] as const).withDefault("positions"), symbol: parseAsString });
  const symbols = useQuery(api.admin.markets.symbols);
  const board = useBoard();
  const symbolFilter = (
    <FilterSelect label="Symbol" value={f.symbol} onChange={(v) => void setF({ symbol: v })} options={(symbols ?? []).map((s) => ({ value: s.symbol, label: s.symbol }))} />
  );
  return (
    <>
      <PageHeader title="Positions & orders" description="Every open position and pending order across all users, valued live. Force-close and cancel need a reason and notify the user." />
      <Tabs value={f.tab} onValueChange={(v) => void setF({ tab: v as "positions" | "orders" })}>
        <TabsList className="mb-4">
          <TabsTrigger value="positions">Open positions</TabsTrigger>
          <TabsTrigger value="orders">Pending orders</TabsTrigger>
        </TabsList>
        <TabsContent value="positions">
          <Positions symbol={f.symbol} board={board} filters={symbolFilter} onClear={() => void setF({ symbol: null })} />
        </TabsContent>
        <TabsContent value="orders">
          <Orders symbol={f.symbol} board={board} filters={symbolFilter} onClear={() => void setF({ symbol: null })} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Positions({ symbol, board, filters, onClear }: { symbol: string | null; board: Board | undefined; filters: React.ReactNode; onClear: () => void }) {
  const me = useMe();
  const close = useMutation(api.admin.users.forceClose);
  const [target, setTarget] = useState<Pos | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.markets.positions, symbol ? { symbol } : {}, { initialNumItems: 50 });
  const canTrade = me.can("users.trading");
  const onExport = useTableExport<Pos>(
    "positions",
    ["ticket", "account", "phone_masked", "symbol", "side", "lots", "open_price", "sl", "tp", "margin_usd_virtual", "pnl_usd_virtual", "opened"],
    (p) => [p.ticket, p.accountNumber, p.phone, p.symbol, p.side, p.lots, p.openPrice, p.sl, p.tp, p.margin, board?.pnl(p)?.toFixed(2), dateTime(p.openedAt)],
  );
  const columns = useMemo<ColumnDef<Pos, unknown>[]>(
    () => [
      { id: "ticket", header: "Ticket", accessorKey: "ticket", cell: ({ row }) => <span className="num text-xs">{row.original.ticket}</span> },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      { id: "side", header: "Side", accessorKey: "side", cell: ({ row }) => <Side side={row.original.side} /> },
      { id: "lots", header: "Lots", accessorFn: (r) => Number(r.lots), meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.lots}</span> },
      { id: "open", header: "Open", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.openPrice}</span> },
      { id: "price", header: "Price", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num">{board?.price(row.original) ?? "—"}</span> },
      { id: "feed", header: "Feed", enableSorting: false, cell: ({ row }) => <FeedBadge state={board?.state(row.original.symbol)} /> },
      { id: "sltp", header: "SL / TP", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num text-xs text-muted-foreground">{row.original.sl ?? "—"} / {row.original.tp ?? "—"}</span> },
      { id: "margin", header: "Margin", accessorFn: (r) => Number(r.margin), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.margin} tag={false} /> },
      { id: "pnl", header: "P/L", accessorFn: (r) => board?.pnl(r) ?? 0, meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={board?.pnl(row.original) ?? null} pnl tag={false} className="font-medium" /> },
      { id: "opened", header: "Opened", accessorKey: "openedAt", cell: ({ row }) => <RelativeTime ms={row.original.openedAt} className="text-xs text-muted-foreground" /> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canTrade && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                setTarget(row.original);
              }}
            >
              Close
            </Button>
          ),
      },
    ],
    [board, canTrade],
  );
  return (
    <>
      <DataTable<Pos>
        id="global-positions"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/users/${r.accountId}?tab=positions`}
        filters={filters}
        filtered={symbol !== null}
        onClearFilters={onClear}
        onExport={onExport}
        initialHidden={["phone", "sltp"]}
        empty={{ icon: Activity, title: "No open positions", body: "Positions users open in the app appear here, valued at the live price." }}
      />
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Close ${target.side} ${target.lots} ${target.symbol} for #${target.accountNumber}`}
          destructive
          confirmLabel="Close position"
          preview={
            <>
              Closes at the live price ({board?.price(target) ?? "—"}); P/L now <VirtualUsd value={board?.pnl(target) ?? null} pnl />. The user is notified.
            </>
          }
          onConfirm={async (reason) => {
            const r = await close({ accountId: target.accountId, positionId: target.id as Id<"positions">, reason });
            toast.success(`Closed at ${r.closePrice}`);
          }}
        />
      )}
    </>
  );
}

function Orders({ symbol, board, filters, onClear }: { symbol: string | null; board: Board | undefined; filters: React.ReactNode; onClear: () => void }) {
  const me = useMe();
  const cancel = useMutation(api.admin.users.cancelOrder);
  const [target, setTarget] = useState<Ord | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.markets.orders, symbol ? { symbol } : {}, { initialNumItems: 50 });
  const canTrade = me.can("users.trading");
  const onExport = useTableExport<Ord>(
    "pending_orders",
    ["ticket", "account", "phone_masked", "symbol", "type", "lots", "price", "sl", "tp", "expires", "created"],
    (o) => [o.ticket, o.accountNumber, o.phone, o.symbol, o.type, o.lots, o.price, o.sl, o.tp, dateTime(o.expiresAt), dateTime(o.createdAt)],
  );
  const columns = useMemo<ColumnDef<Ord, unknown>[]>(
    () => [
      { id: "ticket", header: "Ticket", accessorKey: "ticket", cell: ({ row }) => <span className="num text-xs">{row.original.ticket}</span> },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      { id: "type", header: "Type", accessorKey: "type", cell: ({ row }) => <span className="font-mono text-xs uppercase">{row.original.type.replace("_", " ")}</span> },
      { id: "lots", header: "Lots", accessorFn: (r) => Number(r.lots), meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.lots}</span> },
      { id: "price", header: "Price", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.price}</span> },
      {
        id: "market",
        header: "Market",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const q = board?.quotes[row.original.symbol];
          return q ? <span className="num text-muted-foreground">{q.bid} / {q.ask}</span> : <span className="text-muted-foreground">—</span>;
        },
      },
      { id: "sltp", header: "SL / TP", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num text-xs text-muted-foreground">{row.original.sl ?? "—"} / {row.original.tp ?? "—"}</span> },
      { id: "expires", header: "Expires", accessorKey: "expiresAt", cell: ({ row }) => (row.original.expiresAt ? <DateTime ms={row.original.expiresAt} /> : <span className="text-xs text-muted-foreground">GTC</span>) },
      { id: "created", header: "Placed", accessorKey: "createdAt", cell: ({ row }) => <RelativeTime ms={row.original.createdAt} className="text-xs text-muted-foreground" /> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canTrade && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                setTarget(row.original);
              }}
            >
              Cancel
            </Button>
          ),
      },
    ],
    [board, canTrade],
  );
  return (
    <>
      <DataTable<Ord>
        id="global-orders"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/users/${r.accountId}?tab=orders`}
        filters={filters}
        filtered={symbol !== null}
        onClearFilters={onClear}
        onExport={onExport}
        initialHidden={["phone", "sltp"]}
        empty={{ icon: Clock, title: "No pending orders", body: "Limit and stop orders waiting to trigger appear here." }}
      />
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Cancel ${target.type.replace("_", " ")} ${target.lots} ${target.symbol} @ ${target.price}`}
          destructive
          confirmLabel="Cancel order"
          preview={<>The order is removed for #{target.accountNumber} and won&apos;t trigger.</>}
          successMessage="Order cancelled"
          onConfirm={(reason) => cancel({ accountId: target.accountId, orderId: target.id, reason })}
        />
      )}
    </>
  );
}
