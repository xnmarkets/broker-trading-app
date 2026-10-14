"use client";

import { useMutation, useQuery } from "convex/react";
import { Eraser, PlugZap, Power, Radio, Server, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { LiveDot } from "@/components/common/states";
import { RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";
import { num, pct } from "@/lib/format";
import type { SymbolRow } from "./symbols-tab";

const ALL = "__all";

export function FeedTab() {
  const me = useMe();
  const f = useQuery(api.admin.markets.feedStatus);
  const symbols = useQuery(api.admin.markets.symbols);
  const canManage = me.can("markets.manage");
  if (f === undefined) return <Skeleton className="h-64" />;
  const usedPct = f.restCallsToday !== null && f.restDailyLimit ? (f.restCallsToday / f.restDailyLimit) * 100 : null;
  return (
    <div className="space-y-4">
      {f.outage && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm">
          <span className="font-medium text-destructive">Feed outage flagged.</span> Users can’t open new positions on stale prices. Use “Close all at last valid price” below if the outage will last.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Server} label="Runner">
          <div className="flex items-center gap-2">
            <LiveDot live={f.runnerActive} />
            <span className="font-semibold">{f.runnerActive ? "Running" : "Stopped"}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Heartbeat <RelativeTime ms={f.heartbeatAt} fallback="never" />
          </p>
        </Stat>
        <Stat icon={PlugZap} label="Provider">
          <div className="flex items-center gap-2">
            <span className="font-semibold capitalize">{f.provider === "alltick" ? "AllTick" : "Mock feed"}</span>
            <Badge variant="outline">{f.plan}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {f.connected ? "Connected" : "Not connected"} · token {f.tokenSet ? "set" : <span className="text-destructive">missing</span>}
          </p>
        </Stat>
        <Stat icon={Radio} label="Live slots">
          <div className="num text-xl font-semibold">
            {f.liveSymbols.length}
            {f.maxLive !== null && <span className="text-muted-foreground"> of {f.maxLive}</span>}
          </div>
          <p className="truncate text-xs text-muted-foreground">{f.liveSymbols.length ? f.liveSymbols.join(", ") : "No symbols streaming (nobody watching)"}</p>
        </Stat>
        <Stat icon={Users} label="Clients online">
          <div className="num text-xl font-semibold">{num(f.clientsOnline)}</div>
          <p className="text-xs text-muted-foreground">Apps open right now</p>
        </Stat>
      </div>

      {f.restCallsToday !== null && f.restDailyLimit !== null && (
        <Card className="gap-2 px-5 py-4">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium">AllTick REST calls today</span>
            <span className="num">
              {num(f.restCallsToday)} / {num(f.restDailyLimit)} <span className="text-muted-foreground">({pct(usedPct ?? 0, 0)})</span>
            </span>
          </div>
          <Progress value={Math.min(100, usedPct ?? 0)} className={usedPct !== null && usedPct >= 80 ? "[&>[data-slot=progress-indicator]]:bg-warning" : undefined} />
          <p className="text-xs text-muted-foreground">
            The daily limit resets at 00:00 UTC+8 (AllTick’s day). Licensed symbols: {f.licensedSymbols.join(", ")}.
          </p>
        </Card>
      )}

      {canManage && symbols && (
        <div className="grid gap-4 lg:grid-cols-2">
          <PurgeCandles symbols={symbols} />
          <OutageClose symbols={symbols} />
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, children }: { icon: typeof Server; label: string; children: ReactNode }) {
  return (
    <Card className="gap-1.5 px-5 py-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </div>
      {children}
    </Card>
  );
}

function SymbolSelect({ value, onChange, symbols, allowAll }: { value: string; onChange: (v: string) => void; symbols: SymbolRow[]; allowAll?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-48" aria-label="Symbol">
        <SelectValue placeholder="Pick a symbol" />
      </SelectTrigger>
      <SelectContent>
        {allowAll && <SelectItem value={ALL}>All symbols</SelectItem>}
        {symbols.map((s) => (
          <SelectItem key={s.symbol} value={s.symbol}>
            {s.symbol}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PurgeCandles({ symbols }: { symbols: SymbolRow[] }) {
  const purge = useMutation(api.admin.markets.purgeCandles);
  const [symbol, setSymbol] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Eraser className="size-4" /> Purge cached candles
        </CardTitle>
        <CardDescription>Deletes stored chart history for one symbol. The app refetches it from AllTick on the next chart open, which uses REST calls.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label>Symbol</Label>
          <SymbolSelect value={symbol} onChange={setSymbol} symbols={symbols} />
        </div>
        <Button variant="outline" disabled={!symbol} onClick={() => setOpen(true)}>
          Purge…
        </Button>
      </CardContent>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={`Purge ${symbol} candles`}
        destructive
        confirmLabel="Purge candles"
        preview={<>Every cached {symbol} candle is deleted in the background. Charts show a loading state until fresh history arrives.</>}
        successMessage={`Purging ${symbol} candles`}
        onConfirm={(reason) => purge({ symbol, reason })}
      />
    </Card>
  );
}

function OutageClose({ symbols }: { symbols: SymbolRow[] }) {
  const close = useMutation(api.admin.markets.closeAllAtLastPrice);
  const [symbol, setSymbol] = useState(ALL);
  const [open, setOpen] = useState(false);
  const preview = useQuery(api.admin.markets.outagePreview, open ? (symbol === ALL ? {} : { symbol }) : "skip");
  const label = symbol === ALL ? "every symbol" : symbol;
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Power className="size-4 text-destructive" /> Outage: close all at last valid price
        </CardTitle>
        <CardDescription>For long feed outages. Closes every open position at the last stored quote (buys at the bid, sells at the ask) and cancels pending orders.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label>Scope</Label>
          <SymbolSelect value={symbol} onChange={setSymbol} symbols={symbols} allowAll />
        </div>
        <Button variant="destructive" onClick={() => setOpen(true)}>
          Close all…
        </Button>
      </CardContent>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={`Close all positions in ${label}`}
        description="This can't be undone. Run it only when the feed won't recover soon."
        destructive
        confirmText="CLOSE ALL"
        confirmLabel="Close all at last price"
        disabled={preview === undefined}
        preview={
          preview === undefined ? (
            <Skeleton className="h-16" />
          ) : (
            <div className="space-y-2">
              <p>
                <span className="num font-semibold">{num(preview.positions)}</span> positions for <span className="num font-semibold">{num(preview.users)}</span> users close, total P/L{" "}
                <VirtualUsd value={preview.totalPnl} pnl />. <span className="num font-semibold">{num(preview.pendingOrders)}</span> pending orders are cancelled.
              </p>
              {preview.quotes.length > 0 && (
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground">
                    <tr className="[&>th]:py-1 [&>th]:text-left [&>th]:font-medium">
                      <th>Symbol</th>
                      <th>Last bid / ask</th>
                      <th>Quote age</th>
                      <th className="!text-right">Positions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.quotes.map((q) => (
                      <tr key={q.symbol} className="[&>td]:py-0.5">
                        <td className="font-medium">{q.symbol}</td>
                        <td className="num">{q.bid ? `${q.bid} / ${q.ask}` : <span className="text-destructive">no quote: skipped</span>}</td>
                        <td>
                          <RelativeTime ms={q.at} fallback="—" />
                        </td>
                        <td className="num text-right">{q.positions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )
        }
        onConfirm={async (reason) => {
          const r = await close({ ...(symbol === ALL ? {} : { symbol }), reason });
          toast.success(`Closed ${num(r.closed)} positions, cancelled ${num(r.cancelled)} orders`, {
            description: [r.continuing ? "More are closing in the background." : "", r.skipped.length ? `Skipped (no quote): ${r.skipped.join(", ")}` : ""].filter(Boolean).join(" ") || undefined,
          });
        }}
      />
    </Card>
  );
}
