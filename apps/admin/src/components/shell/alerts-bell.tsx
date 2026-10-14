"use client";

import { useQuery } from "convex/react";
import { AlertTriangle, Bell, CheckCircle2, LifeBuoy, OctagonAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api } from "@/lib/convex";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useMe } from "./me";

/** Alerts from the dashboard plus tickets assigned to me. */
export function AlertsBell() {
  const me = useMe();
  const alerts = useQuery(api.admin.dashboard.alerts, {});
  const counts = useQuery(api.admin.support.counts, me.can("support.inbox") ? {} : "skip");
  const mine = counts?.mine ?? 0;
  const total = (alerts?.length ?? 0) + (mine > 0 ? 1 : 0);
  const critical = alerts?.some((a) => a.severity === "critical");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Alerts${total ? `: ${total}` : ""}`}>
          <Bell />
          {total > 0 && (
            <span
              className={cn(
                "absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] leading-4 font-semibold",
                critical ? "bg-destructive text-white" : "bg-warning text-warning-foreground",
              )}
            >
              {total}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Alerts</span>
          <span className="text-xs text-muted-foreground">{total ? `${total} need attention` : "All clear"}</span>
        </div>
        <ScrollArea className="max-h-96">
          {total === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="size-6 text-success" />
              Nothing needs you right now. Payment, webhook, feed and ticket problems show up here.
            </div>
          ) : (
            <ul className="divide-y">
              {mine > 0 && (
                <li>
                  <Link href="/support?mine=1" className="flex gap-3 px-4 py-3 hover:bg-accent">
                    <LifeBuoy className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="text-sm">
                      <div className="font-medium">{mine} open ticket{mine === 1 ? "" : "s"} assigned to you</div>
                      <div className="text-xs text-muted-foreground">Open the inbox filtered to your tickets.</div>
                    </div>
                  </Link>
                </li>
              )}
              {alerts?.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex gap-3 px-4 py-3 hover:bg-accent">
                    {a.severity === "critical" ? (
                      <OctagonAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                    ) : (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                    )}
                    <div className="min-w-0 text-sm">
                      <div className="font-medium">{a.title}</div>
                      <div className="line-clamp-2 text-xs text-muted-foreground">{a.detail}</div>
                      {a.at && <div className="mt-1 text-[11px] text-muted-foreground">{ago(a.at)}</div>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
