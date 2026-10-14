"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { ShieldAlert } from "lucide-react";
import { useMemo } from "react";
import { ChartCard, ChartSkeleton } from "@/components/charts/chart-card";
import { DayBars } from "@/components/charts/charts";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { DAY_MS, dateTime, istDay } from "@/lib/format";
import { daysIn } from "@/lib/ranges";
import { useNow } from "@/hooks/use-now";

type Row = FunctionReturnType<typeof api.admin.markets.riskEvents>["page"][number];

/** Margin calls and stop-outs: a 30-day trend from the daily roll-up, and every event live. */
export function RiskTab() {
  const to = Math.floor(useNow(60_000) / 3_600_000) * 3_600_000 + 3_600_000;
  const from = to - 30 * DAY_MS;
  const series = useQuery(api.admin.dashboard.series, { fromDay: istDay(from), toDay: istDay(to) });
  const { results, status, loadMore } = usePaginatedQuery(api.admin.markets.riskEvents, {}, { initialNumItems: 50 });
  const chart = useMemo(() => {
    const byDay = new Map((series ?? []).map((d) => [d.day, d]));
    return daysIn(from, to).map((day) => ({ day, marginCalls: byDay.get(day)?.marginCalls ?? 0, stopOuts: byDay.get(day)?.stopOuts ?? 0 }));
  }, [series, from, to]);
  const onExport = useTableExport<Row>("risk_events", ["time", "kind", "margin_level_pct", "account", "phone_masked"], (r) => [dateTime(r.at), r.kind, r.marginLevel, r.accountNumber, r.phone]);
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { id: "at", header: "Time", accessorKey: "at", cell: ({ row }) => <DateTime ms={row.original.at} /> },
      { id: "kind", header: "Event", accessorKey: "kind", cell: ({ row }) => (row.original.kind === "stop_out" ? <Badge variant="danger">Stop-out</Badge> : <Badge variant="warning">Margin call</Badge>) },
      { id: "level", header: "Margin level", accessorFn: (r) => Number(r.marginLevel), meta: { align: "right" }, cell: ({ row }) => <span className="num">{Number(row.original.marginLevel).toFixed(1)}%</span> },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
    ],
    [],
  );
  return (
    <div className="space-y-4">
      <ChartCard title="Margin calls and stop-outs" description="Per IST day, last 30 days, from the daily roll-up.">
        {series === undefined ? (
          <ChartSkeleton />
        ) : (
          <DayBars data={chart} stacked series={[{ key: "marginCalls", label: "Margin calls", color: "var(--chart-4)" }, { key: "stopOuts", label: "Stop-outs", color: "var(--chart-5)" }]} />
        )}
      </ChartCard>
      <DataTable<Row>
        id="risk-events"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/users/${r.accountId}`}
        onExport={onExport}
        savedViews={false}
        empty={{ icon: ShieldAlert, title: "No risk events", body: "When a user's margin level drops below the margin-call or stop-out line, the event is recorded here." }}
      />
    </div>
  );
}
