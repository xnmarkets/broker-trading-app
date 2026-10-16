"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, CircleDot, Loader2, RefreshCw, Undo2 } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { PaymentStatus, StatusBadge } from "@/components/common/badges";
import { CopyId } from "@/components/common/copy-id";
import { ExternalLink } from "@/components/common/external";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState, ErrorState } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { newKey } from "@/lib/csv";
import { errorMessage } from "@/lib/errors";
import { date, DAY_MS, inr, methodLabel, planLabel, rzp } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNow } from "@/hooks/use-now";

type Detail = NonNullable<FunctionReturnType<typeof api.admin.payments.get>>;

export default function PaymentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const paymentId = id as Id<"payments">;
  const me = useMe();
  const d = useQuery(api.admin.payments.get, { paymentId });
  const now = useNow(60_000);
  const resync = useAction(api.admin.payments.resync);
  const resolve = useMutation(api.admin.payments.resolveAlert);
  const [refunding, setRefunding] = useState(false);
  const [syncing, setSyncing] = useState(false);

  if (d === undefined) return <Skeleton className="h-96 rounded-xl" />;
  if (d === null) return <ErrorState title="Payment not found" body="Search payments by order id, payment id or phone instead." />;
  const p = d.row;
  const canRefund = me.can("payments.refund");

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Inr paise={p.amount} />
            <PaymentStatus status={p.status} />
            <span className="text-base font-normal text-muted-foreground">{p.plan === "funds" ? planLabel(p.plan) : `Pro · ${planLabel(p.plan)}`}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1">
              Order <CopyId value={p.orderId} short={false} /> <ExternalLink href={rzp.order(p.orderId)}>Razorpay</ExternalLink>
            </span>
            {p.paymentId && (
              <span className="flex items-center gap-1">
                Payment <CopyId value={p.paymentId} short={false} /> <ExternalLink href={rzp.payment(p.paymentId)}>Razorpay</ExternalLink>
              </span>
            )}
          </span>
        }
        actions={
          canRefund && (
            <>
              <Button
                variant="outline"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    toast.success((await resync({ paymentId })).message);
                  } catch (e) {
                    toast.error(errorMessage(e));
                  } finally {
                    setSyncing(false);
                  }
                }}
              >
                {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Re-sync from Razorpay
              </Button>
              <Button onClick={() => setRefunding(true)} disabled={d.refundable < 100}>
                <Undo2 /> Refund
              </Button>
            </>
          )
        }
      />

      {d.alerts.filter((a) => a.resolvedAt === null).map((a) => (
        <div key={a.id} className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
          <CircleDot className="size-4 text-destructive" />
          <span className="flex-1">{a.message}</span>
          {canRefund && (
            <Button size="sm" variant="outline" onClick={() => void resolve({ alertId: a.id }).then(() => toast.success("Alert resolved"), (e) => toast.error(errorMessage(e)))}>
              <Check /> Mark resolved
            </Button>
          )}
        </div>
      ))}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative ml-2 space-y-4 border-l pl-6">
                {d.timeline.map((t, i) => (
                  <li key={i} className="relative">
                    <span className={cn("absolute top-1.5 -left-[29px] size-2.5 rounded-full ring-4 ring-card", t.tone === "good" ? "bg-success" : t.tone === "bad" ? "bg-destructive" : "bg-muted-foreground/50")} />
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-medium">{t.title}</span>
                      <DateTime ms={t.at} className="text-muted-foreground" />
                    </div>
                    {t.detail && <p className="text-sm break-all text-muted-foreground">{t.detail}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <RazorpayRecord paymentId={paymentId} />
          {d.refunds.length > 0 && (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-sm">Refunds</CardTitle>
              </CardHeader>
              <div className="divide-y">
                {d.refunds.map((r) => (
                  <div key={r.id} className="space-y-1 px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Inr paise={r.amount} className="font-medium" />
                      <PaymentStatus status={r.status} />
                      <Badge variant="outline">{r.proAction === "revoke" ? `Pro −${r.daysRevoked} days` : "Pro kept"}</Badge>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {r.admin ?? "Razorpay dashboard"} · <RelativeTime ms={r.createdAt} />
                      </span>
                    </div>
                    <p className="text-muted-foreground">{r.reason}</p>
                    {r.error && <p className="text-destructive">{r.error}</p>}
                    {r.razorpayRefundId && <ExternalLink href={rzp.refund(r.razorpayRefundId)}>{r.razorpayRefundId}</ExternalLink>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card className="gap-3">
            <CardHeader>
              <CardTitle className="text-sm">Customer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <AccountLink id={d.account.id} number={d.account.number} />
                <StatusBadge status={d.account.status} />
              </div>
              <div className="num text-muted-foreground">{d.account.phone}</div>
              <div className="text-muted-foreground">Pro {d.account.proUntil && d.account.proUntil > now ? `active until ${date(d.account.proUntil)}` : "not active"}</div>
            </CardContent>
          </Card>
          <Card className="gap-3">
            <CardHeader>
              <CardTitle className="text-sm">Effect and money</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Pro days added</dt>
                <dd className="num text-right">{p.paidAt ? `${p.days ?? "?"} days` : "none (not paid)"}</dd>
                {d.daysRevoked > 0 && (
                  <>
                    <dt className="text-muted-foreground">Days revoked</dt>
                    <dd className="num text-right text-warning">−{d.daysRevoked}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">List price</dt>
                <dd className="text-right">
                  <Inr paise={p.listAmount ?? p.amount} />
                </dd>
                {p.coupon && (
                  <>
                    <dt className="text-muted-foreground">Coupon</dt>
                    <dd className="text-right font-mono text-xs">{p.coupon}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Paid</dt>
                <dd className="text-right">
                  <Inr paise={p.amount} />
                </dd>
                <dt className="text-muted-foreground">Refunded</dt>
                <dd className="text-right">
                  <Inr paise={p.amountRefunded} />
                </dd>
                <dt className="text-muted-foreground">Razorpay fee + GST</dt>
                <dd className="text-right">{p.fee !== null ? <Inr paise={p.fee + (p.tax ?? 0)} /> : "—"}</dd>
                <dt className="text-muted-foreground">Method</dt>
                <dd className="text-right">{methodLabel(p.method)}</dd>
              </dl>
            </CardContent>
          </Card>
          {d.webhooks.length > 0 && (
            <Card className="gap-3">
              <CardHeader>
                <CardTitle className="text-sm">Webhooks</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {d.webhooks.map((h) => (
                  <div key={h.id} className="flex items-center gap-2 text-xs">
                    <Badge variant={h.signatureValid ? "outline" : "danger"} className="font-mono">{h.event}</Badge>
                    <span className="truncate text-muted-foreground">{h.result}</span>
                    <RelativeTime ms={h.at} className="ml-auto shrink-0 text-muted-foreground" />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {refunding && <RefundDialog d={d} onClose={() => setRefunding(false)} />}
    </>
  );
}

function RazorpayRecord({ paymentId }: { paymentId: Id<"payments"> }) {
  const load = useAction(api.admin.payments.razorpayRecord);
  const [rec, setRec] = useState<Awaited<ReturnType<typeof load>> | null>(null);
  const [busy, setBusy] = useState(true);
  const settle = useCallback(
    (p: Promise<Awaited<ReturnType<typeof load>>>) =>
      p
        .then(setRec)
        .catch((e) => setRec({ ok: false, message: errorMessage(e), fields: [], raw: null }))
        .finally(() => setBusy(false)),
    [],
  );
  const fetchIt = () => {
    setBusy(true);
    void settle(load({ paymentId }));
  };
  useEffect(() => {
    void settle(load({ paymentId }));
  }, [load, paymentId, settle]);
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm">Live Razorpay record</CardTitle>
        <Button variant="ghost" size="sm" onClick={() => void fetchIt()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {rec === null ? (
          <Skeleton className="h-32" />
        ) : !rec.ok ? (
          <EmptyState title="Couldn't load from Razorpay" body={rec.message} />
        ) : (
          <Tabs defaultValue="fields">
            <TabsList>
              <TabsTrigger value="fields">Fields</TabsTrigger>
              <TabsTrigger value="raw">Raw JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="fields">
              {rec.message && <p className="mb-2 text-xs text-muted-foreground">{rec.message}</p>}
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {rec.fields.map((f) => (
                  <div key={f.label} className="flex justify-between gap-4 border-b border-dashed pb-1">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="num truncate text-right">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </TabsContent>
            <TabsContent value="raw">
              <ScrollArea className="h-72 rounded-md border bg-muted/30">
                <pre className="p-3 font-mono text-xs">{rec.raw}</pre>
              </ScrollArea>
              <p className="mt-2 text-xs text-muted-foreground">Card, UPI, bank and contact details are removed before display.</p>
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}

function RefundDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const refund = useAction(api.admin.payments.refund);
  const key = useMemo(() => newKey(), []);
  const [kind, setKind] = useState<"full" | "partial">("full");
  const [rupees, setRupees] = useState("");
  const [pro, setPro] = useState<"revoke" | "keep">("revoke");
  const max = d.refundable;
  const amount = kind === "full" ? max : Math.round(Number(rupees) * 100);
  const valid = Number.isFinite(amount) && amount >= 100 && amount <= max;
  const now = useNow(60_000);
  const proUntil = d.account.proUntil;
  const daysLeft = Math.max(0, (d.row.days ?? 0) - d.daysRevoked);
  const after = proUntil && pro === "revoke" ? Math.max(now, proUntil - daysLeft * DAY_MS) : proUntil;
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Refund this payment"
      description="Sends a refund to the original payment method through Razorpay. Submitting twice can't refund twice."
      destructive
      confirmLabel={valid ? `Refund ${inr(amount)}` : "Refund"}
      disabled={!valid}
      preview={
        <ul className="list-disc space-y-0.5 pl-4">
          <li>
            Refund <b>{valid ? inr(amount) : "…"}</b> of {inr(d.row.amount)} ({inr(max)} left to refund).
          </li>
          <li>
            {pro === "revoke" ? (
              proUntil && proUntil > now ? (
                <>
                  Pro will end on <b>{date(after!)}</b> instead of {date(proUntil)} ({daysLeft} days removed).
                </>
              ) : (
                "Pro isn't active, so nothing changes there."
              )
            ) : (
              <>Pro stays as it is{proUntil && proUntil > now ? ` (until ${date(proUntil)})` : ""}.</>
            )}
          </li>
          <li>The user gets an in-app notification about the refund.</li>
        </ul>
      }
      onConfirm={async (reason) => {
        const r = await refund({ paymentId: d.row.id, amount, reason, proAction: pro, idempotencyKey: key });
        if (r.status === "failed") throw new Error(r.message);
        toast.success("Refund submitted", { description: r.message });
      }}
    >
      <RadioGroup value={kind} onValueChange={(v) => setKind(v as "full" | "partial")} className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="full" /> Full refund ({inr(max)})
        </label>
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="partial" /> Partial:
          <span className="relative">
            <span className="absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground">₹</span>
            <Input value={rupees} onChange={(e) => setRupees(e.target.value.replace(/[^\d.]/g, ""))} className="num h-8 w-28 pl-5" disabled={kind !== "partial"} aria-label="Partial refund in rupees" />
          </span>
        </label>
      </RadioGroup>
      <div className="space-y-1.5">
        <Label>Pro access</Label>
        <RadioGroup value={pro} onValueChange={(v) => setPro(v as "revoke" | "keep")} className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="revoke" /> Revoke this payment’s {daysLeft} days
          </label>
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="keep" /> Keep Pro as it is
          </label>
        </RadioGroup>
      </div>
    </ActionDialog>
  );
}
