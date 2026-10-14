"use client";

import { useQuery } from "convex/react";
import { Layers } from "lucide-react";
import Link from "next/link";
import { VirtualTag, VirtualUsd } from "@/components/common/money";
import { EmptyState } from "@/components/common/states";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/convex";
import { num } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Open positions grouped by symbol: who's long, who's short, and how big. */
export function ExposureTab() {
  const rows = useQuery(api.admin.markets.exposure);
  if (rows === undefined) return <Skeleton className="h-64" />;
  if (rows.length === 0) return <Card><EmptyState icon={Layers} title="No open positions" body="Exposure shows here as soon as any user opens a position." /></Card>;
  const total = rows.reduce(
    (t, r) => ({ positions: t.positions + r.positions, users: t.users + r.users, notional: t.notional + Number(r.notionalUsd), pnl: t.pnl + Number(r.floatingPnl) }),
    { positions: 0, users: 0, notional: 0, pnl: 0 },
  );
  const maxNotional = Math.max(...rows.map((r) => Number(r.notionalUsd)), 1);
  return (
    <Card className="overflow-x-auto py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Symbol</TableHead>
            <TableHead className="text-right">Positions</TableHead>
            <TableHead className="text-right">Users</TableHead>
            <TableHead className="text-right">Long lots</TableHead>
            <TableHead className="text-right">Short lots</TableHead>
            <TableHead className="text-right">Net lots</TableHead>
            <TableHead className="min-w-48">
              Notional <VirtualTag />
            </TableHead>
            <TableHead className="text-right">Floating P/L</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const net = Number(r.netLots);
            return (
              <TableRow key={r.symbol}>
                <TableCell className="font-medium">
                  <Link href={`/markets/positions?symbol=${r.symbol}`} className="underline-offset-4 hover:text-primary hover:underline">
                    {r.symbol}
                  </Link>
                </TableCell>
                <TableCell className="num text-right">{num(r.positions)}</TableCell>
                <TableCell className="num text-right">{num(r.users)}</TableCell>
                <TableCell className="num text-right text-profit">{r.longLots}</TableCell>
                <TableCell className="num text-right text-loss">{r.shortLots}</TableCell>
                <TableCell className={cn("num text-right font-medium", net > 0 && "text-profit", net < 0 && "text-loss")}>
                  {net > 0 ? "+" : ""}
                  {r.netLots}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-chart-1" style={{ width: `${(Number(r.notionalUsd) / maxNotional) * 100}%` }} />
                    </div>
                    <VirtualUsd value={r.notionalUsd} compact tag={false} className="w-20 text-right" />
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <VirtualUsd value={r.floatingPnl} pnl tag={false} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>All symbols</TableCell>
            <TableCell className="num text-right">{num(total.positions)}</TableCell>
            <TableCell className="text-right text-xs text-muted-foreground">per symbol</TableCell>
            <TableCell colSpan={3} />
            <TableCell>
              <VirtualUsd value={total.notional} compact className="float-right" />
            </TableCell>
            <TableCell className="text-right">
              <VirtualUsd value={total.pnl} pnl />
            </TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </Card>
  );
}
