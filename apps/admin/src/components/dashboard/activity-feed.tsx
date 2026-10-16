"use client";

import { useQuery } from "convex/react";
import { Ban, Crown, Gift, LifeBuoy, RotateCcw, Undo2, UserPlus, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { LiveDot, EmptyState } from "@/components/common/states";
import { RelativeTime } from "@/components/common/time";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";
import { cn } from "@/lib/utils";

const ICON: Record<string, [LucideIcon, string]> = {
  signup: [UserPlus, "text-chart-3"],
  pro_purchase: [Crown, "text-primary"],
  deposit: [Wallet, "text-success"],
  refund: [Undo2, "text-warning"],
  block: [Ban, "text-destructive"],
  unblock: [RotateCcw, "text-success"],
  ticket: [LifeBuoy, "text-chart-3"],
  pro_grant: [Gift, "text-primary"],
};

/** Sign-ups, purchases, refunds, blocks and tickets as they happen. Phones are masked. */
export function ActivityFeed() {
  const rows = useQuery(api.admin.dashboard.activity, {});
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row items-center justify-between border-b py-4">
        <CardTitle className="text-sm">Live activity</CardTitle>
        <LiveDot label="live" />
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[420px]">
          {rows === undefined ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState title="No activity yet" body="Sign-ups, Pro purchases, refunds, blocks and new tickets appear here the moment they happen." />
          ) : (
            <ul className="divide-y">
              {rows.map((a) => {
                const [Icon, tone] = ICON[a.kind] ?? [UserPlus, "text-muted-foreground"];
                const href = a.kind === "pro_purchase" || a.kind === "deposit" || a.kind === "refund" ? (a.refId ? `/payments/${a.refId}` : null) : a.kind === "ticket" && a.refId ? `/support/${a.refId}` : a.accountId ? `/users/${a.accountId}` : null;
                const body = (
                  <div className="flex items-start gap-3 px-4 py-2.5">
                    <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted", tone)}>
                      <Icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-snug">{a.text}</p>
                      <RelativeTime ms={a.at} className="text-xs text-muted-foreground" />
                    </div>
                  </div>
                );
                return <li key={a.id}>{href ? <Link href={href} className="block hover:bg-accent/60">{body}</Link> : body}</li>;
              })}
            </ul>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
