"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { rulesText } from "@/components/spreads/lib";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, type Id } from "@/lib/convex";

/** Which spread this client is on, on their user page. Edited in Spread control. */
export function SpreadCard({ accountId }: { accountId: Id<"accounts"> }) {
  const c = useQuery(api.admin.spreads.client, { accountId });
  if (!c) return null;
  return (
    <Card className="mt-6 flex-row flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div>
        <div className="flex items-center gap-2 text-sm font-medium">
          Spread
          {c.rules.length > 0 ? <Badge variant="success">Own</Badge> : c.groupName ? <Badge variant="warning">Group</Badge> : <Badge variant="muted">Global</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          {c.rules.length > 0 && <>{rulesText(c.rules)}. </>}
          {c.groupName ? <>Group: {c.groupName}.</> : c.rules.length === 0 && <>This client gets the global spread.</>}
        </p>
      </div>
      <Button variant="outline" size="sm" asChild>
        <Link href={`/spreads?tab=clients&client=${c.accountId}`}>Open in Spread control</Link>
      </Button>
    </Card>
  );
}
