"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Megaphone } from "lucide-react";
import { useMemo, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, type FunctionReturnType } from "@/lib/convex";
import { date, num } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.messages.broadcasts>["page"][number];

export function segmentLabel(s: Row["segment"]): string {
  switch (s.kind) {
    case "all":
      return "Everyone";
    case "pro":
      return "Pro users";
    case "non_pro":
      return "Free users";
    case "inactive":
      return `Inactive ${s.days}+ days`;
    case "open_positions":
      return "Has open positions";
    case "signed_up":
      return `Signed up ${date(s.from)} – ${date(s.to - 1)}`;
    case "accounts":
      return `${num(s.numbers.length)} listed accounts`;
  }
}

const STATUS: Record<Row["status"], ["success" | "warning" | "muted" | "outline", string]> = {
  scheduled: ["outline", "Scheduled"],
  sending: ["warning", "Sending"],
  done: ["success", "Sent"],
  cancelled: ["muted", "Cancelled"],
};

export function History() {
  const me = useMe();
  const cancel = useMutation(api.admin.messages.cancelBroadcast);
  const [target, setTarget] = useState<Row | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.messages.broadcasts, {}, { initialNumItems: 25 });
  const canCancel = me.can("messages.broadcast");
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "title",
        header: "Message",
        accessorKey: "title",
        cell: ({ row }) => (
          <div className="max-w-sm">
            <div className="truncate font-medium">{row.original.title}</div>
            <div className="truncate text-xs text-muted-foreground">{row.original.body}</div>
          </div>
        ),
      },
      { id: "segment", header: "Audience", enableSorting: false, cell: ({ row }) => segmentLabel(row.original.segment) },
      { id: "when", header: "Send time", accessorKey: "scheduledAt", cell: ({ row }) => <DateTime ms={row.original.scheduledAt} /> },
      {
        id: "status",
        header: "Status",
        accessorKey: "status",
        cell: ({ row }) => {
          const [variant, label] = STATUS[row.original.status];
          return <Badge variant={variant}>{label}</Badge>;
        },
      },
      {
        id: "progress",
        header: "Progress",
        accessorKey: "progress",
        cell: ({ row }) => (
          <div className="flex w-44 items-center gap-2">
            <Progress value={row.original.progress * 100} className="h-1.5" />
            <span className="num w-20 text-right text-xs text-muted-foreground">
              {num(row.original.sentCount)}
              {row.original.targetCount > 0 && ` / ${num(row.original.targetCount)}`}
            </span>
          </div>
        ),
      },
      { id: "by", header: "By", accessorKey: "createdBy", cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.createdBy ?? "—"}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canCancel &&
          row.original.status === "scheduled" && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setTarget(row.original)}>
              Cancel
            </Button>
          ),
      },
    ],
    [canCancel],
  );
  return (
    <>
      <DataTable<Row>
        id="broadcasts"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        savedViews={false}
        empty={{ icon: Megaphone, title: "No broadcasts yet", body: "Broadcasts you send or schedule appear here with live delivery progress." }}
      />
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Cancel “${target.title}”`}
          destructive
          requireReason={false}
          confirmLabel="Cancel broadcast"
          preview={<>Nobody receives it. You can compose it again later.</>}
          successMessage="Broadcast cancelled"
          onConfirm={() => cancel({ broadcastId: target.id })}
        />
      )}
    </>
  );
}
