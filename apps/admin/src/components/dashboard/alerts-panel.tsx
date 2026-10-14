"use client";

import { useQuery } from "convex/react";
import { AlertTriangle, ArrowRight, CheckCircle2, OctagonAlert } from "lucide-react";
import Link from "next/link";
import { RelativeTime } from "@/components/common/time";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";

/** Each alert links to the place where it gets fixed. */
export function AlertsPanel() {
  const alerts = useQuery(api.admin.dashboard.alerts, {});
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row items-center justify-between border-b py-4">
        <CardTitle className="text-sm">Alerts</CardTitle>
        {alerts && <span className="text-xs text-muted-foreground">{alerts.length ? `${alerts.length} open` : "All clear"}</span>}
      </CardHeader>
      <CardContent className="p-0">
        {alerts === undefined ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : alerts.length === 0 ? (
          <div className="flex items-center gap-3 px-4 py-5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-5 shrink-0 text-success" />
            Nothing needs attention. Unactivated payments, bad webhook signatures, feed problems, AllTick quota, old tickets and failed refunds show up here.
          </div>
        ) : (
          <ul className="divide-y">
            {alerts.map((a) => (
              <li key={a.key}>
                <Link href={a.href} className="group flex items-start gap-3 px-4 py-3 hover:bg-accent/60">
                  {a.severity === "critical" ? <OctagonAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      <span className="sr-only">{a.severity}: </span>
                      {a.title}
                    </p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{a.detail}</p>
                    {a.at && <RelativeTime ms={a.at} className="text-[11px] text-muted-foreground" />}
                  </div>
                  <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
