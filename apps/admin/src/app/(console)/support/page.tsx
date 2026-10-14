"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { LifeBuoy, MessageSquareText } from "lucide-react";
import { parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { SavedRepliesDialog } from "@/components/support/saved-replies";
import { CATEGORY_LABEL, Priority, SlaTimer, TicketStatus } from "@/components/support/ticket-bits";
import { AccountLink } from "@/components/users/account-link";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { dateTime, num } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = FunctionReturnType<typeof api.admin.support.tickets>["page"][number];
const VIEWS = ["open", "pending", "resolved", "mine", "all"] as const;

export default function SupportPage() {
  const [f, setF] = useQueryStates({ view: parseAsStringLiteral(VIEWS).withDefault("open") });
  const [repliesOpen, setRepliesOpen] = useState(false);
  const counts = useQuery(api.admin.support.counts);
  const args = f.view === "mine" ? { mine: true } : f.view === "all" ? {} : { status: f.view };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.support.tickets, args, { initialNumItems: 50 });
  const onExport = useTableExport<Row>(
    "tickets",
    ["created", "subject", "category", "status", "priority", "assignee", "account", "phone_masked", "first_response", "updated"],
    (t) => [dateTime(t.createdAt), t.subject, t.category, t.status, t.priority, t.assignee?.name, t.accountNumber, t.phone, dateTime(t.firstResponseAt), dateTime(t.updatedAt)],
  );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "subject",
        header: "Ticket",
        accessorKey: "subject",
        cell: ({ row }) => (
          <div className="max-w-md">
            <div className="flex items-center gap-1.5">
              {row.original.awaitingAdmin && row.original.status !== "resolved" && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Waiting on support" />}
              <span className="truncate font-medium">{row.original.subject}</span>
            </div>
            <div className="text-xs text-muted-foreground">{CATEGORY_LABEL[row.original.category] ?? row.original.category}</div>
          </div>
        ),
      },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => <TicketStatus status={row.original.status} /> },
      {
        id: "priority",
        header: "Priority",
        accessorFn: (r) => ["low", "normal", "high", "urgent"].indexOf(r.priority),
        cell: ({ row }) => <Priority priority={row.original.priority} />,
      },
      { id: "assignee", header: "Assignee", accessorFn: (r) => r.assignee?.name ?? "", cell: ({ row }) => row.original.assignee?.name ?? <span className="text-muted-foreground">Unassigned</span> },
      {
        id: "sla",
        header: "Waiting",
        accessorFn: (r) => (r.awaitingAdmin && r.status !== "resolved" ? r.updatedAt : Number.MAX_SAFE_INTEGER),
        cell: ({ row }) => <SlaTimer awaitingAdmin={row.original.awaitingAdmin} since={row.original.updatedAt} status={row.original.status} />,
      },
      { id: "created", header: "Opened", accessorKey: "createdAt", cell: ({ row }) => <RelativeTime ms={row.original.createdAt} className="text-xs text-muted-foreground" /> },
    ],
    [],
  );
  return (
    <>
      <PageHeader
        title="Support inbox"
        description="Tickets from the app's Help & feedback screen. Replies reach the user as an in-app notification and in their ticket thread."
        actions={
          <Button variant="outline" onClick={() => setRepliesOpen(true)}>
            <MessageSquareText /> Saved replies
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Count label="Open" value={counts?.open} onClick={() => void setF({ view: "open" })} active={f.view === "open"} />
        <Count label="Waiting on user" value={counts?.pending} onClick={() => void setF({ view: "pending" })} active={f.view === "pending"} />
        <Count label="Assigned to me" value={counts?.mine} onClick={() => void setF({ view: "mine" })} active={f.view === "mine"} />
        <Count label="Open over 24 h" value={counts?.overdue} tone={counts && counts.overdue > 0 ? "danger" : undefined} onClick={() => void setF({ view: "open" })} />
      </div>
      <DataTable<Row>
        id="tickets"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/support/${r.id}`}
        onExport={onExport}
        initialHidden={["phone"]}
        toolbarExtra={
          <ToggleGroup type="single" size="sm" variant="outline" value={f.view} onValueChange={(v) => v && void setF({ view: v as (typeof VIEWS)[number] })}>
            <ToggleGroupItem value="open" className="px-3">Open</ToggleGroupItem>
            <ToggleGroupItem value="pending" className="px-3">Waiting</ToggleGroupItem>
            <ToggleGroupItem value="resolved" className="px-3">Resolved</ToggleGroupItem>
            <ToggleGroupItem value="mine" className="px-3">Mine</ToggleGroupItem>
            <ToggleGroupItem value="all" className="px-3">All</ToggleGroupItem>
          </ToggleGroup>
        }
        empty={{
          icon: LifeBuoy,
          title: f.view === "open" ? "Inbox zero" : "No tickets here",
          body: "Users open tickets from Settings → Help & feedback in the app. New ones land in Open.",
        }}
      />
      <SavedRepliesDialog open={repliesOpen} onOpenChange={setRepliesOpen} />
    </>
  );
}

function Count({ label, value, onClick, active, tone }: { label: string; value: number | undefined; onClick: () => void; active?: boolean; tone?: "danger" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-left shadow-sm transition-colors hover:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        active && "border-primary/50 bg-primary/5",
      )}
    >
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className={cn("num text-xl font-semibold", tone === "danger" && "text-destructive")}>{value === undefined ? "…" : num(value)}</span>
    </button>
  );
}
