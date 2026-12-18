"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, Smartphone, X } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { PaymentStatus } from "@/components/common/badges";
import { CopyId } from "@/components/common/copy-id";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { DateTime, RelativeTime } from "@/components/common/time";
import { UpiIdCard } from "@/components/payments/upi-id-card";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type FunctionReturnType } from "@/lib/convex";
import { inr, planLabel } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.payments.upiQueue>[number];

// Direct UPI payments to our UPI ID (changed with the card at the top). Nothing is verified
// automatically: find the UTR in that UPI account's history, check the amount and screenshot, then
// approve (activates Pro or credits the deposit) or reject.

export default function UpiReviewPage() {
  const [view, setView] = useState<"review" | "recent">("review");
  const rows = useQuery(api.admin.payments.upiQueue, { view });
  const approve = useMutation(api.admin.payments.upiApprove);
  const reject = useMutation(api.admin.payments.upiReject);
  const [dialog, setDialog] = useState<{ kind: "approve" | "reject"; row: Row } | null>(null);

  return (
    <>
      <PageHeader
        title="UPI review"
        description="Find each UTR in the payment history of the UPI account below, check the amount matches exactly and the screenshot looks right, then approve or reject."
      />
      <UpiIdCard />
      <Tabs value={view} onValueChange={(v) => setView(v as "review" | "recent")} className="mb-4">
        <TabsList>
          <TabsTrigger value="review">Waiting for review{view === "review" && rows ? ` (${rows.length})` : ""}</TabsTrigger>
          <TabsTrigger value="recent">Recent (all)</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Submitted</TableHead>
              <TableHead>Account</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>UTR</TableHead>
              <TableHead>Screenshot</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === undefined ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-12 text-center text-muted-foreground">
                  <Smartphone className="mx-auto mb-2 size-6" />
                  {view === "review" ? "Nothing to review. New UPI payments show up here once the user enters a UTR." : "No UPI payments yet."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    {r.submittedAt ? (
                      <div className="flex flex-col">
                        <DateTime ms={r.submittedAt} />
                        <span className="text-[11px] text-muted-foreground">
                          <RelativeTime ms={r.submittedAt} />
                        </span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <AccountLink id={r.accountId} number={r.accountNumber} />
                    <div className="num text-[11px] text-muted-foreground">{r.phone}</div>
                  </TableCell>
                  <TableCell>
                    {planLabel(r.plan)}
                    {r.method === "crypto" && (
                      <Badge variant="secondary" className="ml-1">
                        Crypto
                      </Badge>
                    )}
                    {r.coupon && <div className="font-mono text-[11px] text-muted-foreground">{r.coupon}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.method === "crypto" ? (
                      <div className="flex flex-col items-end">
                        <span className="num font-semibold">{r.credit} USDT</span>
                        <Inr paise={r.amount} className="text-[11px] text-muted-foreground" />
                      </div>
                    ) : (
                      <Inr paise={r.amount} className="font-semibold" />
                    )}
                  </TableCell>
                  <TableCell>
                    {r.utr ? <CopyId value={r.utr} /> : "—"}
                    {r.utrClash > 0 && (
                      <Badge variant="destructive" className="mt-1">
                        UTR used {r.utrClash + 1}×
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {r.proofUrl ? (
                      <a href={r.proofUrl} target="_blank" rel="noreferrer" title="Open full size">
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed Convex storage URL */}
                        <img src={r.proofUrl} alt="Payment screenshot" className="h-16 w-10 rounded border object-cover" />
                      </a>
                    ) : (
                      <span className="text-xs text-muted-foreground">none</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <CopyId value={r.orderId} />
                  </TableCell>
                  <TableCell>
                    {r.status === "created" ? <Badge variant="outline">Review</Badge> : <PaymentStatus status={r.status} />}
                    {r.rejectReason && <div className="mt-1 max-w-48 text-[11px] text-muted-foreground">{r.rejectReason}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.status === "created" ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "reject", row: r })}>
                          <X className="size-4" /> Reject
                        </Button>
                        <Button size="sm" disabled={r.utrClash > 0} onClick={() => setDialog({ kind: "approve", row: r })}>
                          <Check className="size-4" /> Approve
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <ActionDialog
        open={dialog?.kind === "approve"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog ? (dialog.row.method === "crypto" ? `Approve ${dialog.row.credit} USDT crypto deposit?` : `Approve ${inr(dialog.row.amount)} UPI payment?`) : ""}
        description={
          dialog?.row.method === "crypto" ? (
            <>
              Only approve if the transaction <b className="font-mono break-all">{dialog.row.utr}</b> shows on the block explorer as a confirmed transfer of exactly{" "}
              <b>{dialog.row.credit} USDT</b> to our deposit address. 1 USDT credits $1.
            </>
          ) : dialog ? (
            <>
              Only approve if the UPI account’s history shows a credit with UTR <b className="font-mono">{dialog.row.utr}</b> for exactly{" "}
              <b>{inr(dialog.row.amount)}</b>.
            </>
          ) : null
        }
        preview={
          dialog ? (
            <div className="space-y-2">
              <p>
                {dialog.row.plan === "funds"
                  ? "The deposit is credited to the user's Fiat Wallet now and they get a notification."
                  : `Pro (${planLabel(dialog.row.plan)}) activates now and the user gets a “Pro is active” notification.`}
              </p>
              {dialog.row.proofUrl && (
                <a href={dialog.row.proofUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed Convex storage URL */}
                  <img src={dialog.row.proofUrl} alt="Payment screenshot" className="max-h-72 rounded border" />
                </a>
              )}
            </div>
          ) : null
        }
        confirmLabel={dialog?.row.plan === "funds" ? "Approve and credit" : "Approve and activate Pro"}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Matched in statement at 14:32"
        onConfirm={(note) => approve({ paymentId: dialog!.row.id, ...(note ? { note } : {}) })}
        successMessage={(res) => (res as { message: string }).message}
      />
      <ActionDialog
        open={dialog?.kind === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Reject this UPI payment?"
        description="The reason is shown to the user in the app, and they can send a corrected UTR. For example: “UTR not found in our statement”, “Amount paid was ₹199, not ₹499”."
        confirmLabel="Reject"
        destructive
        requireReason
        reasonLabel="Reason (shown to the user)"
        reasonPlaceholder="UTR not found in our statement"
        onConfirm={(reason) => reject({ paymentId: dialog!.row.id, reason })}
        successMessage="Payment rejected"
      />
    </>
  );
}
