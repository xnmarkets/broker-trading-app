"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Crosshair, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo, useRef, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { DateRangeFilter, FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Side } from "@/components/users/user-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Board } from "@/hooks/use-board";
import { useDebounced } from "@/hooks/use-debounced";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { dateTime } from "@/lib/format";
import { PositionDialogs, reportBulk, type PositionAction, type PositionTarget } from "./position-dialogs";

export type Row = FunctionReturnType<typeof api.admin.positions.list>["page"][number];

const STATUS_LABEL: Record<Row["status"], string> = {
  open: "Open",
  partially_closed: "Partially closed",
  closed: "Closed",
  pending: "Pending",
  rejected: "Rejected",
};
const STATUS_CLASS: Record<Row["status"], string> = {
  open: "border-primary/30 bg-primary/10 text-primary",
  partially_closed: "border-warning/30 bg-warning/10 text-warning",
  closed: "",
  pending: "border-sky-500/30 bg-sky-500/10 text-sky-600",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function PositionStatus({ status }: { status: Row["status"] }) {
  return (
    <Badge variant="outline" className={STATUS_CLASS[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export const targetOf = (r: Row): PositionTarget => ({
  id: r.kind === "position" ? (r.id as Id<"positions">) : null,
  ticket: r.ticket ?? "",
  accountId: r.accountId,
  accountNumber: r.accountNumber,
  symbol: r.symbol,
  side: r.side,
  lots: r.lots,
  openPrice: r.openPrice ?? "0",
  sl: r.sl,
  tp: r.tp,
  margin: r.margin ?? "0",
  swap: r.swap ?? "0.00",
  commission: r.commission ?? "0.00",
  accountType: r.accountType,
  spread: r.spread,
  // KEEP (Flip side): passes the server's flippable flag to the dialogs.
  flippable: r.flippable,
});

/** The P/L shown and filtered on: floating for open positions (live), realized for closed trades. */
const pnlOf = (r: Row, board: Board | undefined): number | null =>
  r.kind === "position" ? (board?.pnl({ ...targetOf(r) }) ?? null) : r.realizedPnl !== null ? Number(r.realizedPnl) : null;

export function PositionsTable({ board }: { board: Board | undefined }) {
  const me = useMe();
  const symbols = useQuery(api.admin.markets.symbols);
  const [f, setF] = useQueryStates({
    status: parseAsStringLiteral(["open", "closed", "pending", "rejected"] as const).withDefault("open"),
    account: parseAsString.withDefault(""),
    symbol: parseAsString,
    side: parseAsStringLiteral(["buy", "sell"] as const),
    from: parseAsInteger,
    to: parseAsInteger,
    pnl: parseAsStringLiteral(["profit", "loss"] as const),
    minPnl: parseAsString,
    maxPnl: parseAsString,
  });
  const account = useDebounced(f.account.trim(), 300);
  const args = {
    status: f.status,
    ...(account ? { account } : {}),
    ...(f.symbol ? { symbol: f.symbol } : {}),
    ...(f.side ? { side: f.side } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.positions.list, args, { initialNumItems: 50 });
  const [action, setAction] = useState<{ target: PositionTarget; action: PositionAction } | null>(null);
  const [bulk, setBulk] = useState<{ rows: Row[]; clear: () => void } | null>(null);
  const canManage = me.can("positions.manage");
  const canTrade = me.can("users.trading");
  const canCorrect = me.can("positions.correct");

  // P/L filters run here against live values (floating P/L moves every tick).
  const data = useMemo(() => {
    if (!results) return results;
    const min = f.minPnl !== null && f.minPnl !== "" ? Number(f.minPnl) : null;
    const max = f.maxPnl !== null && f.maxPnl !== "" ? Number(f.maxPnl) : null;
    if (!f.pnl && min === null && max === null) return results;
    return results.filter((r) => {
      const p = pnlOf(r, board);
      if (p === null) return false;
      if (f.pnl === "profit" && p < 0) return false;
      if (f.pnl === "loss" && p >= 0) return false;
      if (min !== null && !Number.isNaN(min) && p < min) return false;
      if (max !== null && !Number.isNaN(max) && p > max) return false;
      return true;
    });
  }, [results, board, f.pnl, f.minPnl, f.maxPnl]);

  const onExport = useTableExport<Row>(
    `positions_${f.status}`,
    ["status", "ticket", "client_name", "client_id", "account", "symbol", "side", "lots", "original_lots", "entry_price", "original_entry_price", "close_or_current_price", "sl", "tp", "swap", "commission", "pnl_usd", "opened", "closed", "reason"],
    (r) => [
      r.status,
      r.ticket,
      r.clientName,
      r.clientId,
      r.accountNumber,
      r.symbol,
      r.side,
      r.lots,
      r.originalLots,
      r.openPrice,
      r.originalOpenPrice,
      r.closePrice ?? (r.kind === "position" ? board?.price(targetOf(r)) : null),
      r.sl,
      r.tp,
      r.swap,
      r.commission,
      pnlOf(r, board)?.toFixed(2),
      dateTime(r.openedAt),
      dateTime(r.closedAt),
      r.reason,
    ],
  );

  // Live prices change several times a second. The columns must not be rebuilt on each tick: the table
  // treats every cell renderer as a component, so new column functions remount every cell, which
  // closed an open row menu straight away. Cells read the latest prices from this ref instead (they
  // still re-render on each tick, because the table re-renders with its parent).
  const boardRef = useRef(board);
  boardRef.current = board;

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "ticket",
        header: "Position ID",
        accessorKey: "ticket",
        cell: ({ row }) =>
          row.original.ticket && row.original.kind !== "order" && row.original.kind !== "rejected" ? (
            <Link href={`/positions/${row.original.ticket}`} onClick={(e) => e.stopPropagation()} className="num text-xs font-medium underline-offset-4 hover:text-primary hover:underline">
              {row.original.ticket}
            </Link>
          ) : (
            <span className="num text-xs text-muted-foreground">{row.original.ticket ?? "—"}</span>
          ),
      },
      { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => <PositionStatus status={row.original.status} /> },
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
          </span>
        ),
      },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      {
        id: "side",
        header: "Side",
        accessorKey: "side",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1">
            <Side side={row.original.side} />
            {row.original.orderType && row.original.kind === "order" && <span className="font-mono text-[10px] text-muted-foreground uppercase">{row.original.orderType.replace("_", " ")}</span>}
          </span>
        ),
      },
      {
        id: "lots",
        header: "Volume",
        accessorFn: (r) => Number(r.lots),
        meta: { align: "right" },
        cell: ({ row }) => (
          <span className="num">
            {row.original.lots}
            {row.original.originalLots && <span className="block text-[10px] text-muted-foreground">of {row.original.originalLots}</span>}
          </span>
        ),
      },
      {
        id: "entry",
        header: "Entry",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => (
          <span className="num">
            {row.original.openPrice ?? "—"}
            {row.original.originalOpenPrice && <span className="block text-[10px] text-warning">filled {row.original.originalOpenPrice}</span>}
          </span>
        ),
      },
      {
        id: "price",
        header: "Current / close",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => <span className="num">{row.original.closePrice ?? (row.original.kind === "position" ? (boardRef.current?.price(targetOf(row.original)) ?? "—") : "—")}</span>,
      },
      { id: "sltp", header: "SL / TP", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num text-xs text-muted-foreground">{row.original.sl ?? "—"} / {row.original.tp ?? "—"}</span> },
      { id: "swap", header: "Swap", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num text-xs">{row.original.swap ?? "—"}</span> },
      { id: "commission", header: "Commission", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => <span className="num text-xs">{row.original.commission ?? "—"}</span> },
      {
        id: "pnl",
        header: f.status === "closed" ? "Realized P/L" : "Floating P/L",
        accessorFn: (r) => pnlOf(r, boardRef.current) ?? 0,
        meta: { align: "right" },
        cell: ({ row }) => (
          <span>
            <VirtualUsd value={pnlOf(row.original, boardRef.current)} pnl tag={false} className="font-medium" />
            {row.original.kind === "position" && row.original.realizedPnl && (
              <span className="block text-[10px] text-muted-foreground">
                realized <VirtualUsd value={row.original.realizedPnl} tag={false} />
              </span>
            )}
          </span>
        ),
      },
      { id: "opened", header: f.status === "pending" ? "Placed" : f.status === "rejected" ? "At" : "Opened", accessorKey: "openedAt", cell: ({ row }) => <RelativeTime ms={row.original.openedAt} className="text-xs text-muted-foreground" /> },
      { id: "closed", header: "Closed", accessorKey: "closedAt", cell: ({ row }) => (row.original.closedAt ? <RelativeTime ms={row.original.closedAt} className="text-xs text-muted-foreground" /> : <span className="text-muted-foreground">—</span>) },
      { id: "reason", header: "Reason", enableSorting: false, cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.reason ?? "—"}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const r = row.original;
          const t = targetOf(r);
          if (r.kind === "trade" && canCorrect) {
            return (
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  setAction({ target: t, action: "correct" });
                }}
              >
                Adjust
              </Button>
            );
          }
          if (r.kind !== "position" || !(canManage || canTrade || canCorrect)) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button size="icon" variant="ghost" aria-label="Position actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem asChild>
                  <Link href={`/positions/${r.ticket}`}>Open edit screen</Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {canManage && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "stops" })}>Edit SL / TP</DropdownMenuItem>}
                {canManage && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "partial" })}>Partial close</DropdownMenuItem>}
                {canTrade && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "close" })}>Close</DropdownMenuItem>}
                {canManage && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "reverse" })}>Reverse direction</DropdownMenuItem>}
                {/* KEEP (Flip side): menu item */}
                {canManage && r.flippable && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "flip" })}>Flip side</DropdownMenuItem>}
                {canCorrect && <DropdownMenuItem onSelect={() => setAction({ target: t, action: "correct" })}>Request correction</DropdownMenuItem>}
                {canManage && (
                  <DropdownMenuItem className="text-destructive" onSelect={() => setAction({ target: t, action: "emergency" })}>
                    Force close
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canManage, canTrade, canCorrect, f.status],
  );

  const filtered = Boolean(account || f.symbol || f.side || f.from || f.to || f.pnl || f.minPnl || f.maxPnl);
  return (
    <>
      <DataTable<Row>
        id={`position-control-${f.status}`}
        columns={columns}
        data={data}
        paging={{ status, loadMore }}
        getRowId={(r) => `${r.kind}:${r.id}`}
        rowHref={(r) => (r.ticket && (r.kind === "position" || r.kind === "trade") ? `/positions/${r.ticket}` : `/users/${r.accountId}`)}
        filtered={filtered}
        onClearFilters={() => void setF({ account: null, symbol: null, side: null, from: null, to: null, pnl: null, minPnl: null, maxPnl: null })}
        onExport={onExport}
        initialHidden={["swap", "commission", "closed", "reason"]}
        empty={{ icon: Crosshair, title: "Nothing here", body: "No positions match these filters." }}
        filters={
          <>
            <FilterSelect<"open" | "closed" | "pending" | "rejected">
              label="Status"
              value={f.status}
              onChange={(v) => void setF({ status: v ?? "open" })}
              options={[
                { value: "open", label: "Open & partially closed" },
                { value: "closed", label: "Closed" },
                { value: "pending", label: "Pending orders" },
                { value: "rejected", label: "Rejected" },
              ]}
            />
            <Input value={f.account} onChange={(e) => void setF({ account: e.target.value.replace(/\D/g, "") || null })} placeholder="Account #" className="h-9 w-32" aria-label="Account number" />
            <FilterSelect label="Symbol" value={f.symbol} onChange={(v) => void setF({ symbol: v })} options={(symbols ?? []).map((s) => ({ value: s.symbol, label: s.symbol }))} />
            <FilterSelect label="Side" value={f.side} onChange={(v) => void setF({ side: v })} options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]} />
            <DateRangeFilter label={f.status === "closed" ? "Closed" : "Opened"} from={f.from} to={f.to} onChange={(from, to) => void setF({ from, to })} />
            <FilterSelect label="P/L" value={f.pnl} onChange={(v) => void setF({ pnl: v })} options={[{ value: "profit", label: "In profit" }, { value: "loss", label: "In loss" }]} />
            <Input value={f.minPnl ?? ""} onChange={(e) => void setF({ minPnl: e.target.value.replace(/[^\d.-]/g, "") || null })} placeholder="Min P/L $" className="h-9 w-24" aria-label="Minimum P/L" />
            <Input value={f.maxPnl ?? ""} onChange={(e) => void setF({ maxPnl: e.target.value.replace(/[^\d.-]/g, "") || null })} placeholder="Max P/L $" className="h-9 w-24" aria-label="Maximum P/L" />
          </>
        }
        bulkActions={
          f.status === "open" && canManage
            ? (rows, clear) => (
                <Button size="sm" variant="outline" onClick={() => setBulk({ rows: rows.filter((r) => r.kind === "position"), clear })}>
                  Set SL / TP on {rows.length}
                </Button>
              )
            : undefined
        }
      />
      {action && <PositionDialogs key={`${action.action}:${action.target.ticket}`} target={action.target} action={action.action} board={board} onClose={() => setAction(null)} />}
      {bulk && <BulkStopsDialog rows={bulk.rows} onClose={() => setBulk(null)} onDone={bulk.clear} />}
    </>
  );
}

