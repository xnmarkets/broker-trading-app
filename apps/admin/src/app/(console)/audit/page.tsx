"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { ScrollText } from "lucide-react";
import Link from "next/link";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { CopyId } from "@/components/common/copy-id";
import { PageHeader } from "@/components/common/page-header";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { DateRangeFilter, FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { DiffView } from "@/components/users/user-tabs";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useDebounced } from "@/hooks/use-debounced";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { dateTime } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.audit.list>["page"][number];

const TARGETS = ["account", "payment", "webhook", "razorpay", "plan", "coupon", "symbol", "spread", "spread_group", "position", "broadcast", "announcement", "ticket", "saved_reply", "legal", "config", "admin", "export"];

/** Where an audit target lives in the console, when it has a page. */
function targetHref(r: Row): string | null {
  switch (r.targetType) {
    case "account":
      return `/users/${r.targetId}`;
    case "payment":
      return `/payments/${r.targetId}`;
    case "ticket":
      return `/support/${r.targetId}`;
    case "legal":
      return `/content/legal?doc=${r.targetId}`;
    case "config":
      return "/content/settings";
    case "symbol":
      return "/markets";
    case "spread":
      return "/spreads";
    case "spread_group":
      return "/spreads?tab=groups";
    case "position":
      return `/positions/${r.targetId}`;
    case "plan":
    case "coupon":
      return "/plans";
    case "broadcast":
      return "/messages?tab=history";
    case "announcement":
      return "/messages?tab=announcements";
    default:
      return null;
  }
}

export default function AuditPage() {
  const me = useMe();
  const all = me.can("audit.view");
  const [f, setF] = useQueryStates({ admin: parseAsString, action: parseAsString, type: parseAsString, target: parseAsString.withDefault(""), from: parseAsInteger, to: parseAsInteger });
  const target = useDebounced(f.target.trim(), 300);
  const admins = useQuery(api.admin.admins.directory, all ? {} : "skip");
  const actions = useQuery(api.admin.audit.actions);
  const [open, setOpen] = useState<Row | null>(null);
  const args = {
    ...(f.admin ? { adminId: f.admin as Id<"admins"> } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(f.type ? { targetType: f.type } : {}),
    ...(f.type && target ? { targetId: target } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.audit.list, args, { initialNumItems: 50 });
  const onExport = useTableExport<Row>(
    "audit",
    ["time", "admin", "role", "action", "target_type", "target_id", "reason", "before", "after"],
    (r) => [dateTime(r.at), r.adminEmail, r.adminRole, r.action, r.targetType, r.targetId, r.reason, r.before === undefined ? "" : JSON.stringify(r.before), r.after === undefined ? "" : JSON.stringify(r.after)],
  );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { id: "at", header: "Time", accessorKey: "at", cell: ({ row }) => <DateTime ms={row.original.at} /> },
      {
        id: "admin",
        header: "Admin",
        accessorKey: "adminEmail",
        cell: ({ row }) => (
          <div>
            <div className="text-sm">{row.original.adminEmail}</div>
            <div className="text-xs text-muted-foreground capitalize">{row.original.adminRole}</div>
          </div>
        ),
      },
      { id: "action", header: "Action", accessorKey: "action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.action}</span> },
      {
        id: "target",
        header: "Target",
        accessorKey: "targetType",
        cell: ({ row }) => (
          <span className="flex items-center gap-1.5">
            <Badge variant="outline">{row.original.targetType}</Badge>
            <CopyId value={row.original.targetId} />
          </span>
        ),
      },
      { id: "reason", header: "Reason", enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 max-w-xs text-xs text-muted-foreground">{row.original.reason ?? "—"}</span> },
    ],
    [],
  );
  const filtered = Object.keys(args).length > 0;
  return (
    <>
      <PageHeader
        title="Audit log"
        description={all ? "Every action any admin took, with the reason and a before/after diff. Rows can't be edited or deleted." : "Actions you took, with the reason and a before/after diff. Owners and Admins see everyone's."}
      />
      <DataTable<Row>
        id="audit"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        onRowClick={setOpen}
        filtered={filtered}
        onClearFilters={() => void setF({ admin: null, action: null, type: null, target: null, from: null, to: null })}
        onExport={onExport}
        empty={{ icon: ScrollText, title: filtered ? "No matching actions" : "No admin actions yet", body: "Every change made in this console is recorded here automatically." }}
        filters={
          <>
            {all && <FilterSelect label="Admin" value={f.admin} onChange={(v) => void setF({ admin: v })} options={(admins ?? []).map((a) => ({ value: a.id, label: a.email }))} />}
            <FilterSelect label="Action" value={f.action} onChange={(v) => void setF({ action: v })} options={(actions ?? []).map((a) => ({ value: a, label: a }))} className="min-w-44" />
            <FilterSelect label="Target" value={f.type} onChange={(v) => void setF({ type: v, target: v ? f.target : null })} options={TARGETS.map((t) => ({ value: t, label: t }))} />
            {f.type && <Input value={f.target} onChange={(e) => void setF({ target: e.target.value || null })} placeholder={`${f.type} id`} className="h-9 w-56 font-mono text-xs" aria-label="Target id" />}
            <DateRangeFilter from={f.from} to={f.to} onChange={(from, to) => void setF({ from, to })} />
          </>
        }
      />
      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full sm:max-w-xl">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle className="font-mono text-base">{open.action}</SheetTitle>
                <SheetDescription>
                  {open.adminEmail} ({open.adminRole}) · {dateTime(open.at)}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 overflow-y-auto px-4 pb-6 text-sm">
                <dl className="grid grid-cols-[120px_1fr] gap-y-2">
                  <dt className="text-muted-foreground">Target</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{open.targetType}</Badge>
                    <CopyId value={open.targetId} short={false} />
                    {targetHref(open) && (
                      <Link href={targetHref(open)!} className="text-xs text-primary underline-offset-4 hover:underline">
                        Open
                      </Link>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">Reason</dt>
                  <dd className="whitespace-pre-line">{open.reason ?? <span className="text-muted-foreground">None given</span>}</dd>
                  {open.sessionId && (
                    <>
                      <dt className="text-muted-foreground">Session</dt>
                      <dd>
                        <CopyId value={open.sessionId} />
                      </dd>
                    </>
                  )}
                </dl>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Changes</div>
                  {open.before === undefined && open.after === undefined ? <p className="text-muted-foreground">No field changes recorded.</p> : <DiffView before={open.before} after={open.after} />}
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
