"use client";

import { useAction } from "convex/react";
import { CheckCircle2, Loader2, Scale, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink } from "@/components/common/external";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState, ErrorState } from "@/components/common/states";
import { DateTime } from "@/components/common/time";
import { DateRangeFilter } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { rzp } from "@/lib/format";
import { rangeFor } from "@/lib/ranges";

type Result = Awaited<ReturnType<ReturnType<typeof useAction<typeof api.admin.payments.reconcile>>>>;

const KIND: Record<string, [string, "danger" | "warning" | "muted"]> = {
  paid_not_activated: ["Paid, not activated", "danger"],
  activated_not_captured: ["Activated, not captured", "danger"],
  amount_mismatch: ["Amount differs", "danger"],
  refund_missing_here: ["Refund missing in Convex", "warning"],
  refund_missing_razorpay: ["Refund missing at Razorpay", "warning"],
  unknown_order: ["Unknown order", "muted"],
};

export default function ReconciliationPage() {
  const me = useMe();
  const reconcile = useAction(api.admin.payments.reconcile);
  const fix = useAction(api.admin.payments.reconcileFix);
  const initial = rangeFor("7d");
  const [range, setRange] = useState<{ from: number; to: number }>({ from: initial.from, to: initial.to });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    try {
      setResult(await reconcile(range));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Reconciliation"
        description="Compare Convex with Razorpay for a date range: orders, payments, refunds and settlements. Safe mismatches have a fix button."
        actions={
          <>
            <DateRangeFilter from={range.from} to={range.to} onChange={(from, to) => from && to && setRange({ from, to })} />
            <Button onClick={() => void run()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Scale />} Run reconciliation
            </Button>
          </>
        }
      />
      {result === null ? (
        <Card>
          <EmptyState icon={Scale} title="Pick a range and run it" body="Reconciliation reads payments, refunds and settlements from Razorpay (up to 92 days) and lists every difference with Convex." />
        </Card>
      ) : !result.ok ? (
        <ErrorState body={result.message ?? "Razorpay didn't respond."} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Paid in Convex" value={<Inr paise={result.summary.ourGross} />} sub={`${result.summary.ourPaid} payments`} />
            <Stat label="Captured at Razorpay" value={<Inr paise={result.summary.razorpayGross} />} sub={`${result.summary.razorpayCaptured} payments`} />
            <Stat label="Refunds at Razorpay" value={<Inr paise={result.summary.razorpayRefunds} />} />
            <Stat label="Razorpay fees + GST" value={<Inr paise={result.summary.razorpayFees + result.summary.razorpayTax} />} sub={`GST ${(result.summary.razorpayTax / 100).toLocaleString("en-IN")}`} />
          </div>
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle className="text-sm">Mismatches · {result.mismatches.length}</CardTitle>
            </CardHeader>
            {result.mismatches.length === 0 ? (
              <div className="flex items-center gap-3 px-4 py-6 text-sm">
                <CheckCircle2 className="size-5 text-success" /> Convex and Razorpay agree for this range.
              </div>
            ) : (
              <ul className="divide-y">
                {result.mismatches.map((m, i) => {
                  const [label, variant] = KIND[m.kind]!;
                  const id = `${m.kind}-${m.razorpayRefundId ?? m.razorpayPaymentId ?? i}`;
                  return (
                    <li key={id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <Badge variant={variant}>{label}</Badge>
                      <span className="min-w-60 flex-1">{m.message}</span>
                      {m.paymentId && (
                        <Link href={`/payments/${m.paymentId}`} className="text-primary hover:underline">
                          Open payment
                        </Link>
                      )}
                      {m.razorpayPaymentId && <ExternalLink href={rzp.payment(m.razorpayPaymentId)}>Razorpay</ExternalLink>}
                      {m.fixable && me.can("payments.refund") && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={fixing === id}
                          onClick={async () => {
                            setFixing(id);
                            try {
                              const r = await fix({ kind: m.kind as "paid_not_activated" | "refund_missing_here", razorpayPaymentId: m.razorpayPaymentId!, ...(m.razorpayRefundId ? { razorpayRefundId: m.razorpayRefundId } : {}) });
                              toast.success(r.message);
                              await run();
                            } catch (e) {
                              toast.error(errorMessage(e));
                            } finally {
                              setFixing(null);
                            }
                          }}
                        >
                          {fixing === id ? <Loader2 className="animate-spin" /> : <Wrench />} {m.kind === "paid_not_activated" ? "Activate Pro" : "Record refund"}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle className="text-sm">Settlements · {result.settlements.length}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {result.settlements.length === 0 ? (
                <EmptyState title="No settlements in this range" body="Razorpay settles captured payments to the bank account in batches (test mode doesn't settle)." />
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr className="[&>th]:px-4 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
                      <th>Date</th>
                      <th>Settlement</th>
                      <th className="!text-right">Amount</th>
                      <th className="!text-right">Fees</th>
                      <th className="!text-right">GST</th>
                      <th>Status</th>
                      <th>UTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {result.settlements.map((s) => (
                      <tr key={s.id} className="[&>td]:px-4 [&>td]:py-2">
                        <td>
                          <DateTime ms={s.at} />
                        </td>
                        <td className="num text-xs">{s.id}</td>
                        <td className="text-right">
                          <Inr paise={s.amount} />
                        </td>
                        <td className="text-right">
                          <Inr paise={s.fees} />
                        </td>
                        <td className="text-right">
                          <Inr paise={s.tax} />
                        </td>
                        <td>{s.status}</td>
                        <td className="num text-xs">{s.utr ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <Card className="gap-1 px-4 py-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}
