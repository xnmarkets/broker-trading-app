"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery } from "convex/react";
import { Gauge, MoreHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { cn } from "@/lib/utils";

type Row = FunctionReturnType<typeof api.admin.positions.clientExposure>[number];

/** Margin level, red at or below stop-out, amber at or below margin call. */
function Level({ r }: { r: Row }) {
  if (r.marginLevel === null) return <span className="text-muted-foreground">—</span>;
  const l = Number(r.marginLevel);
  return (
    <span className={cn("num font-medium", l <= Number(r.stopOutLevel) ? "text-destructive" : l <= Number(r.marginCallLevel) ? "text-warning" : "")}>
      {l.toLocaleString("en-US", { maximumFractionDigits: 0 })}%
    </span>
  );
}

/** Client-level exposure: margin level, equity and aggregate Buy / Sell volume. Riskiest first. */
export function ExposureTable() {
  const me = useMe();
  const rows = useQuery(api.admin.positions.clientExposure);
  const setTrading = useMutation(api.admin.positions.setAccountTrading);
  const closeAll = useMutation(api.admin.users.forceCloseAll);
  const [target, setTarget] = useState<{ row: Row; action: "trading" | "closeAll" } | null>(null);
  const canManage = me.can("positions.manage");
  const canTrade = me.can("users.trading");
  const onExport = useTableExport<Row>(
    "client_exposure",
    ["account", "client_name", "client_id", "positions", "buy_lots", "sell_lots", "net_lots", "symbols", "balance", "equity", "floating_pnl", "used_margin", "free_margin", "margin_level_pct", "trading"],
    (r) => [r.accountNumber, r.clientName, r.clientId, r.positions, r.buyLots, r.sellLots, r.netLots, r.symbols.join(" "), r.balance, r.equity, r.floatingPnl, r.usedMargin, r.freeMargin, r.marginLevel, r.tradingDisabled ? "disabled" : "enabled"],
  );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "account",
        header: "Account",
        accessorKey: "accountNumber",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5">
            <AccountLink id={row.original.accountId} number={row.original.accountNumber} />
            {row.original.tradingDisabled && (
              <Badge variant="outline" className="border-destructive/30 px-1 text-[10px] text-destructive">
                no trading
              </Badge>
            )}
            {row.original.status === "BLOCKED" && <Badge variant="destructive">Blocked</Badge>}
          </span>
        ),
      },
      {
        id: "client",
        header: "Client",
        accessorFn: (r) => r.clientName ?? "",
        cell: ({ row }) => (
          <div className="leading-tight">
            <div className="text-sm">{row.original.clientName ?? <span className="text-muted-foreground">No KYC name</span>}</div>
            <div className="num text-[11px] text-muted-foreground">ID {row.original.clientId}</div>
          </div>
        ),
      },
      { id: "positions", header: "Positions", accessorKey: "positions", meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.positions}</span> },
      { id: "buy", header: "Buy lots", accessorFn: (r) => Number(r.buyLots), meta: { align: "right" }, cell: ({ row }) => <span className="num text-profit">{row.original.buyLots}</span> },
      { id: "sell", header: "Sell lots", accessorFn: (r) => Number(r.sellLots), meta: { align: "right" }, cell: ({ row }) => <span className="num text-loss">{row.original.sellLots}</span> },
      { id: "net", header: "Net", accessorFn: (r) => Number(r.netLots), meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.netLots}</span> },
      { id: "symbols", header: "Symbols", enableSorting: false, cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.symbols.join(", ")}</span> },
      { id: "equity", header: "Equity", accessorFn: (r) => Number(r.equity), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.equity} tag={false} /> },
      { id: "floating", header: "Floating P/L", accessorFn: (r) => Number(r.floatingPnl), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.floatingPnl} pnl tag={false} /> },
      { id: "used", header: "Margin", accessorFn: (r) => Number(r.usedMargin), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.usedMargin} tag={false} /> },
      { id: "free", header: "Free margin", accessorFn: (r) => Number(r.freeMargin), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.freeMargin} tag={false} /> },
      { id: "level", header: "Margin level", accessorFn: (r) => (r.marginLevel === null ? Infinity : Number(r.marginLevel)), meta: { align: "right" }, cell: ({ row }) => <Level r={row.original} /> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          (canManage || canTrade) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button size="icon" variant="ghost" aria-label="Account actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                {canManage && <DropdownMenuItem onSelect={() => setTarget({ row: row.original, action: "trading" })}>{row.original.tradingDisabled ? "Enable trading" : "Disable trading"}</DropdownMenuItem>}
                {canTrade && (
                  <DropdownMenuItem className="text-destructive" onSelect={() => setTarget({ row: row.original, action: "closeAll" })}>
                    Close all positions
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ),
      },
    ],
    [canManage, canTrade],
  );
  return (
    <>
      <DataTable<Row>
        id="client-exposure"
        columns={columns}
        data={rows}
        getRowId={(r) => r.accountId}
        rowHref={(r) => `/positions?tab=positions&status=open&account=${r.accountNumber}`}
        onExport={onExport}
        initialHidden={["symbols", "free"]}
        empty={{ icon: Gauge, title: "No exposure", body: "Accounts with open positions appear here, riskiest margin level first." }}
      />
      {target?.action === "trading" && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`${target.row.tradingDisabled ? "Enable" : "Disable"} trading for #${target.row.accountNumber}`}
          destructive={!target.row.tradingDisabled}
          confirmLabel={target.row.tradingDisabled ? "Enable trading" : "Disable trading"}
          preview={
            target.row.tradingDisabled ? (
              <>The client can place new orders again.</>
            ) : (
              <>New market and pending orders are refused. The client can still close positions, change SL / TP, cancel orders and move funds. The client is notified.</>
            )
          }
          onConfirm={(reason) => setTrading({ accountId: target.row.accountId, enabled: target.row.tradingDisabled, reason })}
          successMessage={target.row.tradingDisabled ? "Trading enabled" : "Trading disabled"}
        />
      )}
      {target?.action === "closeAll" && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Close all ${target.row.positions} positions of #${target.row.accountNumber}`}
          destructive
          confirmText={target.row.accountNumber}
          confirmLabel="Close all"
          preview={
            <>
              Each position closes at its live price; floating P/L now <VirtualUsd value={target.row.floatingPnl} pnl />. Symbols without a live price are skipped and listed.
            </>
          }
          onConfirm={(reason) => closeAll({ accountId: target.row.accountId, reason })}
          successMessage={(r) => {
            const x = r as { closed: number; skipped: string[]; profit: string };
            return `Closed ${x.closed} · P/L $${x.profit}${x.skipped.length ? ` · skipped ${x.skipped.join(", ")}` : ""}`;
          }}
        />
      )}
    </>
  );
}
