"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, CircleDot, Undo2 } from "lucide-react";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { PaymentStatus, StatusBadge } from "@/components/common/badges";
import { CopyId } from "@/components/common/copy-id";
import { ExternalLink } from "@/components/common/external";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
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
  const resolve = useMutation(api.admin.payments.resolveAlert);
  const [refunding, setRefunding] = useState(false);

  if (d === undefined) return <Skeleton className="h-96 rounded-xl" />;
  if (d === null) return <ErrorState title="Payment not found" body="Search payments by XN reference, UTR or phone instead." />;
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
              {p.provider === "upi" ? "Reference" : "Order"} <CopyId value={p.orderId} short={false} />
              {p.provider !== "upi" && <ExternalLink href={rzp.order(p.orderId)}>Razorpay</ExternalLink>}
            </span>
            {p.provider === "upi" && p.utr && (
              <span className="flex items-center gap-1">
                UTR <CopyId value={p.utr} short={false} />
              </span>
            )}
            {p.provider !== "upi" && p.paymentId && (
              <span className="flex items-center gap-1">
                Payment <CopyId value={p.paymentId} short={false} /> <ExternalLink href={rzp.payment(p.paymentId)}>Razorpay</ExternalLink>
              </span>
            )}
          </span>
        }
        actions={
          canRefund && (
            <>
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
                        {r.admin ?? (r.razorpayRefundId ? "Razorpay dashboard" : "admin")} · <RelativeTime ms={r.createdAt} />
                      </span>
                    </div>
                    <p className="text-muted-foreground">{r.reason}</p>
                    {r.error && <p className="text-destructive">{r.error}</p>}
                    {r.reference && <p className="text-xs">Refund UTR <span className="font-mono">{r.reference}</span></p>}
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
                <dt className="text-muted-foreground">{p.plan === "funds" ? "Effect" : "Pro days added"}</dt>
                <dd className="num text-right">{!p.paidAt ? "none (not paid)" : p.plan === "funds" ? "funds credited" : `${p.days ?? "?"} days`}</dd>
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
                {p.fee !== null && (
                  <>
                    <dt className="text-muted-foreground">Razorpay fee + GST</dt>
                    <dd className="text-right">
                      <Inr paise={p.fee + (p.tax ?? 0)} />
                    </dd>
                  </>
                )}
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

function RefundDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const refund = useMutation(api.admin.payments.refund);
  const key = useMemo(() => newKey(), []);
  const [kind, setKind] = useState<"full" | "partial">("full");
  const [rupees, setRupees] = useState("");
  const [pro, setPro] = useState<"revoke" | "keep">("revoke");
  const [reference, setReference] = useState("");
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
      description={
        d.row.provider === "upi"
          ? "First send the money back from the Paytm for Business app (or your bank) to the UPI ID the user paid from, then record it here. Nothing is sent from this page."
          : "This is an older Razorpay payment. Send the refund from the Razorpay dashboard or over UPI, then record it here. Nothing is sent from this page."
      }
      destructive
      confirmLabel={valid ? `Record ${inr(amount)} refund` : "Record refund"}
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
        const r = await refund({ paymentId: d.row.id, amount, reason, proAction: pro, idempotencyKey: key, ...(reference.trim() ? { reference: reference.trim() } : {}) });
        toast.success("Refund recorded", { description: r.message });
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
        <Label htmlFor="refund-ref">Refund UTR (optional)</Label>
        <Input id="refund-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="12-digit UTR of the money you sent back" className="num" />
      </div>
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
