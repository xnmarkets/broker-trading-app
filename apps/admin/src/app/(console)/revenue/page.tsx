"use client";

import { useQuery } from "convex/react";
import { IndianRupee, Receipt, RotateCcw, Wallet } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useMemo, type ReactNode } from "react";
import { ChartCard, ChartSkeleton, NoData } from "@/components/charts/chart-card";
import { DayBars } from "@/components/charts/charts";
import { PageHeader } from "@/components/common/page-header";
import { RangePicker, useRange } from "@/components/dashboard/range-picker";
import { ExportJobs } from "@/components/revenue/export-jobs";
import { useMe } from "@/components/shell/me";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, type FunctionReturnType } from "@/lib/convex";
import { DAY_MS, inr, istDay, methodLabel, num, pct, planLabel } from "@/lib/format";
import { daysIn } from "@/lib/ranges";

type Day = FunctionReturnType<typeof api.admin.dashboard.series>[number];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const rupees = (paise: number) => inr(paise, { compact: true });

interface Totals {
  gross: number;
  refunds: number;
  fees: number;
  tax: number;
  purchases: number;
  renewals: number;
}
const ZERO: Totals = { gross: 0, refunds: 0, fees: 0, tax: 0, purchases: 0, renewals: 0 };
const add = (t: Totals, d: Day): Totals => ({
  gross: t.gross + d.revenue,
  refunds: t.refunds + d.refunds,
  fees: t.fees + d.fees,
  tax: t.tax + d.tax,
  purchases: t.purchases + d.proPurchases,
  renewals: t.renewals + d.renewals,
});

function sumRecord(rows: Day[], pick: (d: Day) => Record<string, number>): Array<[string, number]> {
  const out: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(pick(r))) out[k] = (out[k] ?? 0) + v;
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
}

