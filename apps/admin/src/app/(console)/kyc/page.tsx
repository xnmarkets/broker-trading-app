"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { IdCard } from "lucide-react";
import { parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo } from "react";
import { KYC_ID_TYPES, kycLabel } from "@protrade/shared";
import { KycBadge } from "@/components/common/badges";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { AccountLink } from "@/components/users/account-link";
import { useNow } from "@/hooks/use-now";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, type FunctionReturnType } from "@/lib/convex";
import { ago, num } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = FunctionReturnType<typeof api.admin.kyc.list>["page"][number];
const VIEWS = ["pending", "approved", "rejected", "all"] as const;

export default function KycQueuePage() {
  const [f, setF] = useQueryStates({ view: parseAsStringLiteral(VIEWS).withDefault("pending") });
  const counts = useQuery(api.admin.kyc.counts);
  const now = useNow(60_000);
  const args = f.view === "all" ? {} : { status: f.view };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.kyc.list, args, { initialNumItems: 50 });
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "name",
        header: "Applicant",
        accessorKey: "fullName",
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.fullName}</div>
            <div className="text-xs text-muted-foreground">{row.original.country}</div>
          </div>
        ),
      },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "idType", header: "ID document", accessorFn: (r) => kycLabel(KYC_ID_TYPES, r.idType) },
      { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => <KycBadge status={row.original.status} short /> },
      { id: "submitted", header: "Submitted", accessorKey: "submittedAt", cell: ({ row }) => <RelativeTime ms={row.original.submittedAt} className="text-xs text-muted-foreground" /> },
      {
        id: "reviewed",
        header: "Reviewed",
        accessorFn: (r) => r.reviewedAt ?? 0,
        cell: ({ row }) =>
          row.original.reviewedAt ? (
            <span className="text-xs text-muted-foreground">
              <RelativeTime ms={row.original.reviewedAt} /> · {row.original.reviewer}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          ),
      },
    ],
    [],
  );
  return (
    <>
      <PageHeader
        title="KYC verification"
        description="Identity documents users submit from the app. Until a submission is approved, that user can't deposit or open trades. Users are notified of every decision."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Waiting for review" value={counts?.pending === undefined ? undefined : num(counts.pending)} active={f.view === "pending"} onClick={() => void setF({ view: "pending" })} />
        <Tile
          label="Oldest waiting"
          value={counts === undefined ? undefined : counts.oldestPendingAt ? ago(counts.oldestPendingAt, now) : "—"}
          tone={counts?.oldestPendingAt && now - counts.oldestPendingAt > 24 * 3600_000 ? "danger" : undefined}
          onClick={() => void setF({ view: "pending" })}
        />
      </div>
      <DataTable<Row>
        id="kyc"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/kyc/${r.id}`}
        initialHidden={["phone"]}
        toolbarExtra={
          <ToggleGroup type="single" size="sm" variant="outline" value={f.view} onValueChange={(v) => v && void setF({ view: v as (typeof VIEWS)[number] })}>
            <ToggleGroupItem value="pending" className="px-3">Pending</ToggleGroupItem>
            <ToggleGroupItem value="approved" className="px-3">Approved</ToggleGroupItem>
            <ToggleGroupItem value="rejected" className="px-3">Rejected</ToggleGroupItem>
            <ToggleGroupItem value="all" className="px-3">All</ToggleGroupItem>
          </ToggleGroup>
        }
        empty={{
          icon: IdCard,
          title: f.view === "pending" ? "Nothing to review" : "No submissions here",
          body: "Users submit KYC from the app after signing in, or when they try to deposit or trade.",
        }}
      />
    </>
  );
}

function Tile({ label, value, onClick, active, tone }: { label: string; value: string | undefined; onClick: () => void; active?: boolean; tone?: "danger" }) {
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
      <span className={cn("num text-xl font-semibold", tone === "danger" && "text-destructive")}>{value ?? "…"}</span>
    </button>
  );
}
