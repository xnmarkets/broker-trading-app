"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Pin, PinOff, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ACCOUNT_TYPE_INFO, SYMBOLS, dec } from "@protrade/shared";
import { ActionDialog } from "@/components/common/action-dialog";
import { PaymentStatus } from "@/components/common/badges";
import { WithdrawalStatus } from "@/components/payments/withdrawal-status";
import { CopyId } from "@/components/common/copy-id";
import { ExternalLink } from "@/components/common/external";
import { Inr, VirtualUsd } from "@/components/common/money";
import { EmptyState } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { DateRangeFilter, FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Board } from "@/hooks/use-board";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { dateTime, planLabel, methodLabel, rzp } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { UserDetail } from "./user-actions";

const REASON: Record<string, string> = { manual: "Closed by user", sl: "Stop loss", tp: "Take profit", stop_out: "Stop out", reset: "Reset", admin: "Closed by support", outage: "Feed outage" };
const TYPE: Record<string, string> = { buy_limit: "Buy limit", sell_limit: "Sell limit", buy_stop: "Buy stop", sell_stop: "Sell stop" };

export function Side({ side }: { side: "buy" | "sell" }) {
  return <span className={cn("text-xs font-semibold uppercase", side === "buy" ? "text-profit" : "text-loss")}>{side}</span>;
}

// ---------------- positions ----------------

