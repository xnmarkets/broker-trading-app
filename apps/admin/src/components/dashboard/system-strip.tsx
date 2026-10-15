"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Cloud, CreditCard, Radio, Smartphone, Wifi } from "lucide-react";
import type { ReactNode } from "react";
import { LiveDot } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/hooks/use-now";
import { api } from "@/lib/convex";
import { cn } from "@/lib/utils";

/** Feed, AllTick usage, Razorpay mode and the deployment, at a glance. */
export function SystemStrip() {
  const s = useQuery(api.admin.dashboard.system, {});
  const now = useNow(1000);
  if (!s) return <Skeleton className="h-16 rounded-xl" />;
  const tickAge = s.lastTickAt ? Math.max(0, Math.round((now - s.lastTickAt) / 1000)) : null;
  const usage = s.restCallsToday !== null && s.restDailyLimit ? s.restCallsToday / s.restDailyLimit : null;
  return (
    <Card className="grid grid-cols-2 gap-0 divide-border py-0 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x [&>*]:px-4 [&>*]:py-3">
      <Cell icon={Radio} label="Feed">
        <LiveDot live={s.running && s.connected} />
        <span className="capitalize">{s.provider === "mock" ? "Simulated" : `AllTick ${s.plan}`}</span>
        <span className="text-muted-foreground">{s.running ? (s.connected ? "connected" : "connecting") : s.clientsOnline ? "down" : "idle"}</span>
      </Cell>
      <Cell icon={Wifi} label="Live symbols / last tick">
        <span className="num">
          {s.liveSymbols}
          {s.maxLive !== null && ` of ${s.maxLive}`}
        </span>
        <span className={cn("num", tickAge !== null && tickAge > 30 && s.running ? "text-warning" : "text-muted-foreground")}>{tickAge === null ? "no ticks" : `${tickAge}s ago`}</span>
      </Cell>
      <Cell icon={Cloud} label="AllTick REST today">
        {usage === null ? (
          <span className="text-muted-foreground">n/a (simulated)</span>
        ) : (
          <span className={cn("num", usage > 0.8 && "text-warning")}>
            {s.restCallsToday} / {s.restDailyLimit}
          </span>
        )}
      </Cell>
      <Cell icon={CreditCard} label="Razorpay">
        <Badge variant={s.razorpayMode === "live" ? "success" : s.razorpayMode === "test" ? "warning" : "muted"}>{s.razorpayMode.toUpperCase()}</Badge>
      </Cell>
      <Cell icon={Smartphone} label="Apps open / min version">
        <Link href="/live" className="num underline-offset-4 hover:text-primary hover:underline" title="See who's online">
          {s.clientsOnline}
        </Link>
        <span className="num text-muted-foreground">≥ {s.minAppVersion}</span>
        {s.maintenance && <Badge variant="warning">maintenance</Badge>}
      </Cell>
      <Cell icon={Cloud} label="Convex deployment">
        <span className="num truncate text-xs">{s.deployment}</span>
      </Cell>
    </Card>
  );
}

function Cell({ icon: Icon, label, children }: { icon: typeof Radio; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3" />
        {label}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">{children}</div>
    </div>
  );
}
