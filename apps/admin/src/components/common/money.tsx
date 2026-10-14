"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { inr, usd } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Real money (Pro payments): ₹ in normal ink, Indian grouping. Never added to a USD figure. */
export function Inr({ paise, className, compact }: { paise: number | null | undefined; className?: string; compact?: boolean }) {
  if (paise === null || paise === undefined) return <span className="text-muted-foreground">—</span>;
  return <span className={cn("num", className)}>{inr(paise, { compact })}</span>;
}

/** The small grey tag that marks every virtual amount. */
export function VirtualTag({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("ml-1 inline-flex cursor-help items-center rounded border px-1 align-middle font-sans text-[10px] leading-4 font-medium tracking-wide text-muted-foreground uppercase", className)}>
          virtual
        </span>
      </TooltipTrigger>
      <TooltipContent>Simulated USD. No monetary value; can't be deposited, withdrawn or exchanged.</TooltipContent>
    </Tooltip>
  );
}

/** Virtual USD with its tag; `pnl` colours it mint / coral. */
export function VirtualUsd({
  value,
  pnl,
  sign,
  compact,
  tag = true,
  className,
}: {
  value: string | number | null | undefined;
  pnl?: boolean;
  sign?: boolean;
  compact?: boolean;
  tag?: boolean;
  className?: string;
}) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  const n = Number(value);
  return (
    <span className={cn("num whitespace-nowrap", pnl && n > 0 && "text-profit", pnl && n < 0 && "text-loss", className)}>
      {usd(n, { sign: sign ?? pnl, compact })}
      {tag && <VirtualTag />}
    </span>
  );
}
