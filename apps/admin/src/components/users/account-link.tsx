"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { ProBadge, StatusBadge } from "@/components/common/badges";
import { VirtualUsd } from "@/components/common/money";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Id } from "@/lib/convex";
import { ago, date } from "@/lib/format";

/** "#51234567" linking to the user; hover previews the account. */
export function AccountLink({ id, number }: { id: Id<"accounts"> | string; number: string }) {
  const [open, setOpen] = useState(false);
  return (
    <HoverCard openDelay={350} onOpenChange={setOpen}>
      <HoverCardTrigger asChild>
        <Link href={`/users/${id}`} onClick={(e) => e.stopPropagation()} className="num font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">
          #{number}
        </Link>
      </HoverCardTrigger>
      <HoverCardContent className="w-72" align="start">
        {open && <Preview number={number} />}
      </HoverCardContent>
    </HoverCard>
  );
}

function Preview({ number }: { number: string }) {
  const u = useQuery(api.admin.users.byNumber, { number });
  if (u === undefined) return <Skeleton className="h-24" />;
  if (u === null) return <p className="text-sm text-muted-foreground">Account not found.</p>;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between">
        <span className="num font-semibold">#{u.number}</span>
        <StatusBadge status={u.status} />
      </div>
      <div className="num text-muted-foreground">{u.phone}</div>
      <ProBadge state={u.proState} until={u.proUntil} />
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Balance</dt>
        <dd className="text-right">
          <VirtualUsd value={u.balance} />
        </dd>
        <dt className="text-muted-foreground">Trades</dt>
        <dd className="num text-right">{u.tradeCount}</dd>
        <dt className="text-muted-foreground">Signed up</dt>
        <dd className="text-right">{date(u.createdAt)}</dd>
        <dt className="text-muted-foreground">Last active</dt>
        <dd className="text-right">{ago(u.lastSeenAt)}</dd>
      </dl>
    </div>
  );
}