function BulkStopsDialog({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: () => void }) {
  const run = useMutation(api.admin.positions.bulkModifyStops);
  const [sl, setSl] = useState<string>("");
  const [tp, setTp] = useState<string>("");
  const [slMode, setSlMode] = useState<"keep" | "set" | "remove">("keep");
  const [tpMode, setTpMode] = useState<"keep" | "set" | "remove">("keep");
  const symbols = [...new Set(rows.map((r) => r.symbol))];
  const valid = (slMode !== "keep" || tpMode !== "keep") && (slMode !== "set" || /^\d+(\.\d+)?$/.test(sl)) && (tpMode !== "set" || /^\d+(\.\d+)?$/.test(tp));
  const arg = (mode: "keep" | "set" | "remove", value: string) => (mode === "keep" ? undefined : mode === "remove" ? null : value);
  const field = (label: string, mode: typeof slMode, setMode: (m: typeof slMode) => void, value: string, setValue: (v: string) => void) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <FilterSelect<"set" | "remove"> label="Keep" value={mode === "keep" ? null : mode} onChange={(v) => setMode(v ?? "keep")} options={[{ value: "set", label: "Set to" }, { value: "remove", label: "Remove" }]} className="w-28" />
        {mode === "set" && <Input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} className="num" inputMode="decimal" placeholder="price" />}
      </div>
    </div>
  );
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Bulk SL / TP · ${rows.length} position${rows.length === 1 ? "" : "s"}`}
      description={symbols.length > 1 ? `These positions are in ${symbols.join(", ")}: a price level usually only makes sense for one symbol. Each position is validated on its own; ineligible ones are skipped and listed.` : "Each position is validated on its own against the live price; ineligible ones are skipped and listed."}
      confirmLabel="Apply"
      disabled={!valid || rows.length === 0}
      onConfirm={async (reason) => {
        const res = await run({ positionIds: rows.map((r) => r.id as Id<"positions">), sl: arg(slMode, sl), tp: arg(tpMode, tp), reason });
        reportBulk(res);
        onDone();
      }}
    >
      {field("Stop loss", slMode, setSlMode, sl, setSl)}
      {field("Take profit", tpMode, setTpMode, tp, setTp)}
    </ActionDialog>
  );
}
