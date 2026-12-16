"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, ArrowLeftRight, FilePenLine, PencilLine, Power, PowerOff, Scissors, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { DateTime } from "@/components/common/time";
import { CorrectionStatus, ReviewDialog, type Correction } from "@/components/positions/corrections-table";
import { CORRECTION_LABEL, PositionDialogs, type PositionAction, type PositionTarget } from "@/components/positions/position-dialogs";
import { PositionStatus } from "@/components/positions/positions-table";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Side } from "@/components/users/user-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoard } from "@/hooks/use-board";
import { api } from "@/lib/convex";
import { cn } from "@/lib/utils";

function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="num truncate text-sm font-medium">{children}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

const showJson = (x: unknown) => (x === null || x === undefined ? "—" : Object.entries(x as Record<string, unknown>).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · "));

/** Master Admin → Position Management → Full Control → one position's edit screen. */
export default function PositionEditPage() {
  const { ticket } = useParams<{ ticket: string }>();
  const d = useQuery(api.admin.positions.get, { ticket });
  const board = useBoard(d?.position ? [d.symbol] : []);
  const me = useMe();
  const [action, setAction] = useState<PositionAction | null>(null);
  const [review, setReview] = useState<Correction | null>(null);
  const [tradingOpen, setTradingOpen] = useState(false);
  const setTrading = useMutation(api.admin.positions.setAccountTrading);

  if (d === undefined) return <Skeleton className="h-96 rounded-lg" />;
  if (d === null) return <ErrorState title="Position not found" body={`No open position or trade has ticket ${ticket}.`} action={<Link href="/positions" className="text-primary underline">Back to positions</Link>} />;

  const p = d.position;
  const closedLots = d.trades.reduce((s, t) => s + Number(t.lots), 0);
  const status = p ? (closedLots > 0 ? "partially_closed" : "open") : "closed";
  const target: PositionTarget = p
    ? { id: p.id, ticket: p.ticket, accountId: d.account.id, accountNumber: d.account.number, symbol: p.symbol, side: p.side, lots: p.lots, openPrice: p.openPrice, sl: p.sl, tp: p.tp, margin: p.margin, swap: p.swap, commission: p.commission, accountType: p.accountType, spread: p.spread, flippable: d.account.flippable }
    : {
        id: null,
        ticket: d.ticket,
        accountId: d.account.id,
        accountNumber: d.account.number,
        symbol: d.symbol,
        side: d.side,
        lots: d.trades.reduce((s, t) => s + Number(t.lots), 0).toFixed(2),
        openPrice: d.trades[0]?.openPrice ?? "0",
        sl: null,
        tp: null,
        margin: "0",
        swap: d.trades.reduce((s, t) => s + Number(t.swap), 0).toFixed(2),
        commission: d.trades.reduce((s, t) => s + Number(t.commission), 0).toFixed(2),
        accountType: "standard",
        spread: null,
      };
  const price = p ? board?.price(target) : null;
  const floating = p ? board?.pnl(target) : null;
  const realized = d.trades.reduce((s, t) => s + Number(t.profit), 0);
  const m = board?.metrics(d.account.balance, d.account.positions);
  const canManage = me.can("positions.manage");
  const canTrade = me.can("users.trading");
  const canCorrect = me.can("positions.correct");
  const pending = d.corrections.filter((c) => c.status === "pending");

  return (
    <>
      <Link href="/positions" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Position Management
      </Link>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Side side={d.side} /> {target.lots} {d.symbol} <span className="num text-muted-foreground">#{d.ticket}</span> <PositionStatus status={status} />
          </span>
        }
        description={d.spec.notTradable && p ? `No live price right now (${d.spec.notTradable}): only force close (at the last valid quote) and corrections are possible.` : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {p && canManage && (
              <Button variant="outline" size="sm" onClick={() => setAction("stops")}>
                <PencilLine /> SL / TP
              </Button>
            )}
            {p && canManage && (
              <Button variant="outline" size="sm" onClick={() => setAction("partial")}>
                <Scissors /> Partial close
              </Button>
            )}
            {p && canTrade && (
              <Button variant="outline" size="sm" onClick={() => setAction("close")}>
                <X /> Close
              </Button>
            )}
            {p && canManage && (
              <Button variant="outline" size="sm" onClick={() => setAction("reverse")}>
                <ArrowLeftRight /> Reverse
              </Button>
            )}
            {/* KEEP (Flip side): button on the position page */}
            {p && canManage && d.account.flippable && (
              <Button variant="outline" size="sm" onClick={() => setAction("flip")}>
                <ArrowLeftRight /> Flip side
              </Button>
            )}
            {canCorrect && (
              <Button size="sm" onClick={() => setAction("correct")}>
                <FilePenLine /> {p ? "Request correction" : "Adjust"}
              </Button>
            )}
            {p && canManage && (
              <Button variant="destructive" size="sm" onClick={() => setAction("emergency")}>
                <ShieldAlert /> Force close
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-4 p-4 lg:col-span-2">
          <div className="text-sm font-semibold">Position</div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Field label="Position ID">{d.ticket}</Field>
            <Field label="Symbol">{d.symbol}</Field>
            <Field label="Side">
              <Side side={d.side} />
            </Field>
            <Field label="Account type">{target.accountType}</Field>
            <Field label="Original entry price" hint={p?.originalOpenPrice ? "as filled" : undefined}>
              {p?.originalOpenPrice ?? target.openPrice}
            </Field>
            <Field label="Entry price" hint={p?.originalOpenPrice ? <span className="text-warning">corrected</span> : undefined}>
              {target.openPrice}
            </Field>
            <Field label="Current price">{price ?? "—"}</Field>
            <Field label="Current volume" hint={p?.originalLots ? `opened ${p.originalLots}, closed ${p.closedLots ?? "0"}` : undefined}>
              {p ? p.lots : "0 (closed)"}
            </Field>
            <Field label="Stop loss">{target.sl ?? "—"}</Field>
            <Field label="Take profit">{target.tp ?? "—"}</Field>
            <Field label="Swap">{target.swap}</Field>
            <Field label="Commission">{target.commission}</Field>
            <Field label="Floating P/L">{p ? <VirtualUsd value={floating ?? null} pnl tag={false} /> : "—"}</Field>
            <Field label="Realized P/L">
              <VirtualUsd value={realized} pnl tag={false} />
            </Field>
            <Field label="Margin">{p ? p.margin : "—"}</Field>
            <Field label="Opened">
              <DateTime ms={p?.openedAt ?? d.trades[0]?.openedAt} />
            </Field>
          </div>
          <div className="text-xs text-muted-foreground">
            Volume {d.spec.minLot}–{d.spec.maxLot} in steps of {d.spec.lotStep} · {d.spec.digits} digits · stop level {d.spec.stopsLevelPoints} points
            {d.spec.tradingPaused && <span className="text-destructive"> · new orders disabled on {d.symbol}</span>}
          </div>
        </Card>

        <Card className="gap-4 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Client</span>
            {canManage && (
              <Button size="sm" variant={d.account.tradingDisabled ? "default" : "outline"} onClick={() => setTradingOpen(true)}>
                {d.account.tradingDisabled ? <Power /> : <PowerOff />} {d.account.tradingDisabled ? "Enable trading" : "Disable trading"}
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-3">
            <Field label="Client name">{d.account.clientName ?? "No KYC name"}</Field>
            <Field label="Client ID">{d.account.clientId}</Field>
            <Field label="Trading account ID">
              <AccountLink id={d.account.id} number={d.account.number} />
            </Field>
            <Field label="Phone">{d.account.phone}</Field>
            <Field label="Balance">
              <VirtualUsd value={d.account.balance} tag={false} />
            </Field>
            <Field label="Equity">{m ? <VirtualUsd value={m.equity} tag={false} /> : "—"}</Field>
            <Field label="Margin level">{m?.marginLevel != null ? `${m.marginLevel.toFixed(0)}%` : "—"}</Field>
            <Field label="Free margin">{m ? <VirtualUsd value={m.freeMargin} tag={false} /> : "—"}</Field>
            <Field label="Leverage">1:{d.account.leverage}</Field>
            <Field label="Status">
              {d.account.status === "BLOCKED" ? <Badge variant="destructive">Blocked</Badge> : d.account.tradingDisabled ? <Badge variant="outline" className="text-destructive">Trading disabled</Badge> : <Badge variant="outline">Active</Badge>}
            </Field>
          </div>
        </Card>
      </div>

      <Section title={`Corrections${pending.length ? ` · ${pending.length} pending approval` : ""}`}>
        {d.corrections.length === 0 ? (
          <Empty>No corrections requested for this position.</Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Requested</TableHead>
                <TableHead>Correction</TableHead>
                <TableHead>Before → requested</TableHead>
                <TableHead>Reason / reference</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.corrections.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="text-xs">
                    <DateTime ms={c.requestedAt} />
                    <div className="text-muted-foreground">{c.requestedByEmail}</div>
                  </TableCell>
                  <TableCell>{CORRECTION_LABEL[c.kind]}</TableCell>
                  <TableCell className="num text-xs">
                    {c.previous} → <b>{c.value}</b>
                  </TableCell>
                  <TableCell className="max-w-64 text-xs">
                    {c.reason}
                    {c.reference && <div className="text-muted-foreground">Ref {c.reference}</div>}
                  </TableCell>
                  <TableCell>
                    <CorrectionStatus status={c.status} />
                    {c.result && <div className="mt-1 max-w-64 text-[11px] text-muted-foreground">{c.result}</div>}
                  </TableCell>
                  <TableCell className="text-xs">{c.reviewedByEmail ? <>{c.reviewedByEmail}{c.reviewNote ? ` · “${c.reviewNote}”` : ""}</> : <span className="text-muted-foreground">Awaiting second admin</span>}</TableCell>
                  <TableCell>
                    {c.status === "pending" && me.can("positions.approve") && (
                      <Button size="sm" variant="outline" onClick={() => setReview(c)}>
                        Review
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Closes">
        {d.trades.length === 0 ? (
          <Empty>Nothing closed yet.</Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Closed</TableHead>
                <TableHead className="text-right">Volume</TableHead>
                <TableHead className="text-right">Entry</TableHead>
                <TableHead className="text-right">Close</TableHead>
                <TableHead className="text-right">Commission</TableHead>
                <TableHead className="text-right">Swap</TableHead>
                <TableHead className="text-right">P/L</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.trades.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="text-xs">
                    <DateTime ms={t.closedAt} />
                  </TableCell>
                  <TableCell className="num text-right">{t.lots}</TableCell>
                  <TableCell className="num text-right">{t.openPrice}</TableCell>
                  <TableCell className="num text-right">{t.closePrice}</TableCell>
                  <TableCell className="num text-right">{t.commission}</TableCell>
                  <TableCell className="num text-right">{t.swap}</TableCell>
                  <TableCell className="text-right">
                    <VirtualUsd value={t.profit} pnl tag={false} />
                  </TableCell>
                  <TableCell className="text-xs">
                    {t.reason}
                    {t.partial && <Badge variant="outline" className="ml-1 text-[10px]">partial</Badge>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Execution details">
        {d.executions.length === 0 ? (
          <Empty>No executions recorded for this ticket.</Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="text-right">Volume</TableHead>
                <TableHead className="text-right">Requested</TableHead>
                <TableHead className="text-right">Fill</TableHead>
                <TableHead className="text-right">Slippage</TableHead>
                <TableHead className="text-right">Client bid / ask</TableHead>
                <TableHead className="text-right">Market bid / ask</TableHead>
                <TableHead className="text-right">Commission</TableHead>
                <TableHead>Rejection</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.executions.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-xs">
                    <DateTime ms={e.at} />
                  </TableCell>
                  <TableCell className="text-xs">
                    <span className="font-medium uppercase">{e.action}</span> · {e.reason}
                  </TableCell>
                  <TableCell className="num text-right">{e.lots}</TableCell>
                  <TableCell className="num text-right">{e.requestedPrice ?? "—"}</TableCell>
                  <TableCell className="num text-right font-medium">{e.price ?? "—"}</TableCell>
                  <TableCell className={cn("num text-right", e.slippage && Number(e.slippage) > 0 ? "text-loss" : "")}>{e.slippage ?? "—"}</TableCell>
                  <TableCell className="num text-right text-xs">{e.bid ? `${e.bid} / ${e.ask}` : "—"}</TableCell>
                  <TableCell className="num text-right text-xs text-muted-foreground">{e.rawBid ? `${e.rawBid} / ${e.rawAsk}` : "—"}</TableCell>
                  <TableCell className="num text-right">{e.commission ?? "—"}</TableCell>
                  <TableCell className="text-xs text-destructive">{e.rejectCode ? `${e.rejectCode}${e.message ? `: ${e.message}` : ""}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Audit trail">
        {d.audit.length === 0 ? (
          <Empty>No admin actions on this position yet.</Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Admin</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Old value</TableHead>
                <TableHead>New value / result</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.audit.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-xs">
                    <DateTime ms={a.at} />
                  </TableCell>
                  <TableCell className="text-xs">
                    {a.adminEmail}
                    <div className="text-muted-foreground">{a.adminRole}</div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{a.action}</TableCell>
                  <TableCell className="max-w-56 text-xs break-words text-muted-foreground">{showJson(a.before)}</TableCell>
                  <TableCell className="max-w-72 text-xs break-words">{showJson(a.after)}</TableCell>
                  <TableCell className="max-w-56 text-xs">{a.reason ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {action && <PositionDialogs key={action} target={target} action={action} board={board} onClose={() => setAction(null)} />}
      {review && <ReviewDialog c={review} onClose={() => setReview(null)} />}
      {tradingOpen && (
        <ActionDialog
          open
          onOpenChange={setTradingOpen}
          title={`${d.account.tradingDisabled ? "Enable" : "Disable"} trading for #${d.account.number}`}
          destructive={!d.account.tradingDisabled}
          confirmLabel={d.account.tradingDisabled ? "Enable trading" : "Disable trading"}
          preview={
            d.account.tradingDisabled ? (
              <>The client can place new orders again.</>
            ) : (
              <>New orders are refused on this account. The client can still close positions, change SL / TP, cancel orders and move funds. The client is notified.</>
            )
          }
          onConfirm={(reason) => setTrading({ accountId: d.account.id, enabled: d.account.tradingDisabled, reason })}
          successMessage={d.account.tradingDisabled ? "Trading enabled" : "Trading disabled"}
        />
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="mt-4 gap-3 p-4">
      <div className="text-sm font-semibold">{title}</div>
      <div className="overflow-x-auto">{children}</div>
    </Card>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

