"use client";

import { useQuery } from "convex/react";
import { Activity, AlertTriangle, BarChart3, Crown, IndianRupee, Percent, ShieldAlert, ShoppingCart, TrendingUp, UserPlus, Users, UsersRound, Wallet } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { DayArea, DayBars, Donut, RankBars } from "@/components/charts/charts";
import { KpiCard } from "@/components/charts/kpi-card";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { VirtualTag } from "@/components/common/money";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { AlertsPanel } from "@/components/dashboard/alerts-panel";
import { RangePicker, useRange } from "@/components/dashboard/range-picker";
import { SystemStrip } from "@/components/dashboard/system-strip";
import { useMe } from "@/components/shell/me";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";
import { delta, inr, istDay, methodLabel, num, pct, planLabel, usd } from "@/lib/format";
import { daysIn } from "@/lib/ranges";

type Day = NonNullable<ReturnType<typeof useQuery<typeof api.admin.dashboard.series>>>[number];

export default function OverviewPage() {
  const me = useMe();
  const { range } = useRange();
  const money = me.can("payments.view");
  const k = useQuery(api.admin.dashboard.kpis, { from: range.from, to: range.to, prevFrom: range.prevFrom, prevTo: range.prevTo });
  // Charts show at least 14 days so short periods still have a shape.
  const chartFrom = Math.min(range.from, range.to - 14 * 86_400_000);
  const series = useQuery(api.admin.dashboard.series, { fromDay: istDay(chartFrom), toDay: istDay(range.to - 1) });

  const days = useMemo(() => daysIn(chartFrom, range.to), [chartFrom, range.to]);
  const byDay = useMemo(() => new Map((series ?? []).map((d) => [d.day, d])), [series]);
  const filled = (f: (d: Day) => number) => days.map((day) => (byDay.get(day) ? f(byDay.get(day)!) : 0));
  const inPeriod = useMemo(() => (series ?? []).filter((d) => d.day >= istDay(range.from) && d.day <= istDay(range.to - 1)), [series, range]);

  const sumRec = (rows: Day[], pick: (d: Day) => Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const r of rows) for (const [key, val] of Object.entries(pick(r))) out[key] = (out[key] ?? 0) + val;
    return out;
  };
  const plans = useMemo(() => Object.keys(sumRec(series ?? [], (d) => d.revenueByPlan)).sort(), [series]);
  const loading = k === undefined;

  return (
    <>
      <PageHeader
        title="Overview"
        description={
          <>
            Live totals and daily trends. Per-day figures refresh every 15 minutes
            {k?.statsUpdatedAt ? (
              <>
                {" "}(last <RelativeTime ms={k.statsUpdatedAt} />)
              </>
            ) : null}
            .
          </>
        }
        actions={<RangePicker />}
      />

      <div className="space-y-6">
        <SystemStrip />

        <Section title="Users">
          <KpiCard icon={Users} label="Total users" loading={loading} raw={k?.users.total} value={num(k?.users.total ?? 0)} sub={k && `${num(k.users.blocked)} blocked`} spark={series && cumulative(filled((d) => d.signups))} href="/users" />
          <KpiCard icon={UserPlus} label="New sign-ups" loading={loading} raw={k?.users.signups} value={num(k?.users.signups ?? 0)} delta={k && delta(k.users.signups, k.users.prevSignups)} sub={range.label} spark={series && filled((d) => d.signups)} />
          <KpiCard icon={Activity} label="Daily active users" info="Accounts that opened the app on the latest day of the period (IST)." loading={loading} raw={k?.users.dau} value={num(k?.users.dau ?? 0)} delta={k && delta(k.users.dau, k.users.prevDau)} spark={series && filled((d) => d.dau)} />
          <KpiCard icon={UsersRound} label="Monthly active users" info="Distinct accounts active in the 30 days up to the latest day." loading={loading} raw={k?.users.mau} value={num(k?.users.mau ?? 0)} delta={k && delta(k.users.mau, k.users.prevMau)} spark={series && filled((d) => d.mau)} />
        </Section>

        <Section title="Pro and revenue" hint={money ? "Real money: ProTrade Pro only, in ₹." : undefined}>
          <KpiCard icon={Crown} label="Pro subscribers active" loading={loading} raw={k?.pro.active} value={num(k?.pro.active ?? 0)} delta={k && k.pro.prevActive !== null ? delta(k.pro.active, k.pro.prevActive) : undefined} spark={series && filled((d) => d.proActive)} href="/users?pro=active" />
          <KpiCard icon={Percent} label="Conversion to Pro" info="Users who have ever paid for Pro, out of all users." loading={loading} value={pct(k?.pro.conversionPct ?? 0)} sub={k && `${num(k.pro.payingUsers)} paying users`} />
          {money && k?.revenue !== null && (
            <>
              <KpiCard
                icon={IndianRupee}
                label={`Net revenue · ${range.label.toLowerCase()}`}
                loading={loading}
                raw={k?.revenue?.period.gross}
                value={k?.revenue ? inr(k.revenue.period.gross - k.revenue.period.refunds) : "—"}
                delta={k?.revenue ? delta(k.revenue.period.gross - k.revenue.period.refunds, k.revenue.prevPeriod.gross - k.revenue.prevPeriod.refunds) : undefined}
                sub={k?.revenue && `${inr(k.revenue.period.gross)} gross · ${inr(k.revenue.period.refunds)} refunds · ${k.revenue.period.purchases} purchases`}
                spark={series && filled((d) => d.revenue - d.refunds)}
                href="/revenue"
              />
              <KpiCard icon={Wallet} label="Avg revenue per paying user" info="All-time net revenue ÷ users who ever paid." loading={loading} value={k?.revenue ? inr(k.revenue.arppu) : "—"} sub="all time, net" />
            </>
          )}
        </Section>

        {money && k?.revenue && (
          <div className="grid gap-4 md:grid-cols-3">
            <RevenueTile label="Today" r={k.revenue.today} />
            <RevenueTile label="Month to date" r={k.revenue.mtd} />
            <RevenueTile label="All time" r={k.revenue.allTime} />
          </div>
        )}

        <Section title="Trading" hint={<>Virtual USD <VirtualTag /></>}>
          <KpiCard icon={ShoppingCart} label="Orders placed" loading={loading} raw={k?.trading.ordersPlaced} value={num(k?.trading.ordersPlaced ?? 0)} delta={k && delta(k.trading.ordersPlaced, k.trading.prevOrdersPlaced)} spark={series && filled((d) => d.ordersPlaced)} />
          <KpiCard icon={TrendingUp} label="Trades closed" loading={loading} raw={k?.trading.tradesClosed} value={num(k?.trading.tradesClosed ?? 0)} delta={k && delta(k.trading.tradesClosed, k.trading.prevTradesClosed)} sub={k && `${num(k.trading.openPositions)} positions open now`} spark={series && filled((d) => d.tradesClosed)} href="/markets/positions" />
          <KpiCard icon={BarChart3} label="Volume" loading={loading} raw={k?.trading.volumeLots} value={`${num(k?.trading.volumeLots ?? 0, 2)} lots`} delta={k && delta(k.trading.volumeLots, k.trading.prevVolumeLots)} sub={k && <>≈ {usd(k.trading.notionalUsd, { compact: true })} notional <VirtualTag /></>} spark={series && filled((d) => d.volumeLots)} />
          <KpiCard icon={ShieldAlert} label="Margin calls · stop-outs" good="down" loading={loading} raw={(k?.risk.marginCalls ?? 0) + (k?.risk.stopOuts ?? 0)} value={`${num(k?.risk.marginCalls ?? 0)} · ${num(k?.risk.stopOuts ?? 0)}`} delta={k && delta(k.risk.marginCalls + k.risk.stopOuts, k.risk.prevMarginCalls + k.risk.prevStopOuts)} spark={series && filled((d) => d.marginCalls + d.stopOuts)} href="/markets?tab=risk" />
        </Section>

        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Sign-ups per day" description="New accounts, by IST day.">
              {series ? <DayBars data={days.map((day) => ({ day, signups: byDay.get(day)?.signups ?? 0 }))} series={[{ key: "signups", label: "Sign-ups" }]} /> : <ChartSkeleton />}
            </ChartCard>
            <ChartCard title="Daily active users" description="Accounts that opened the app each day.">
              {series ? <DayArea data={days.map((day) => ({ day, dau: byDay.get(day)?.dau ?? 0 }))} series={{ key: "dau", label: "DAU", color: "var(--chart-3)" }} /> : <ChartSkeleton />}
            </ChartCard>
            {money && (
              <ChartCard title="Revenue per day" description="Gross ₹ by plan.">
                {series ? (
                  plans.length ? (
                    <DayBars
                      stacked
                      data={days.map((day) => ({ day, ...Object.fromEntries(plans.map((p) => [p, (byDay.get(day)?.revenueByPlan[p] ?? 0) / 100])) }))}
                      series={plans.map((p) => ({ key: p, label: planLabel(p) }))}
                      format={(n) => `₹${n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : n.toFixed(0)}`}
                    />
                  ) : (
                    <NoData text="No Pro purchases in this period yet." />
                  )
                ) : (
                  <ChartSkeleton />
                )}
              </ChartCard>
            )}
            <ChartCard title="Orders per day" description="Positions opened and pending orders placed.">
              {series ? <DayBars data={days.map((day) => ({ day, orders: byDay.get(day)?.ordersPlaced ?? 0 }))} series={[{ key: "orders", label: "Orders", color: "var(--chart-2)" }]} /> : <ChartSkeleton />}
            </ChartCard>
            <ChartCard title="Most-traded symbols" description={`Lots closed · ${range.label.toLowerCase()}`}>
              {series ? (
                <RankBars
                  label="Lots"
                  format={(n) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  data={Object.entries(sumRec(inPeriod, (d) => d.lotsBySymbol))
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 8)
                    .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))}
                />
              ) : (
                <ChartSkeleton />
              )}
            </ChartCard>
            {money && (
              <ChartCard title="Pro purchases" description={`By plan and by payment method · ${range.label.toLowerCase()}`}>
                {series ? (
                  inPeriod.some((d) => d.proPurchases > 0) ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Donut center="Plans" data={Object.entries(sumRec(inPeriod, (d) => d.purchasesByPlan)).map(([key, value]) => ({ key, label: planLabel(key), value }))} />
                      <Donut
                        center="Methods"
                        format={(n) => inr(n)}
                        data={Object.entries(sumRec(inPeriod, (d) => d.revenueByMethod)).map(([key, value]) => ({ key, label: methodLabel(key), value }))}
                      />
                    </div>
                  ) : (
                    <NoData text="No Pro purchases in this period yet." />
                  )
                ) : (
                  <ChartSkeleton />
                )}
              </ChartCard>
            )}
          </div>
          <div className="space-y-4">
            <AlertsPanel />
            <ActivityFeed />
          </div>
        </div>
      </div>
    </>
  );
}

const cumulative = (xs: number[]) => xs.reduce<number[]>((acc, x) => [...acc, (acc.at(-1) ?? 0) + x], []);

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
    </section>
  );
}

function RevenueTile({ label, r }: { label: string; r: { gross: number; refunds: number } }) {
  return (
    <Card className="gap-1 px-4 py-4">
      <div className="text-xs font-medium text-muted-foreground">Revenue · {label}</div>
      <div className="num text-xl font-semibold">{inr(r.gross - r.refunds)}</div>
      <div className="num text-xs text-muted-foreground">
        {inr(r.gross)} gross − {inr(r.refunds)} refunds
      </div>
    </Card>
  );
}

function ChartCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm">{title}</CardTitle>
        {description && <CardDescription className="text-xs">{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const ChartSkeleton = () => <Skeleton className="h-56 w-full" />;

function NoData({ text }: { text: string }) {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
      <AlertTriangle className="size-4" />
      {text}
    </div>
  );
}
