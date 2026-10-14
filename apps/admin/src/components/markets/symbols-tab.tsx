"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, CandlestickChart, Pause, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualTag } from "@/components/common/money";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Board } from "@/hooks/use-board";
import { api, type FunctionReturnType } from "@/lib/convex";
import { num } from "@/lib/format";
import { FeedBadge } from "./feed-badge";

export type SymbolRow = FunctionReturnType<typeof api.admin.markets.symbols>[number];

/** Spread in points from the live client quote. */
function spreadPoints(board: Board | undefined, s: SymbolRow): number | null {
  const q = board?.quotes[s.symbol];
  if (!q) return null;
  return Math.round((Number(q.ask) - Number(q.bid)) * 10 ** s.digits);
}

export function SymbolsTab({ board }: { board: Board | undefined }) {
  const me = useMe();
  const rows = useQuery(api.admin.markets.symbols);
  const [editing, setEditing] = useState<SymbolRow | null>(null);
  const canEdit = me.can("markets.manage");
  const columns = useMemo<ColumnDef<SymbolRow, unknown>[]>(
    () => [
      {
        id: "symbol",
        header: "Symbol",
        accessorKey: "symbol",
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5 font-medium">
              {row.original.symbol}
              {row.original.tradingPaused && (
                <Badge variant="danger">
                  <Pause /> Paused
                </Badge>
              )}
            </div>
            <div className="text-xs text-muted-foreground">{row.original.name}</div>
          </div>
        ),
      },
      { id: "type", header: "Type", accessorKey: "type", cell: ({ row }) => <span className="capitalize">{row.original.type}</span> },
      {
        id: "covered",
        header: "Plan coverage",
        accessorKey: "covered",
        cell: ({ row }) =>
          row.original.covered ? (
            <Badge variant="success">Covered</Badge>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="muted" className="cursor-help">
                  Not on plan
                </Badge>
              </TooltipTrigger>
              <TooltipContent>The current AllTick plan has no data for this symbol, so it can’t be traded.</TooltipContent>
            </Tooltip>
          ),
      },
      {
        id: "quote",
        header: "Bid / Ask",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const q = board?.quotes[row.original.symbol];
          return q ? (
            <span className="num whitespace-nowrap">
              {q.bid} <span className="text-muted-foreground">/</span> {q.ask}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        },
      },
      {
        id: "spread",
        header: "Spread",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const p = spreadPoints(board, row.original);
          return p === null ? <span className="text-muted-foreground">—</span> : <span className="num">{num(p)} pts</span>;
        },
      },
      { id: "feed", header: "Feed", enableSorting: false, cell: ({ row }) => <FeedBadge state={board?.state(row.original.symbol)} /> },
      {
        id: "tick",
        header: "Last tick",
        enableSorting: false,
        cell: ({ row }) => <RelativeTime ms={board?.quotes[row.original.symbol]?.at ?? null} className="text-xs text-muted-foreground" fallback="no tick" />,
      },
      {
        id: "markup",
        header: "Markup",
        accessorFn: (r) => r.effective.spreadMarkupPoints,
        meta: { align: "right" },
        cell: ({ row }) => <Overridable value={`${row.original.effective.spreadMarkupPoints} pts`} base={`${row.original.base.spreadMarkupPoints} pts`} />,
      },
      {
        id: "commission",
        header: "Commission / lot",
        accessorFn: (r) => Number(r.effective.commissionPerLot),
        meta: { align: "right" },
        cell: ({ row }) => <Overridable value={`$${row.original.effective.commissionPerLot}`} base={`$${row.original.base.commissionPerLot}`} />,
      },
      {
        id: "leverage",
        header: "Max leverage",
        accessorFn: (r) => r.effective.maxLeverage,
        meta: { align: "right" },
        cell: ({ row }) => <Overridable value={`1:${row.original.effective.maxLeverage}`} base={`1:${row.original.base.maxLeverage}`} />,
      },
      { id: "positions", header: "Open positions", accessorKey: "openPositions", meta: { align: "right" }, cell: ({ row }) => <span className="num">{num(row.original.openPositions)}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canEdit && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                setEditing(row.original);
              }}
            >
              <Pencil /> Edit
            </Button>
          ),
      },
    ],
    [board, canEdit],
  );
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>Changes to markup, commission, leverage and pausing affect new orders immediately. Open positions keep the terms they opened with; closing always works.</span>
        </div>
      )}
      <DataTable<SymbolRow>
        id="symbols"
        columns={columns}
        data={rows}
        getRowId={(r) => r.symbol}
        onRowClick={canEdit ? setEditing : undefined}
        savedViews={false}
        initialHidden={["type", "tick"]}
        empty={{ icon: CandlestickChart, title: "No symbols", body: "Symbols come from @protrade/shared. If this is empty, the backend didn't deploy correctly." }}
      />
      {editing && <EditSymbol row={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Overridable({ value, base }: { value: string; base: string }) {
  if (value === base) return <span className="num">{value}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="num cursor-help font-medium text-primary">{value}</span>
      </TooltipTrigger>
      <TooltipContent>Overridden. Default: {base}</TooltipContent>
    </Tooltip>
  );
}

function EditSymbol({ row, onClose }: { row: SymbolRow; onClose: () => void }) {
  const update = useMutation(api.admin.markets.updateSymbol);
  const [markup, setMarkup] = useState(String(row.effective.spreadMarkupPoints));
  const [commission, setCommission] = useState(row.effective.commissionPerLot);
  const [leverage, setLeverage] = useState(String(row.effective.maxLeverage));
  const [paused, setPaused] = useState(row.tradingPaused);
  const [note, setNote] = useState(row.note ?? "");

  const changes: string[] = [];
  if (paused !== row.tradingPaused) changes.push(paused ? `New ${row.symbol} orders are refused with “Trading is paused for this symbol”. Closing still works.` : `${row.symbol} opens for new orders again.`);
  if (Number(markup) !== row.effective.spreadMarkupPoints) changes.push(`Markup ${row.effective.spreadMarkupPoints} → ${markup} points on every new quote.`);
  if (commission !== row.effective.commissionPerLot) changes.push(`Commission $${row.effective.commissionPerLot} → $${commission} per lot (virtual) on new orders.`);
  if (Number(leverage) !== row.effective.maxLeverage) changes.push(`Max leverage 1:${row.effective.maxLeverage} → 1:${leverage} for new orders.`);

  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Edit ${row.symbol}`}
      description={`${row.name}. Leave a field at its default to remove the override.`}
      confirmLabel="Save changes"
      destructive={paused && !row.tradingPaused}
      disabled={changes.length === 0 && note === (row.note ?? "")}
      preview={changes.length ? <ul className="list-disc space-y-1 pl-4">{changes.map((c) => <li key={c}>{c}</li>)}</ul> : undefined}
      successMessage={`${row.symbol} updated`}
      onConfirm={(reason) =>
        update({
          symbol: row.symbol,
          tradingPaused: paused,
          spreadMarkupPoints: Number(markup) === row.base.spreadMarkupPoints ? null : Number(markup),
          commissionPerLot: commission === row.base.commissionPerLot ? null : commission,
          maxLeverage: Number(leverage) === row.base.maxLeverage ? null : Number(leverage),
          note: note.trim() || null,
          reason,
        })
      }
    >
      <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
        <span>
          <span className="block text-sm font-medium">Pause trading</span>
          <span className="block text-xs text-muted-foreground">Blocks new orders in {row.symbol}. Positions can still be closed.</span>
        </span>
        <Switch checked={paused} onCheckedChange={setPaused} />
      </label>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="sym-markup">Markup (points)</Label>
          <Input id="sym-markup" inputMode="numeric" value={markup} onChange={(e) => setMarkup(e.target.value)} className="num" />
          <p className="text-xs text-muted-foreground">Default {row.base.spreadMarkupPoints}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sym-comm">
            Commission / lot <VirtualTag />
          </Label>
          <Input id="sym-comm" inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} className="num" />
          <p className="text-xs text-muted-foreground">Default ${row.base.commissionPerLot}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sym-lev">Max leverage</Label>
          <Input id="sym-lev" inputMode="numeric" value={leverage} onChange={(e) => setLeverage(e.target.value)} className="num" />
          <p className="text-xs text-muted-foreground">Default 1:{row.base.maxLeverage}</p>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sym-note">Note shown to admins</Label>
        <Input id="sym-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Paused during the NFP release" />
      </div>
    </ActionDialog>
  );
}