export default function RevenuePage() {
  const me = useMe();
  const { range } = useRange();
  const [grain, setGrain] = useQueryState("by", parseAsStringLiteral(["day", "month"] as const).withDefault("day"));
  // The trend charts always cover the last 12 months; the totals follow the picked period.
  const yearAgo = range.to - 365 * DAY_MS;
  const from = Math.min(range.from, yearAgo);
  const series = useQuery(api.admin.dashboard.series, { fromDay: istDay(from), toDay: istDay(range.to - 1) });

  const fromDay = istDay(range.from);
  const toDay = istDay(range.to - 1);
  const inPeriod = useMemo(() => (series ?? []).filter((d) => d.day >= fromDay && d.day <= toDay), [series, fromDay, toDay]);
  const totals = useMemo(() => inPeriod.reduce(add, ZERO), [inPeriod]);

  const byMonth = useMemo(() => {
    const m = new Map<string, Totals>();
    for (const d of series ?? []) {
      const key = d.day.slice(0, 7);
      if (d.day < istDay(yearAgo)) continue;
      m.set(key, add(m.get(key) ?? ZERO, d));
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [series, yearAgo]);

  const rows = useMemo(() => {
    if (grain === "month") {
      const m = new Map<string, Totals>();
      for (const d of inPeriod) m.set(d.day.slice(0, 7), add(m.get(d.day.slice(0, 7)) ?? ZERO, d));
      return [...m.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([key, t]) => ({ key, label: monthLabel(key), t }));
    }
    const byDay = new Map(inPeriod.map((d) => [d.day, d]));
    return daysIn(range.from, range.to)
      .reverse()
      .map((day) => ({ key: day, label: day, t: byDay.has(day) ? add(ZERO, byDay.get(day)!) : ZERO }));
  }, [grain, inPeriod, range.from, range.to]);

  if (!me.can("payments.view")) return null;
  const loading = series === undefined;
  const net = totals.gross - totals.refunds;

  return (
    <>
      <PageHeader title="Revenue & reports" description="Real money from XN Markets Pro, in ₹. Refunds are counted on the day they were made." actions={<RangePicker />} />
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Tile icon={IndianRupee} label="Net revenue" loading={loading} value={inr(net)} sub={`${inr(totals.gross)} gross − ${inr(totals.refunds)} refunds`} />
          <Tile icon={Receipt} label="Pro purchases" loading={loading} value={num(totals.purchases)} sub={totals.purchases ? `${inr(Math.round(totals.gross / totals.purchases))} average order` : "No purchases in this period"} />
          <Tile icon={RotateCcw} label="Renewal rate" loading={loading} value={totals.purchases ? pct((totals.renewals / totals.purchases) * 100) : "—"} sub={`${num(totals.renewals)} purchases by returning buyers`} />
          <Tile
            icon={Wallet}
            label="Gateway fees & GST"
            loading={loading}
            value={inr(totals.fees + totals.tax)}
            sub={totals.fees || totals.tax ? `${inr(totals.fees)} fees + ${inr(totals.tax)} GST · settles ${inr(net - totals.fees - totals.tax)}` : "None: direct UPI has no gateway fees (older Razorpay payments only)"}
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Monthly net revenue" description="Gross minus refunds per calendar month (IST), last 12 months, stacked by plan.">
            {loading ? <ChartSkeleton /> : byMonth.length === 0 ? <NoData text="No revenue in the last 12 months yet." /> : <MonthlyByPlan series={series} yearAgo={yearAgo} />}
          </ChartCard>
          <ChartCard title="Pro buyer renewals" description="Share of each month's Pro purchases made by accounts that had paid before.">
            {loading ? (
              <ChartSkeleton />
            ) : byMonth.every(([, t]) => t.purchases === 0) ? (
              <NoData text="Renewals appear once buyers come back for another pass." />
            ) : (
              <DayBars
                data={byMonth.map(([m, t]) => ({ day: m, rate: t.purchases ? Math.round((t.renewals / t.purchases) * 1000) / 10 : 0 }))}
                series={[{ key: "rate", label: "Renewal rate" }]}
                format={(n) => `${n}%`}
                xFormat={monthLabel}
              />
            )}
          </ChartCard>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Breakdown title="By plan" loading={loading} rows={sumRecord(inPeriod, (d) => d.revenueByPlan)} label={planLabel} total={totals.gross} />
          <Breakdown title="By method" loading={loading} rows={sumRecord(inPeriod, (d) => d.revenueByMethod)} label={methodLabel} total={totals.gross} />
          <Breakdown title="By coupon" loading={loading} rows={withNoCoupon(sumRecord(inPeriod, (d) => d.revenueByCoupon), totals.gross)} label={(c) => (c === "none" ? "No coupon" : c)} total={totals.gross} mono />
        </div>

        <ChartCard
          title={grain === "day" ? "Daily revenue" : "Monthly revenue"}
          description={`${range.label}. Fees and GST apply only to older Razorpay payments; direct UPI has none.`}
          action={
            <ToggleGroup type="single" size="sm" variant="outline" value={grain} onValueChange={(v) => v && void setGrain(v as "day" | "month")}>
              <ToggleGroupItem value="day" className="px-3">Daily</ToggleGroupItem>
              <ToggleGroupItem value="month" className="px-3">Monthly</ToggleGroupItem>
            </ToggleGroup>
          }
        >
          {loading ? (
            <Skeleton className="h-64" />
          ) : (
            <div className="max-h-[28rem] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow>
                    <TableHead>{grain === "day" ? "Day" : "Month"}</TableHead>
                    <TableHead className="text-right">Purchases</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Refunds</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right">Fees</TableHead>
                    <TableHead className="text-right">GST</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ key, label, t }) => (
                    <TableRow key={key} className={t.purchases === 0 && t.refunds === 0 ? "text-muted-foreground" : undefined}>
                      <TableCell className="num">{label}</TableCell>
                      <TableCell className="num text-right">{num(t.purchases)}</TableCell>
                      <TableCell className="num text-right">{inr(t.gross)}</TableCell>
                      <TableCell className="num text-right">{t.refunds ? `−${inr(t.refunds)}` : "—"}</TableCell>
                      <TableCell className="num text-right font-medium">{inr(t.gross - t.refunds)}</TableCell>
                      <TableCell className="num text-right">{t.fees ? inr(t.fees) : "—"}</TableCell>
                      <TableCell className="num text-right">{t.tax ? inr(t.tax) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    <TableCell className="num text-right">{num(totals.purchases)}</TableCell>
                    <TableCell className="num text-right">{inr(totals.gross)}</TableCell>
                    <TableCell className="num text-right">−{inr(totals.refunds)}</TableCell>
                    <TableCell className="num text-right">{inr(net)}</TableCell>
                    <TableCell className="num text-right">{inr(totals.fees)}</TableCell>
                    <TableCell className="num text-right">{inr(totals.tax)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </ChartCard>

        {me.can("exports") && <ExportJobs range={range} />}
      </div>
    </>
  );
}

/** The roll-up only records coupon revenue; the rest of gross was paid without one. */
function withNoCoupon(rows: Array<[string, number]>, gross: number): Array<[string, number]> {
  const rest = gross - rows.reduce((s, [, v]) => s + v, 0);
  return rest > 0 ? [...rows, ["none", rest]] : rows;
}

function MonthlyByPlan({ series, yearAgo }: { series: Day[]; yearAgo: number }) {
  const { data, plans } = useMemo(() => {
    const months = new Map<string, Record<string, number>>();
    const planSet = new Set<string>();
    for (const d of series) {
      if (d.day < istDay(yearAgo)) continue;
      const m = d.day.slice(0, 7);
      const row = months.get(m) ?? {};
      for (const [p, v] of Object.entries(d.revenueByPlan)) {
        planSet.add(p);
        row[p] = (row[p] ?? 0) + v / 100;
      }
      // Refunds aren't split by plan in the roll-up: shown as their own (negative) series.
      row.refunds = (row.refunds ?? 0) - d.refunds / 100;
      months.set(m, row);
    }
    const plans = [...planSet].sort();
    return { plans, data: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, r]) => ({ day, ...r })) };
  }, [series, yearAgo]);
  return (
    <DayBars
      data={data}
      stacked
      series={[...plans.map((p) => ({ key: p, label: planLabel(p) })), { key: "refunds", label: "Refunds", color: "var(--chart-5)" }]}
      format={(n) => rupees(n * 100)}
      xFormat={monthLabel}
    />
  );
}

function Tile({ icon: Icon, label, value, sub, loading }: { icon: typeof IndianRupee; label: string; value: string; sub: ReactNode; loading: boolean }) {
  return (
    <Card className="gap-1.5 px-5 py-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </div>
      {loading ? <Skeleton className="h-7 w-32" /> : <div className="num text-2xl font-semibold tracking-tight">{value}</div>}
      <div className="text-xs text-muted-foreground">{loading ? <Skeleton className="h-3 w-40" /> : sub}</div>
    </Card>
  );
}

function Breakdown({ title, rows, label, total, loading, mono }: { title: string; rows: Array<[string, number]>; label: (k: string) => string; total: number; loading: boolean; mono?: boolean }) {
  return (
    <ChartCard title={title} description="Gross revenue in the period.">
      {loading ? (
        <Skeleton className="h-32" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No purchases in this period.</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.slice(0, 8).map(([k, v]) => (
            <li key={k} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={mono && k !== "none" ? "font-mono" : undefined}>{label(k)}</span>
                <span className="num">
                  {inr(v)} <span className="text-xs text-muted-foreground">{total ? pct((v / total) * 100, 0) : ""}</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-chart-1" style={{ width: `${total ? (v / total) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}
