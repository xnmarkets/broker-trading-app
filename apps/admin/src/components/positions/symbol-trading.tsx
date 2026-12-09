"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/convex";

/**
 * Enable / disable new orders per symbol. Closing stays allowed while a symbol is disabled. This sits
 * on top of the global dealing controls (market hours, feed state, Markets & risk settings).
 */
export function SymbolTrading() {
  const me = useMe();
  const symbols = useQuery(api.admin.markets.symbols);
  const set = useMutation(api.admin.positions.setSymbolTrading);
  const [target, setTarget] = useState<{ symbol: string; enable: boolean; open: number } | null>(null);
  const canEdit = me.can("markets.manage");
  if (symbols === undefined) return <Skeleton className="h-64 rounded-lg" />;
  return (
    <>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Symbol</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="text-right">Open positions</TableHead>
              <TableHead>Volume</TableHead>
              <TableHead>Trading hours</TableHead>
              <TableHead className="text-right">New orders</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {symbols.map((s) => (
              <TableRow key={s.symbol}>
                <TableCell className="font-medium">
                  {s.symbol}
                  {!s.covered && (
                    <Badge variant="outline" className="ml-2 text-[10px]">
                      no feed
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{s.name}</TableCell>
                <TableCell className="num text-right">{s.openPositions}</TableCell>
                <TableCell className="num text-xs text-muted-foreground">
                  {s.effective.minLot}–{s.effective.maxLot} · step {s.lotStep}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{s.effective.tradingHours ? `${s.effective.tradingHours.from}–${s.effective.tradingHours.to} UTC` : "Session hours"}</TableCell>
                <TableCell className="text-right">
                  <span className="inline-flex items-center gap-2">
                    <span className={s.tradingPaused ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{s.tradingPaused ? "Disabled" : "Enabled"}</span>
                    <Switch checked={!s.tradingPaused} disabled={!canEdit} onCheckedChange={(on) => setTarget({ symbol: s.symbol, enable: on, open: s.openPositions })} aria-label={`Trading on ${s.symbol}`} />
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`${target.enable ? "Enable" : "Disable"} trading on ${target.symbol}`}
          destructive={!target.enable}
          confirmLabel={target.enable ? "Enable" : "Disable"}
          preview={
            target.enable ? (
              <>Clients can place new {target.symbol} orders again (subject to market hours and the feed).</>
            ) : (
              <>New {target.symbol} orders are refused for every client. The {target.open} open position{target.open === 1 ? "" : "s"} can still be closed and modified.</>
            )
          }
          onConfirm={(reason) => set({ symbol: target.symbol, enabled: target.enable, reason })}
          successMessage={`${target.symbol} ${target.enable ? "enabled" : "disabled"}`}
        />
      )}
    </>
  );
}
