"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery } from "convex/react";
import { FileCheck2 } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useMemo, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { dateTime } from "@/lib/format";
import { BeforeAfter, CORRECTION_LABEL } from "./position-dialogs";

export type Correction = FunctionReturnType<typeof api.admin.positions.corrections>["page"][number];

const STATUS_CLASS: Record<Correction["status"], string> = {
  pending: "border-warning/30 bg-warning/10 text-warning",
  applied: "border-primary/30 bg-primary/10 text-primary",
  rejected: "",
  failed: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function CorrectionStatus({ status }: { status: Correction["status"] }) {
  return (
    <Badge variant="outline" className={STATUS_CLASS[status]}>
      {status === "pending" ? "Pending approval" : status[0]!.toUpperCase() + status.slice(1)}
    </Badge>
  );
}

const valueText = (c: Correction) => (c.kind === "entry_price" || c.kind === "volume" ? c.value : `${Number(c.value) > 0 ? "+" : "−"}$${Math.abs(Number(c.value)).toFixed(2)}`);

/** The approval queue and history of every correction. */
export function CorrectionsTable() {
  const [status, setStatus] = useQueryState("cstatus", parseAsStringLiteral(["pending", "applied", "rejected", "failed"] as const));
  const { results, status: paging, loadMore } = usePaginatedQuery(api.admin.positions.corrections, status ? { status } : {}, { initialNumItems: 50 });
  const [review, setReview] = useState<Correction | null>(null);
  const me = useMe();
  const onExport = useTableExport<Correction>(
    "position_corrections",
    ["requested", "ticket", "account", "symbol", "side", "kind", "previous", "requested_value", "reference", "reason", "status", "requested_by", "reviewed_by", "reviewed", "review_note", "result"],
    (c) => [dateTime(c.requestedAt), c.ticket, c.accountNumber, c.symbol, c.side, c.kind, c.previous, c.value, c.reference, c.reason, c.status, c.requestedByEmail, c.reviewedByEmail, dateTime(c.reviewedAt), c.reviewNote, c.result],
  );
  const columns = useMemo<ColumnDef<Correction, unknown>[]>(
    () => [
      { id: "requested", header: "Requested", accessorKey: "requestedAt", cell: ({ row }) => <RelativeTime ms={row.original.requestedAt} className="text-xs text-muted-foreground" /> },
      {
        id: "ticket",
        header: "Position",
        accessorKey: "ticket",
        cell: ({ row }) => (
          <Link href={`/positions/${row.original.ticket}`} onClick={(e) => e.stopPropagation()} className="num text-xs font-medium underline-offset-4 hover:text-primary hover:underline">
            {row.original.ticket}
          </Link>
        ),
      },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      { id: "kind", header: "Correction", accessorKey: "kind", cell: ({ row }) => <span>{CORRECTION_LABEL[row.original.kind]}</span> },
      {
        id: "change",
        header: "Change",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="num text-xs">
            {row.original.previous} → <b>{valueText(row.original)}</b>
          </span>
        ),
      },
      { id: "reason", header: "Reason", enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 max-w-64 text-xs">{row.original.reason}</span> },
      { id: "reference", header: "Reference", enableSorting: false, cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.reference ?? "—"}</span> },
      { id: "by", header: "Requested by", accessorKey: "requestedByEmail", cell: ({ row }) => <span className="text-xs">{row.original.requestedByEmail}</span> },
      { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => <CorrectionStatus status={row.original.status} /> },
      { id: "result", header: "Result", enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 max-w-72 text-xs text-muted-foreground">{row.original.result ?? "—"}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          row.original.status === "pending" &&
          me.can("positions.approve") && (
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                setReview(row.original);
              }}
            >
              Review
            </Button>
          ),
      },
    ],
    [me],
  );
  return (
    <>
      <DataTable<Correction>
        id="position-corrections"
        columns={columns}
        data={results}
        paging={{ status: paging, loadMore }}
        getRowId={(r) => r.id}
        onRowClick={(r) => (r.status === "pending" && me.can("positions.approve") ? setReview(r) : undefined)}
        filtered={status !== null}
        onClearFilters={() => void setStatus(null)}
        onExport={onExport}
        initialHidden={["reference", "by"]}
        filters={
          <FilterSelect
            label="Status"
            value={status}
            onChange={(v) => void setStatus(v)}
            options={[
              { value: "pending", label: "Pending approval" },
              { value: "applied", label: "Applied" },
              { value: "rejected", label: "Rejected" },
              { value: "failed", label: "Failed" },
            ]}
          />
        }
        empty={{ icon: FileCheck2, title: "No corrections", body: "Entry-price, volume and accounting corrections appear here for a second admin to approve." }}
      />
      {review && <ReviewDialog c={review} onClose={() => setReview(null)} />}
    </>
  );
}

export function ReviewDialog({ c, onClose }: { c: Correction; onClose: () => void }) {
  const me = useMe();
  const approve = useMutation(api.admin.positions.approveCorrection);
  const reject = useMutation(api.admin.positions.rejectCorrection);
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const own = c.requestedBy === me.id;
  const blocked = own && me.role !== "owner";
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${mode === "approve" ? "Approve" : "Reject"} · ${CORRECTION_LABEL[c.kind]} on #${c.ticket}`}
      description={
        <>
          Requested by {c.requestedByEmail} · {dateTime(c.requestedAt)}. Reason: “{c.reason}”{c.reference ? ` · Ref ${c.reference}` : ""}.
          {own && !blocked && " You requested this yourself; as Owner you may approve it (recorded as self-approved)."}
        </>
      }
      destructive={mode === "reject"}
      disabled={mode === "approve" && blocked}
      requireReason={mode === "reject"}
      reasonLabel={mode === "reject" ? "Why it's rejected (saved in the audit log)" : "Note (optional)"}
      confirmLabel={mode === "approve" ? "Approve and apply" : "Reject"}
      preview={
        <>
          <BeforeAfter rows={[[CORRECTION_LABEL[c.kind], c.previous, valueText(c)]]} />
          <p className="mt-1 text-xs text-muted-foreground">
            {mode === "approve"
              ? "Applied immediately on approval. If the position changed in the meantime (closed, not enough margin), it's marked failed and nothing changes."
              : "Nothing changes; the request is kept in history as rejected."}
          </p>
          {blocked && <p className="mt-1 text-xs text-destructive">A different admin must approve a correction you requested.</p>}
        </>
      }
      onConfirm={async (note) => (mode === "approve" ? await approve({ id: c.id, ...(note ? { note } : {}) }) : await reject({ id: c.id, note }))}
      successMessage={(r) => (mode === "approve" ? `${(r as { status: string }).status === "applied" ? "Applied" : "Failed"}: ${(r as { result: string }).result}` : "Correction rejected")}
    >
      <div className="flex gap-2">
        <Button type="button" size="sm" variant={mode === "approve" ? "default" : "outline"} onClick={() => setMode("approve")}>
          Approve
        </Button>
        <Button type="button" size="sm" variant={mode === "reject" ? "destructive" : "outline"} onClick={() => setMode("reject")}>
          Reject
        </Button>
      </div>
    </ActionDialog>
  );
}
