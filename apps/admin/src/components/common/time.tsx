"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNow } from "@/hooks/use-now";
import { ago, dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/** "2 min ago", with the exact IST time in a tooltip. */
export function RelativeTime({ ms, className, fallback = "never" }: { ms: number | null | undefined; className?: string; fallback?: string }) {
  const now = useNow(15_000);
  if (!ms) return <span className={cn("text-muted-foreground", className)}>{fallback}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={new Date(ms).toISOString()} className={cn("cursor-default whitespace-nowrap", className)}>
          {ago(ms, now)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{dateTime(ms)}</TooltipContent>
    </Tooltip>
  );
}

/** "14 Oct 2026, 17:46 IST" */
export function DateTime({ ms, className }: { ms: number | null | undefined; className?: string }) {
  return <span className={cn("num whitespace-nowrap text-xs", className)}>{dateTime(ms)}</span>;
}
