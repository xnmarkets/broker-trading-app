"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useMutation } from "convex/react";
import { MessageSquare, Tag, Users as UsersIcon } from "lucide-react";
import { parseAsBoolean, parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { ProBadge, StatusBadge, TagList } from "@/components/common/badges";
import { Badge } from "@/components/ui/badge";
import { VirtualUsd } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { DateRangeFilter, FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useBoard, type Board } from "@/hooks/use-board";
import { useDebounced } from "@/hooks/use-debounced";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { date, dateTime } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.users.list>["page"][number];

const yesNo = [
  { value: "yes" as const, label: "Yes" },
  { value: "no" as const, label: "No" },
];

export default function UsersPage() {
  const me = useMe();
  const board = useBoard();
  const [f, setF] = useQueryStates({
    q: parseAsString.withDefault(""),
    status: parseAsStringLiteral(["ACTIVE", "BLOCKED"] as const),
    pro: parseAsStringLiteral(["active", "expired", "never"] as const),
    from: parseAsInteger,
    to: parseAsInteger,
    inactive: parseAsInteger,
    positions: parseAsStringLiteral(["yes", "no"] as const),
    ticket: parseAsStringLiteral(["yes", "no"] as const),
    tag: parseAsString,
    sort: parseAsStringLiteral(["newest", "oldest", "last_active"] as const),
    mine: parseAsBoolean,
  });
  const q = useDebounced(f.q, 250);
  const args = {
    ...(q.trim() ? { search: q.trim() } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.pro ? { pro: f.pro } : {}),
    ...(f.from ? { signedUpFrom: f.from } : {}),
    ...(f.to ? { signedUpTo: f.to } : {}),
    ...(f.inactive ? { inactiveDays: f.inactive } : {}),
    ...(f.positions ? { hasPositions: f.positions === "yes" } : {}),
    ...(f.ticket ? { hasTicket: f.ticket === "yes" } : {}),
    ...(f.tag ? { tag: f.tag } : {}),
    ...(f.sort ? { sort: f.sort } : {}),
  };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.users.list, args, { initialNumItems: 50 });
  const filtered = Object.keys(args).length > 0;
  const columns = useMemo(() => userColumns(board), [board]);
  const onExport = useTableExport<Row>(
    "users",
    ["account", "phone_masked", "signed_up", "last_active", "pro", "pro_until", "virtual_balance_usd", "virtual_equity_usd", "open_positions", "trades", "virtual_pnl_all_time_usd", "status", "tags"],
    (r) => [r.number, r.phone, dateTime(r.createdAt), dateTime(r.lastSeenAt), r.proState, r.proUntil ? date(r.proUntil) : "", r.balance, board ? board.metrics(r.balance, r.positions).equity.toFixed(2) : "", r.positions.length, r.tradeCount, r.realizedPnl, r.status, r.tags.join(" ")],
  );
  const [bulk, setBulk] = useState<{ kind: "tag" | "message"; rows: Row[]; clear: () => void } | null>(null);

  return (
    <>
      <PageHeader title="Users" description="Every trading account. Phones are masked; open a user to see live positions, payments and history." />
      <DataTable<Row>
        id="users"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/users/${r.id}`}
        search={{ value: f.q, onChange: (v) => void setF({ q: v || null }), placeholder: "Phone, account # or Clerk id" }}
        filtered={filtered}
        onClearFilters={() => void setF({ q: null, status: null, pro: null, from: null, to: null, inactive: null, positions: null, ticket: null, tag: null, sort: null })}
        onExport={onExport}
        initialHidden={["tags", "appVersion"]}
        empty={{ icon: UsersIcon, title: "No users yet", body: "Accounts appear here when someone signs in to the app with their phone number." }}
        filters={
          <>
            <FilterSelect label="Status" value={f.status} onChange={(v) => void setF({ status: v })} options={[{ value: "ACTIVE", label: "Active" }, { value: "BLOCKED", label: "Blocked" }]} />
            <FilterSelect label="Pro" value={f.pro} onChange={(v) => void setF({ pro: v })} options={[{ value: "active", label: "Pro active" }, { value: "expired", label: "Pro expired" }, { value: "never", label: "Never Pro" }]} />
            <DateRangeFilter label="Signed up" from={f.from} to={f.to} onChange={(from, to) => void setF({ from, to })} />
            <FilterSelect<"7" | "30" | "90">
              label="Activity"
              value={f.inactive ? (String(f.inactive) as "7" | "30" | "90") : null}
              onChange={(v) => void setF({ inactive: v ? Number(v) : null })}
              options={[{ value: "7", label: "Inactive > 7 days" }, { value: "30", label: "Inactive > 30 days" }, { value: "90", label: "Inactive > 90 days" }]}
            />
            <FilterSelect label="Open positions" value={f.positions} onChange={(v) => void setF({ positions: v })} options={yesNo} />
            <FilterSelect label="Support ticket" value={f.ticket} onChange={(v) => void setF({ ticket: v })} options={yesNo} />
            <Input value={f.tag ?? ""} onChange={(e) => void setF({ tag: e.target.value || null })} placeholder="Tag" className="h-9 w-28" aria-label="Filter by tag" />
            <FilterSelect label="Sort" value={f.sort} onChange={(v) => void setF({ sort: v })} options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "last_active", label: "Recently active" }]} />
          </>
        }
        bulkActions={
          me.can("users.notes") || me.can("messages.broadcast") || onExport
            ? (rows, clear) => (
                <>
                  {me.can("users.notes") && (
                    <Button size="sm" variant="outline" onClick={() => setBulk({ kind: "tag", rows, clear })}>
                      <Tag /> Add tag
                    </Button>
                  )}
                  {me.can("messages.broadcast") && (
                    <Button size="sm" variant="outline" onClick={() => setBulk({ kind: "message", rows, clear })}>
                      <MessageSquare /> Send notification
                    </Button>
                  )}
                  {onExport && (
                    <Button size="sm" variant="outline" onClick={() => void onExport(rows)}>
                      Export selected
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />
      {bulk?.kind === "tag" && <BulkTag rows={bulk.rows} onDone={() => { bulk.clear(); setBulk(null); }} onClose={() => setBulk(null)} />}
      {bulk?.kind === "message" && <BulkMessage rows={bulk.rows} onDone={() => { bulk.clear(); setBulk(null); }} onClose={() => setBulk(null)} />}
    </>
  );
}

function userColumns(board: Board | undefined): ColumnDef<Row, unknown>[] {
  return [
    {
      id: "number",
      header: "Account",
      accessorKey: "number",
      // A user holds one fiat wallet plus their trading wallets, so each row says which it is.
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <AccountLink id={row.original.id} number={row.original.number} name={row.original.name} />
          {row.original.kind === "fiat" ? (
            <Badge variant="outline" className="text-[10px] font-normal">
              Fiat
            </Badge>
          ) : row.original.label ? (
            <span className="text-xs text-muted-foreground">{row.original.label}</span>
          ) : null}
        </div>
      ),
    },
    { id: "phone", header: "Phone", accessorKey: "phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
    { id: "createdAt", header: "Signed up", accessorKey: "createdAt", cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{date(row.original.createdAt)}</span> },
    { id: "lastSeenAt", header: "Last active", accessorFn: (r) => r.lastSeenAt ?? 0, cell: ({ row }) => <RelativeTime ms={row.original.lastSeenAt} className="text-muted-foreground" /> },
    { id: "pro", header: "Pro", accessorFn: (r) => r.proUntil ?? 0, cell: ({ row }) => <ProBadge state={row.original.proState} until={row.original.proState === "active" ? row.original.proUntil : null} /> },
    { id: "balance", header: "Balance", accessorFn: (r) => Number(r.balance), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.balance} tag={false} /> },
    {
      id: "equity",
      header: "Equity",
      meta: { align: "right" },
      accessorFn: (r) => (board ? board.metrics(r.balance, r.positions).equity : Number(r.balance)),
      cell: ({ row }) => (row.original.positions.length === 0 ? <VirtualUsd value={row.original.balance} tag={false} className="text-muted-foreground" /> : <VirtualUsd value={board ? board.metrics(row.original.balance, row.original.positions).equity : null} tag={false} />),
    },
    { id: "positions", header: "Open", accessorFn: (r) => r.positions.length, meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.positions.length || "—"}</span> },
    { id: "trades", header: "Trades", accessorKey: "tradeCount", meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.tradeCount}</span> },
    { id: "pnl", header: "P/L all time", accessorFn: (r) => Number(r.realizedPnl), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.realizedPnl} pnl tag={false} /> },
    { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => (row.original.erased ? <span className="text-xs text-muted-foreground">Erased</span> : <StatusBadge status={row.original.status} />) },
    { id: "tags", header: "Tags", enableSorting: false, cell: ({ row }) => <TagList tags={row.original.tags} /> },
    { id: "appVersion", header: "App version", accessorKey: "appVersion", cell: ({ row }) => <span className="num text-xs text-muted-foreground">{row.original.appVersion ?? "—"}</span> },
  ];
}

function BulkTag({ rows, onDone, onClose }: { rows: Row[]; onDone: () => void; onClose: () => void }) {
  const bulkTag = useMutation(api.admin.users.bulkTag);
  const [tag, setTag] = useState("");
  const many = rows.length > 10;
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Tag ${rows.length} user${rows.length === 1 ? "" : "s"}`}
      description="Tags are internal labels for filtering; users never see them."
      requireReason={false}
      confirmText={many ? "CONFIRM" : undefined}
      confirmLabel="Add tag"
      disabled={!tag.trim()}
      preview={<>Adds <b>{tag.trim() || "…"}</b> to {rows.length} account{rows.length === 1 ? "" : "s"}. Each change is audited.</>}
      onConfirm={async () => {
        const n = await bulkTag({ accountIds: rows.map((r) => r.id), tag, ...(many ? { confirm: "CONFIRM" } : {}) });
        toast.success(`Tagged ${n} account${n === 1 ? "" : "s"}`);
        onDone();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="bulk-tag">Tag</Label>
        <Input id="bulk-tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. vip" autoFocus />
      </div>
    </ActionDialog>
  );
}

function BulkMessage({ rows, onDone, onClose }: { rows: Row[]; onDone: () => void; onClose: () => void }) {
  const create = useMutation(api.admin.messages.createBroadcast);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const many = rows.length > 10;
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Notify ${rows.length} user${rows.length === 1 ? "" : "s"}`}
      description="Sends an in-app notification to each selected account. Product news and account notices only, never trading tips."
      requireReason={false}
      confirmText={many ? "CONFIRM" : undefined}
      confirmLabel="Send"
      disabled={title.trim().length < 2 || body.trim().length < 2}
      preview={<>A broadcast to {rows.length} account{rows.length === 1 ? "" : "s"}; progress shows under Notifications.</>}
      onConfirm={async () => {
        await create({ title, body, route: null, segment: { kind: "accounts", numbers: rows.map((r) => r.number) } });
        toast.success("Broadcast queued");
        onDone();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="bm-title">Title</Label>
        <Input id="bm-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoFocus />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="bm-body">Message</Label>
        <Textarea id="bm-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={3} />
      </div>
    </ActionDialog>
  );
}
