"use client";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNow } from "@/hooks/use-now";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

// SLA targets shown in the inbox: first answer within 4 h, nothing waiting on us past 24 h (the
// dashboard alert fires at 24 h too).
export const SLA_WARN_MS = 4 * 3_600_000;
export const SLA_BREACH_MS = 24 * 3_600_000;

export const CATEGORY_LABEL: Record<string, string> = { account: "Account", trading: "Trading", pro: "Pro & payments", bug: "Bug", feedback: "Feedback", other: "Other" };

const STATUS: Record<string, ["warning" | "outline" | "success", string]> = {
  open: ["warning", "Open"],
  pending: ["outline", "Waiting on user"],
  resolved: ["success", "Resolved"],
};
export function TicketStatus({ status }: { status: string }) {
  const [variant, label] = STATUS[status] ?? ["outline", status];
  return <Badge variant={variant}>{label}</Badge>;
}

const PRIORITY: Record<string, ["danger" | "warning" | "muted" | "outline", string]> = {
  urgent: ["danger", "Urgent"],
  high: ["warning", "High"],
  normal: ["outline", "Normal"],
  low: ["muted", "Low"],
};
export function Priority({ priority }: { priority: string }) {
  const [variant, label] = PRIORITY[priority] ?? ["outline", priority];
  return <Badge variant={variant}>{label}</Badge>;
}

export const waitSpan = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
};

/** How long the ticket has been waiting on support, coloured against the SLA. */
export function SlaTimer({ awaitingAdmin, since, status, className }: { awaitingAdmin: boolean; since: number; status: string; className?: string }) {
  const now = useNow(30_000);
  if (status === "resolved" || !awaitingAdmin) return <span className={cn("text-xs text-muted-foreground", className)}>—</span>;
  const waited = now - since;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("num cursor-default text-xs font-medium whitespace-nowrap", waited >= SLA_BREACH_MS ? "text-destructive" : waited >= SLA_WARN_MS ? "text-warning" : "text-muted-foreground", className)}>
          {waitSpan(waited)}
        </span>
      </TooltipTrigger>
      <TooltipContent>Waiting on support since {dateTime(since)}. Target: answer within 4 h, never over 24 h.</TooltipContent>
    </Tooltip>
  );
}
