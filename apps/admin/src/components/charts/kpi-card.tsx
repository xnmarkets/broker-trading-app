"use client";

import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFlash } from "@/hooks/use-flash";
import { cn } from "@/lib/utils";
import { Sparkline } from "./charts";

/**
 * A KPI: value, delta against the previous period, sparkline. `good` says which direction is
 * good (stop-outs going up is bad), so the delta is coloured by meaning, not by sign.
 */
export function KpiCard({
  label,
  value,
  raw,
  delta,
  good = "up",
  spark,
  sub,
  icon: Icon,
  href,
  loading,
  info,
}: {
  label: string;
  value: ReactNode;
  /** The raw number, for the change highlight. */
  raw?: number;
  delta?: number | null;
  good?: "up" | "down" | "neutral";
  spark?: number[];
  sub?: ReactNode;
  icon?: LucideIcon;
  href?: string;
  loading?: boolean;
  info?: string;
}) {
  const flash = useFlash(raw);
  const body = (
    <Card className={cn("group relative gap-2 overflow-hidden px-4 py-4 transition-colors", href && "hover:border-primary/40")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
          {Icon && <Icon className="size-3.5 shrink-0" />}
          {info ? (
            <Tooltip>
              <TooltipTrigger className="truncate underline decoration-dotted underline-offset-2">{label}</TooltipTrigger>
              <TooltipContent className="max-w-64">{info}</TooltipContent>
            </Tooltip>
          ) : (
            <span className="truncate">{label}</span>
          )}
        </div>
        {delta !== undefined && !loading && <Delta value={delta} good={good} />}
      </div>
      {loading ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <div className={cn("num -mx-1 rounded px-1 text-2xl font-semibold tracking-tight", flash)}>{value}</div>
      )}
      {sub && <div className="min-h-4 text-xs text-muted-foreground">{sub}</div>}
      {spark && <Sparkline values={spark} className="-mx-1 mt-1" />}
    </Card>
  );
  return href ? (
    <Link href={href} className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}

export function Delta({ value, good = "up" }: { value: number | null; good?: "up" | "down" | "neutral" }) {
  if (value === null) return <span className="text-[11px] text-muted-foreground">new</span>;
  const flat = Math.abs(value) < 0.5;
  const positive = good === "neutral" ? null : (value > 0) === (good === "up");
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium",
        flat || positive === null ? "bg-muted text-muted-foreground" : positive ? "bg-success/12 text-success" : "bg-destructive/12 text-destructive",
      )}
      title="Change against the previous period"
    >
      <Icon className="size-3" />
      {flat ? "0%" : `${Math.abs(value) >= 100 ? Math.round(Math.abs(value)) : Math.abs(value).toFixed(1)}%`}
    </span>
  );
}
