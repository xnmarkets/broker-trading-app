"use client";

import { describeRule, getSpec } from "@protrade/shared";
import { useQuery } from "convex/react";
import { FeedBadge } from "@/components/markets/feed-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Id } from "@/lib/convex";
import { inUnit, signed, type View } from "./lib";
import { Held, SourceBadge } from "./spread-table";

/** The spread the pricing engine gives right now, read back from the server: the check after a change. */
export function EffectiveTable({ accountId, view }: { accountId?: Id<"accounts">; view: View }) {
  const rows = useQuery(api.admin.spreads.effective, { accountType: view.type, ...(accountId ? { accountId } : {}) });
  if (rows === undefined) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="overflow-x-auto" data-testid="effective-table">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Symbol</TableHead>
            <TableHead>Feed</TableHead>
            <TableHead className="text-right">Market spread</TableHead>
            <TableHead className="text-right">Base spread</TableHead>
            <TableHead className="text-right">Additional</TableHead>
            <TableHead className="text-right">Final client spread</TableHead>
            <TableHead className="text-right">Client bid / ask</TableHead>
            <TableHead>Applied source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const spec = getSpec(r.symbol)!;
            return (
              <TableRow key={r.symbol} data-symbol={r.symbol}>
                <TableCell className="font-medium">{r.symbol}</TableCell>
                <TableCell>
                  <FeedBadge state={r.state as Parameters<typeof FeedBadge>[0]["state"]} />
                </TableCell>
                {r.live ? (
                  <>
                    <TableCell className="num text-right text-muted-foreground">{inUnit(r.live.marketPoints, spec, view.unit)}</TableCell>
                    <TableCell className="num text-right">{inUnit(r.live.basePoints, spec, view.unit)}</TableCell>
                    <TableCell className="num text-right">{signed(r.live.adjustPoints, spec, view.unit)}</TableCell>
                    <TableCell className="num text-right font-semibold">
                      {inUnit(r.live.finalPoints, spec, view.unit)}
                      <Held held={r.live.held} points={r.live} />
                    </TableCell>
                    <TableCell className="num text-right whitespace-nowrap">
                      {r.live.bid} / {r.live.ask}
                    </TableCell>
                  </>
                ) : (
                  <TableCell colSpan={5} className="text-right text-xs text-muted-foreground">
                    No market quote yet
                  </TableCell>
                )}
                <TableCell>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <SourceBadge source={r.source} />
                    {r.rule && <span className="text-xs text-muted-foreground">{describeRule(r.rule)}</span>}
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
