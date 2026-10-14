"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

// Chart building blocks on shadcn's Chart (Recharts). Categorical colours come from the theme's
// --chart-1..5 in a fixed order; the status colours are never used as series. Every chart has a
// tooltip; 2+ series get a legend.

export type Series = { key: string; label: string; color?: string };
const SLOT = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export const configFor = (series: Series[]): ChartConfig =>
  Object.fromEntries(series.map((s, i) => [s.key, { label: s.label, color: s.color ?? SLOT[i % SLOT.length] }]));

const shortDay = (d: string) => {
  const [, m, day] = d.split("-");
  return `${Number(day)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}`;
};

/** Bars per IST day; `stacked` stacks the series with a 2px surface gap. */
export function DayBars({
  data,
  series,
  stacked,
  format = (n: number) => n.toLocaleString("en-IN"),
  xFormat = shortDay,
  className,
}: {
  data: Array<Record<string, number | string>>;
  series: Series[];
  stacked?: boolean;
  format?: (n: number) => string;
  /** Label for the `day` key (defaults to "14 Oct"). */
  xFormat?: (d: string) => string;
  className?: string;
}) {
  const config = configFor(series);
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-56 w-full", className)}>
      <BarChart data={data} margin={{ left: 4, right: 4, top: 8 }} barCategoryGap="18%">
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={xFormat} />
        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => format(v)} />
        <ChartTooltip cursor={{ fillOpacity: 0.06 }} content={<ChartTooltipContent labelFormatter={(d) => xFormat(String(d))} formatter={(v, name) => <TooltipRow label={String(config[name as string]?.label ?? name)} value={format(Number(v))} color={`var(--color-${String(name)})`} />} />} />
        {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            stackId={stacked ? "a" : undefined}
            fill={`var(--color-${s.key})`}
            stroke="var(--card)"
            strokeWidth={stacked ? 1 : 0}
            radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]}
            maxBarSize={28}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

/** A line with a soft area per IST day (one series). */
export function DayArea({ data, series, format = (n: number) => n.toLocaleString("en-IN"), className }: { data: Array<Record<string, number | string>>; series: Series; format?: (n: number) => string; className?: string }) {
  const config = configFor([series]);
  const id = `fill-${series.key}`;
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-56 w-full", className)}>
      <AreaChart data={data} margin={{ left: 4, right: 4, top: 8 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={`var(--color-${series.key})`} stopOpacity={0.35} />
            <stop offset="100%" stopColor={`var(--color-${series.key})`} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDay} />
        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => format(v)} />
        <ChartTooltip cursor={{ strokeOpacity: 0.4 }} content={<ChartTooltipContent indicator="line" labelFormatter={(d) => shortDay(String(d))} formatter={(v) => <TooltipRow label={series.label} value={format(Number(v))} color={`var(--color-${series.key})`} />} />} />
        <Area dataKey={series.key} type="monotone" stroke={`var(--color-${series.key})`} strokeWidth={2} fill={`url(#${id})`} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
      </AreaChart>
    </ChartContainer>
  );
}

/** Ranked horizontal bars (e.g. most-traded symbols). One hue: magnitude, not identity. */
export function RankBars({ data, label, format = (n: number) => n.toLocaleString("en-IN"), className }: { data: Array<{ name: string; value: number }>; label: string; format?: (n: number) => string; className?: string }) {
  const config: ChartConfig = { value: { label, color: "var(--chart-1)" } };
  return (
    <ChartContainer config={config} className={cn("aspect-auto w-full", className)} style={{ height: Math.max(120, data.length * 34 + 16) }}>
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 48 }} barCategoryGap="22%">
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={72} />
        <ChartTooltip cursor={{ fillOpacity: 0.06 }} content={<ChartTooltipContent hideIndicator formatter={(v) => <TooltipRow label={label} value={format(Number(v))} color="var(--color-value)" />} />} />
        <Bar dataKey="value" fill="var(--color-value)" radius={[0, 4, 4, 0]} maxBarSize={20} label={{ position: "right", fill: "var(--muted-foreground)", fontSize: 11, formatter: (v: unknown) => format(Number(v)) }} />
      </BarChart>
    </ChartContainer>
  );
}

/** Share of a whole (≤ 5 slices; the rest fold into "Other"), with a legend. */
export function Donut({ data, format = (n: number) => n.toLocaleString("en-IN"), className, center }: { data: Array<{ key: string; label: string; value: number }>; format?: (n: number) => string; className?: string; center?: string }) {
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, 4);
  const rest = sorted.slice(4).reduce((s, x) => s + x.value, 0);
  const slices = rest > 0 ? [...top, { key: "other", label: "Other", value: rest }] : top;
  const config = configFor(slices.map((s) => ({ key: s.key, label: s.label })));
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <ChartContainer config={config} className={cn("mx-auto aspect-square h-56", className)}>
      <PieChart>
        <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="key" formatter={(v, _n, item) => <TooltipRow label={String(config[(item.payload as { key: string }).key]?.label)} value={`${format(Number(v))} · ${total ? Math.round((Number(v) / total) * 100) : 0}%`} color={`var(--color-${(item.payload as { key: string }).key})`} />} />} />
        <Pie data={slices} dataKey="value" nameKey="key" innerRadius="58%" outerRadius="88%" paddingAngle={2} stroke="var(--card)" strokeWidth={2}>
          {slices.map((s) => (
            <Cell key={s.key} fill={`var(--color-${s.key})`} />
          ))}
        </Pie>
        {center && (
          <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle" className="fill-foreground font-mono text-sm font-semibold">
            {center}
          </text>
        )}
        <ChartLegend content={<ChartLegendContent nameKey="key" />} className="flex-wrap" />
      </PieChart>
    </ChartContainer>
  );
}

/** A tiny trend line for KPI cards. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const data = values.map((v, i) => ({ i, v }));
  const config: ChartConfig = { v: { label: "Value", color: "var(--chart-1)" } };
  if (values.length < 2) return <div className={cn("h-10", className)} />;
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-10 w-full", className)}>
      <AreaChart data={data} margin={{ top: 2, bottom: 2, left: 0, right: 0 }}>
        <defs>
          <linearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-v)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--color-v)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area dataKey="v" type="monotone" stroke="var(--color-v)" strokeWidth={1.5} fill="url(#spark)" isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
  );
}

function TooltipRow({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="flex w-full items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: color }} />
      <span className="text-muted-foreground">{label}</span>
      <span className="num ml-auto pl-3 font-medium text-foreground">{value}</span>
    </div>
  );
}