export function PositionsTab({ user, board }: { user: UserDetail; board: Board | undefined }) {
  const me = useMe();
  const close = useMutation(api.admin.users.forceClose);
  const closeAll = useMutation(api.admin.users.forceCloseAll);
  const [target, setTarget] = useState<UserDetail["row"]["positions"][number] | "all" | null>(null);
  const positions = user.row.positions;
  if (positions.length === 0) return <EmptyState title="No open positions" body="Positions this user opens in the app show here with live P/L." />;
  const total = positions.reduce((s, p) => s + (board?.pnl(p) ?? 0), 0);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          Floating P/L <VirtualUsd value={total} pnl className="font-semibold" />
        </span>
        {me.can("users.trading") && (
          <Button size="sm" variant="outline" className="text-destructive" onClick={() => setTarget("all")}>
            Close all
          </Button>
        )}
      </div>
      <Card className="overflow-x-auto py-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
              <th>Ticket</th>
              <th>Symbol</th>
              <th>Side</th>
              <th className="!text-right">Lots</th>
              <th className="!text-right">Open</th>
              <th className="!text-right">Price</th>
              <th className="!text-right">SL / TP</th>
              <th className="!text-right">Margin</th>
              <th className="!text-right">P/L</th>
              <th>Opened</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y">
            {positions.map((p) => {
              const pnl = board?.pnl(p) ?? null;
              const state = board?.state(p.symbol);
              return (
                <tr key={p.id} className="[&>td]:px-3 [&>td]:py-2">
                  <td className="num text-xs">{p.ticket}</td>
                  <td className="font-medium">
                    {p.symbol}
                    {state && state !== "live" && <Badge variant="warning" className="ml-1.5 text-[10px]">{state}</Badge>}
                  </td>
                  <td>
                    <Side side={p.side} />
                  </td>
                  <td className="num text-right">{p.lots}</td>
                  <td className="num text-right">{p.openPrice}</td>
                  <td className="num text-right">{board?.price(p) ?? "—"}</td>
                  <td className="num text-right text-xs text-muted-foreground">
                    {p.sl ?? "—"} / {p.tp ?? "—"}
                  </td>
                  <td className="text-right">
                    <VirtualUsd value={p.margin} tag={false} />
                  </td>
                  <td className="text-right">
                    <VirtualUsd value={pnl} pnl tag={false} className="font-medium" />
                  </td>
                  <td>
                    <RelativeTime ms={p.openedAt} className="text-xs text-muted-foreground" />
                  </td>
                  <td className="text-right">
                    {me.can("users.trading") && (
                      <Button size="sm" variant="ghost" onClick={() => setTarget(p)}>
                        Close
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={target === "all" ? `Close all ${positions.length} positions` : `Close ${target.side} ${target.lots} ${target.symbol}`}
          destructive
          confirmLabel={target === "all" ? "Close all" : "Close position"}
          preview={
            target === "all" ? (
              <>All positions close at the live price; floating P/L now <VirtualUsd value={total} pnl />. Symbols without a live price are skipped.</>
            ) : (
              <>Closes at the live price ({board?.price(target) ?? "—"}); P/L now <VirtualUsd value={board?.pnl(target) ?? null} pnl />. The user is notified.</>
            )
          }
          onConfirm={async (reason) => {
            if (target === "all") {
              const r = await closeAll({ accountId: user.row.id, reason });
              toast.success(`Closed ${r.closed} position${r.closed === 1 ? "" : "s"}`, { description: r.skipped.length ? `Skipped (no live price): ${r.skipped.join(", ")}` : undefined });
            } else {
              const r = await close({ accountId: user.row.id, positionId: target.id as Id<"positions">, reason });
              toast.success(`Closed at ${r.closePrice}`);
            }
          }}
        />
      )}
    </div>
  );
}

export function OrdersTab({ user }: { user: UserDetail }) {
  const me = useMe();
  const cancel = useMutation(api.admin.users.cancelOrder);
  const [target, setTarget] = useState<UserDetail["orders"][number] | null>(null);
  if (user.orders.length === 0) return <EmptyState title="No pending orders" body="Limit and stop orders waiting to trigger show here." />;
  return (
    <>
      <Card className="overflow-x-auto py-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
              <th>Ticket</th>
              <th>Symbol</th>
              <th>Type</th>
              <th className="!text-right">Lots</th>
              <th className="!text-right">Price</th>
              <th className="!text-right">SL / TP</th>
              <th>Expires</th>
              <th>Placed</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y">
            {user.orders.map((o) => (
              <tr key={o.id} className="[&>td]:px-3 [&>td]:py-2">
                <td className="num text-xs">{o.ticket}</td>
                <td className="font-medium">{o.symbol}</td>
                <td>{TYPE[o.type]}</td>
                <td className="num text-right">{o.lots}</td>
                <td className="num text-right">{o.price}</td>
                <td className="num text-right text-xs text-muted-foreground">
                  {o.sl ?? "—"} / {o.tp ?? "—"}
                </td>
                <td className="text-xs">{o.expiresAt ? dateTime(o.expiresAt) : "GTC"}</td>
                <td>
                  <RelativeTime ms={o.createdAt} className="text-xs text-muted-foreground" />
                </td>
                <td className="text-right">
                  {me.can("users.trading") && (
                    <Button size="sm" variant="ghost" onClick={() => setTarget(o)}>
                      Cancel
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {target && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Cancel ${TYPE[target.type]} ${target.lots} ${target.symbol} @ ${target.price}`}
          destructive
          confirmLabel="Cancel order"
          preview="The order is removed and the user gets an 'Order cancelled' notification."
          onConfirm={(reason) => cancel({ accountId: user.row.id, orderId: target.id as Id<"orders">, reason })}
          successMessage="Order cancelled"
        />
      )}
    </>
  );
}

// ---------------- trade history ----------------

type TradeRow = FunctionReturnType<typeof api.admin.users.trades>["page"][number];

export function TradesTab({ accountId }: { accountId: Id<"accounts"> }) {
  const [symbol, setSymbol] = useState<string | null>(null);
  const [range, setRange] = useState<{ from: number | null; to: number | null }>({ from: null, to: null });
  const [open, setOpen] = useState<TradeRow | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.users.trades,
    { accountId, ...(symbol ? { symbol } : {}), ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) },
    { initialNumItems: 50 },
  );
  const onExport = useTableExport<TradeRow>("user-trades", ["ticket", "symbol", "side", "lots", "open", "close", "sl", "tp", "commission_usd_virtual", "profit_usd_virtual", "opened", "closed", "reason"], (t) => [
    t.positionTicket,
    t.symbol,
    t.side,
    t.lots,
    t.openPrice,
    t.closePrice,
    t.sl,
    t.tp,
    t.commission,
    t.profit,
    dateTime(t.openedAt),
    dateTime(t.closedAt),
    t.reason,
  ]);
  const columns = useMemo<ColumnDef<TradeRow, unknown>[]>(
    () => [
      { id: "closedAt", header: "Closed", accessorKey: "closedAt", cell: ({ row }) => <DateTime ms={row.original.closedAt} /> },
      { id: "symbol", header: "Symbol", accessorKey: "symbol", cell: ({ row }) => <span className="font-medium">{row.original.symbol}</span> },
      { id: "side", header: "Side", accessorKey: "side", cell: ({ row }) => <Side side={row.original.side} /> },
      { id: "lots", header: "Lots", accessorFn: (r) => Number(r.lots), meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.lots}</span> },
      { id: "open", header: "Open", accessorKey: "openPrice", meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.openPrice}</span> },
      { id: "close", header: "Close", accessorKey: "closePrice", meta: { align: "right" }, cell: ({ row }) => <span className="num">{row.original.closePrice}</span> },
      { id: "profit", header: "P/L", accessorFn: (r) => Number(r.profit), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.profit} pnl tag={false} /> },
      { id: "reason", header: "Reason", accessorKey: "reason", cell: ({ row }) => <span className="text-xs text-muted-foreground">{REASON[row.original.reason]}</span> },
    ],
    [],
  );
  return (
    <>
      <DataTable<TradeRow>
        id="user-trades"
        savedViews={false}
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        onExport={onExport}
        filtered={!!symbol || !!range.from}
        onClearFilters={() => {
          setSymbol(null);
          setRange({ from: null, to: null });
        }}
        empty={{ title: "No closed trades", body: "Trades appear here when this user closes a position." }}
        filters={
          <>
            <FilterSelect label="Symbol" value={symbol} onChange={setSymbol} options={SYMBOLS.map((s) => ({ value: s.symbol, label: s.symbol }))} />
            <DateRangeFilter label="Closed" from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
          </>
        }
        onRowClick={setOpen}
      />
      <TradeSheet trade={open} onClose={() => setOpen(null)} />
    </>
  );
}

function TradeSheet({ trade, onClose }: { trade: TradeRow | null; onClose: () => void }) {
  return (
    <Sheet open={!!trade} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-md">
        {trade && (
          <>
            <SheetHeader>
              <SheetTitle>
                {trade.side === "buy" ? "Buy" : "Sell"} {trade.lots} {trade.symbol}
              </SheetTitle>
              <SheetDescription>Ticket {trade.positionTicket}</SheetDescription>
            </SheetHeader>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 text-sm">
              {[
                ["Open price", <span key="o" className="num">{trade.openPrice}</span>],
                ["Close price", <span key="c" className="num">{trade.closePrice}</span>],
                ["Stop loss", <span key="sl" className="num">{trade.sl ?? "—"}</span>],
                ["Take profit", <span key="tp" className="num">{trade.tp ?? "—"}</span>],
                ["Account type", ACCOUNT_TYPE_INFO[trade.accountType].name],
                ["Spread cost at open", <VirtualUsd key="sc" value={trade.spreadCost} />],
                ["Commission (open + close)", <VirtualUsd key="cm" value={trade.commission} />],
                ["Swap", <VirtualUsd key="sw" value={trade.swap} />],
                ["Gross profit", <VirtualUsd key="p" value={trade.profit} pnl />],
                ["Net profit", <VirtualUsd key="n" value={dec(trade.profit).minus(trade.commission).plus(trade.swap).toFixed(2)} pnl />],
                ["Reason", REASON[trade.reason]],
                ["Opened", dateTime(trade.openedAt)],
                ["Closed", dateTime(trade.closedAt)],
              ].map(([k, v]) => (
                <div key={String(k)} className="space-y-0.5">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ---------------- ledger ----------------

type LedgerRow = FunctionReturnType<typeof api.admin.users.ledgerPage>["page"][number];
const LEDGER: Record<string, string> = { DEPOSIT: "Deposit", WITHDRAWAL: "Withdrawal", TRADE_PNL: "Trade P/L", COMMISSION: "Commission", RESET: "Reset", ADMIN_ADJUSTMENT: "Support adjustment" };

export function LedgerTab({ accountId }: { accountId: Id<"accounts"> }) {
  const { results, status, loadMore } = usePaginatedQuery(api.admin.users.ledgerPage, { accountId }, { initialNumItems: 50 });
  const onExport = useTableExport<LedgerRow>("user-ledger", ["at", "type", "amount_usd_virtual", "balance_after_usd_virtual", "ref", "note"], (l) => [dateTime(l.createdAt), l.type, l.amount, l.balanceAfter, l.refId, l.note]);
  const columns = useMemo<ColumnDef<LedgerRow, unknown>[]>(
    () => [
      { id: "at", header: "Time", accessorKey: "createdAt", cell: ({ row }) => <DateTime ms={row.original.createdAt} /> },
      {
        id: "type",
        header: "Type",
        accessorKey: "type",
        cell: ({ row }) => (row.original.type === "ADMIN_ADJUSTMENT" ? <Badge className="border-primary/30 bg-primary/10 text-primary">{LEDGER[row.original.type]} · virtual</Badge> : <span>{LEDGER[row.original.type]}</span>),
      },
      { id: "amount", header: "Amount", accessorFn: (r) => Number(r.amount), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.amount} pnl tag={false} /> },
      { id: "balance", header: "Running balance", accessorFn: (r) => Number(r.balanceAfter), meta: { align: "right" }, cell: ({ row }) => <VirtualUsd value={row.original.balanceAfter} tag={false} /> },
      { id: "note", header: "Note", accessorKey: "note", enableSorting: false, cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.note}</span> },
    ],
    [],
  );
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Every change to the virtual balance. All amounts are virtual USD with no monetary value.</p>
      <DataTable<LedgerRow> id="user-ledger" savedViews={false} columns={columns} data={results} paging={{ status, loadMore }} getRowId={(r) => r.id} onExport={onExport} empty={{ title: "No ledger entries" }} />
    </div>
  );
}

// ---------------- Pro & payments ----------------

export function PaymentsTab({ accountId }: { accountId: Id<"accounts"> }) {
  const me = useMe();
  const data = useQuery(api.admin.users.paymentsOf, me.can("payments.view") ? { accountId } : "skip");
  if (!me.can("payments.view")) return <EmptyState title="Payments are hidden for your role" />;
  if (!data) return <Skeleton className="h-40" />;
  if (data.payments.length === 0) return <EmptyState title="No Pro payments" body="Every Pro checkout this user starts (paid, failed or abandoned) is listed here." />;
  return (
    <div className="space-y-4">
      <Card className="overflow-x-auto py-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
              <th>Created</th>
              <th>Plan</th>
              <th className="!text-right">Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Payment</th>
              <th className="!text-right">Refunded</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.payments.map((p) => (
              <tr key={p.id} className="hover:bg-accent/40 [&>td]:px-3 [&>td]:py-2">
                <td>
                  <Link href={`/payments/${p.id}`} className="hover:text-primary">
                    <DateTime ms={p.createdAt} />
                  </Link>
                </td>
                <td>
                  {planLabel(p.plan)} {p.days ? <span className="text-xs text-muted-foreground">· {p.days} d</span> : null}
                </td>
                <td className="text-right">
                  <Inr paise={p.amount} />
                </td>
                <td>{methodLabel(p.method)}</td>
                <td>
                  <PaymentStatus status={p.status} />
                </td>
                <td>{p.paymentId ? <CopyId value={p.paymentId} /> : <CopyId value={p.orderId} />}</td>
                <td className="text-right">{p.amountRefunded ? <Inr paise={p.amountRefunded} /> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {data.refunds.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Refunds</h3>
          <Card className="divide-y py-0">
            {data.refunds.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <Inr paise={r.amount} className="font-medium" />
                <PaymentStatus status={r.status} />
                <Badge variant="outline">{r.proAction === "revoke" ? "Pro revoked" : "Pro kept"}</Badge>
                <span className="text-muted-foreground">{r.reason}</span>
                <span className="ml-auto flex items-center gap-2">
                  {r.razorpayRefundId && <ExternalLink href={rzp.refund(r.razorpayRefundId)}>{r.razorpayRefundId}</ExternalLink>}
                  <DateTime ms={r.createdAt} />
                </span>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}

// ---------------- bank & withdrawals ----------------

/** Full bank details: account number, IFSC and holder, each copyable for making the payout. */
export function BankDetails({ holder, accountNumber, ifsc }: { holder: string; accountNumber: string; ifsc: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="font-medium">{holder}</span>
      <span className="flex items-center gap-1 text-muted-foreground">
        A/c <CopyId value={accountNumber} short={false} className="text-foreground" />
      </span>
      <span className="flex items-center gap-1 text-muted-foreground">
        IFSC <CopyId value={ifsc} short={false} className="text-foreground" />
      </span>
    </div>
  );
}

/** A USDT payout address with its network, copyable for sending the withdrawal. */
export function CryptoDetails({ network, address, amount }: { network: string; address: string; amount?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">USDT · {network}</span>
      <span className="flex items-center gap-1 text-muted-foreground">
        <CopyId value={address} short={false} className="text-foreground" />
      </span>
      {amount && <span className="text-xs text-muted-foreground">send {amount} USDT</span>}
    </div>
  );
}

export function PayoutsTab({ accountId }: { accountId: Id<"accounts"> }) {
  const me = useMe();
  const data = useQuery(api.admin.users.payoutsOf, me.can("payments.view") ? { accountId } : "skip");
  if (!me.can("payments.view")) return <EmptyState title="Bank details are hidden for your role" />;
  if (!data) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-2 text-sm font-medium">Saved bank accounts</h3>
        {data.accounts.length === 0 ? (
          <EmptyState title="No bank accounts" body="The user adds one in the app before their first withdrawal." />
        ) : (
          <Card className="divide-y py-0">
            {data.accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <BankDetails holder={a.holder} accountNumber={a.accountNumber} ifsc={a.ifsc} />
                <span className="ml-auto text-xs text-muted-foreground">
                  Added <DateTime ms={a.createdAt} />
                </span>
              </div>
            ))}
          </Card>
        )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-medium">Withdrawals</h3>
        {data.withdrawals.length === 0 ? (
          <EmptyState title="No withdrawals" />
        ) : (
          <Card className="overflow-x-auto py-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
                  <th>Time</th>
                  <th>Wallet</th>
                  <th className="!text-right">Amount</th>
                  <th className="!text-right">Rupees</th>
                  <th>Paid to</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.withdrawals.map((w) => (
                  <tr key={w.id} className="[&>td]:px-3 [&>td]:py-2">
                    <td>
                      <DateTime ms={w.createdAt} />
                    </td>
                    <td className="num text-xs">{w.walletNumber}</td>
                    <td className="text-right">
                      <VirtualUsd value={w.amount} tag={false} />
                    </td>
                    <td className="text-right">{w.inr ? <Inr paise={Math.round(Number(w.inr) * 100)} /> : "—"}</td>
                    <td>
                      {w.cryptoPayout ? (
                        <CryptoDetails network={w.cryptoPayout.network} address={w.cryptoPayout.address} />
                      ) : w.payout ? (
                        <BankDetails holder={w.payout.holder} accountNumber={w.payout.accountNumber} ifsc={w.payout.ifsc} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Before bank accounts existed · {w.note}</span>
                      )}
                    </td>
                    <td>
                      <WithdrawalStatus status={w.status} />
                      {w.rejectReason && <div className="mt-1 max-w-48 text-[11px] text-muted-foreground">{w.rejectReason}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}

// ---------------- notifications ----------------

export function NotificationsTab({ accountId }: { accountId: Id<"accounts"> }) {
  const { results, status, loadMore } = usePaginatedQuery(api.admin.users.notificationsOf, { accountId }, { initialNumItems: 30 });
  if (status === "LoadingFirstPage") return <Skeleton className="h-40" />;
  if (results.length === 0) return <EmptyState title="No notifications" body="Fills, stop-outs, Pro and support messages this user receives appear here." />;
  return (
    <Card className="divide-y py-0">
      {results.map((n) => (
        <div key={n.id} className="flex gap-3 px-4 py-3">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-muted-foreground/30" : "bg-primary")} title={n.read ? "Read" : "Unread"} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {n.title}
              <Badge variant="muted" className="font-mono text-[10px]">{n.kind}</Badge>
              {n.route && <span className="font-mono text-[11px] text-muted-foreground">→ {n.route}</span>}
            </div>
            <p className="text-sm text-muted-foreground">{n.body}</p>
          </div>
          <RelativeTime ms={n.createdAt} className="shrink-0 text-xs text-muted-foreground" />
        </div>
      ))}
      {status === "CanLoadMore" && (
        <div className="p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => loadMore(30)}>
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}

// ---------------- activity timeline ----------------

export function TimelineTab({ accountId }: { accountId: Id<"accounts"> }) {
  const items = useQuery(api.admin.users.timeline, { accountId });
  if (!items) return <Skeleton className="h-60" />;
  const tone = { good: "bg-success", bad: "bg-destructive", admin: "bg-primary", neutral: "bg-muted-foreground/50" } as const;
  return (
    <ol className="relative ml-2 space-y-4 border-l pl-6">
      {items.map((it, i) => (
        <li key={i} className="relative">
          <span className={cn("absolute top-1.5 -left-[29px] size-2.5 rounded-full ring-4 ring-background", tone[it.tone])} />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium">{it.title}</span>
            <RelativeTime ms={it.at} className="text-xs text-muted-foreground" />
          </div>
          {it.detail && <p className="text-sm text-muted-foreground">{it.detail}</p>}
        </li>
      ))}
    </ol>
  );
}

// ---------------- notes ----------------

export function NotesTab({ accountId }: { accountId: Id<"accounts"> }) {
  const me = useMe();
  const notes = useQuery(api.admin.users.notes, { accountId });
  const add = useMutation(api.admin.users.addNote);
  const pin = useMutation(api.admin.users.setNotePinned);
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  return (
    <div className="space-y-4">
      {me.can("users.notes") && (
        <Card className="gap-3 p-4">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Internal note: the user never sees this." rows={3} maxLength={4000} />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={pinned} onCheckedChange={setPinned} /> Pin to top
            </label>
            <Button
              size="sm"
              disabled={!body.trim()}
              onClick={async () => {
                try {
                  await add({ accountId, body, pinned });
                  setBody("");
                  setPinned(false);
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              <Plus /> Add note
            </Button>
          </div>
        </Card>
      )}
      {notes === undefined ? (
        <Skeleton className="h-24" />
      ) : notes.length === 0 ? (
        <EmptyState title="No notes" body="Support notes about this user, with author and time." />
      ) : (
        <div className="space-y-2">
          {notes.map((n) => (
            <Card key={n.id} className={cn("gap-1 px-4 py-3", n.pinned && "border-primary/40 bg-primary/5")}>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {n.pinned && <Pin className="size-3 text-primary" />}
                <span className="font-medium text-foreground">{n.author}</span>
                <RelativeTime ms={n.createdAt} />
                {me.can("users.notes") && (
                  <Button variant="ghost" size="sm" className="ml-auto h-6 text-xs" onClick={() => void pin({ noteId: n.id, pinned: !n.pinned })}>
                    {n.pinned ? <PinOff /> : <Pin />} {n.pinned ? "Unpin" : "Pin"}
                  </Button>
                )}
              </div>
              <p className="text-sm whitespace-pre-wrap">{n.body}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- support ----------------

export function SupportTab({ accountId }: { accountId: Id<"accounts"> }) {
  const me = useMe();
  const t = useQuery(api.admin.support.tickets, me.can("support.inbox") ? { paginationOpts: { numItems: 50, cursor: null } } : "skip");
  if (!me.can("support.inbox")) return <EmptyState title="The support inbox is hidden for your role" />;
  const mine = t?.page.filter((x) => x.accountId === accountId);
  if (!mine) return <Skeleton className="h-24" />;
  if (mine.length === 0) return <EmptyState title="No support tickets" body="Tickets the user opens from Help & feedback in the app appear here." />;
  return (
    <Card className="divide-y py-0">
      {mine.map((x) => (
        <Link key={x.id} href={`/support/${x.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent/40">
          <Badge variant={x.status === "open" ? "warning" : x.status === "pending" ? "muted" : "success"}>{x.status}</Badge>
          <span className="font-medium">{x.subject}</span>
          <RelativeTime ms={x.updatedAt} className="ml-auto text-xs text-muted-foreground" />
        </Link>
      ))}
    </Card>
  );
}

// ---------------- audit ----------------

export function AuditTab({ accountId }: { accountId: Id<"accounts"> }) {
  const me = useMe();
  const { results, status, loadMore } = usePaginatedQuery(api.admin.audit.forAccount, me.can("audit.viewOwn") ? { accountId } : "skip", { initialNumItems: 30 });
  if (!me.can("audit.viewOwn")) return <EmptyState title="The audit log is hidden for your role" />;
  if (status === "LoadingFirstPage") return <Skeleton className="h-24" />;
  if (results.length === 0) return <EmptyState title="No admin actions" body={me.can("audit.view") ? "Every admin change to this user is recorded here." : "Your own actions on this user appear here."} />;
  return (
    <Card className="divide-y py-0">
      {results.map((a) => (
        <div key={a.id} className="space-y-1 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono">{a.action}</Badge>
            <span className="text-muted-foreground">by {a.adminEmail}</span>
            <RelativeTime ms={a.at} className="ml-auto text-xs text-muted-foreground" />
          </div>
          {a.reason && <p className="text-muted-foreground">“{a.reason}”</p>}
          {(a.before !== undefined || a.after !== undefined) && <DiffView before={a.before} after={a.after} />}
        </div>
      ))}
      {status === "CanLoadMore" && (
        <div className="p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => loadMore(30)}>
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}

/** Before → after, field by field. */
export function DiffView({ before, after }: { before?: unknown; after?: unknown }) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  if (keys.length === 0) return null;
  const show = (v: unknown) => (v === undefined ? "—" : typeof v === "number" && v > 1_500_000_000_000 ? dateTime(v) : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <div className="overflow-x-auto rounded-md border bg-muted/30 font-mono text-xs">
      {keys.map((k) => (
        <div key={k} className="flex gap-2 px-2 py-1">
          <span className="w-40 shrink-0 text-muted-foreground">{k}</span>
          {k in b && <span className="text-loss line-through decoration-loss/50">{show(b[k])}</span>}
          {k in b && k in a && <span className="text-muted-foreground">→</span>}
          {k in a && <span className="text-profit">{show(a[k])}</span>}
        </div>
      ))}
    </div>
  );
}
