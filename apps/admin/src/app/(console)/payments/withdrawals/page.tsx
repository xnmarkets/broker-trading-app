"use client";

import { useMutation, useQuery } from "convex/react";
import { Banknote, Check, X } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { Inr, VirtualUsd } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { DateTime, RelativeTime } from "@/components/common/time";
import { WithdrawalAlertCard } from "@/components/payments/withdrawal-alert-card";
import { WithdrawalStatus } from "@/components/payments/withdrawal-status";
import { AccountLink } from "@/components/users/account-link";
import { BankDetails, CryptoDetails } from "@/components/users/user-tabs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type FunctionReturnType } from "@/lib/convex";

type Row = FunctionReturnType<typeof api.admin.withdrawals.queue>[number];

const rupees = (inr: string | null) => (inr ? <Inr paise={Math.round(Number(inr) * 100)} /> : <span className="text-muted-foreground">—</span>);

// Withdrawal requests from the app. The amount already left the user's wallet when they asked, so
// nothing can be traded away meanwhile. Send the rupees to the bank account shown, then approve; or
// reject with a reason and the amount goes back to their wallet.

export default function WithdrawalsPage() {
  const [view, setView] = useState<"review" | "recent">("review");
  const rows = useQuery(api.admin.withdrawals.queue, { view });
  const approve = useMutation(api.admin.withdrawals.approve);
  const reject = useMutation(api.admin.withdrawals.reject);
  const [dialog, setDialog] = useState<{ kind: "approve" | "reject"; row: Row } | null>(null);

  return (
    <>
      <PageHeader
        title="Withdrawals"
        description="Send the rupee amount to the bank account shown (or the USDT to the address shown, 1 USDT per $1), then approve. Rejecting returns the amount to the user's wallet. Until then the user sees it as Pending."
      />
      <WithdrawalAlertCard />
      <Tabs value={view} onValueChange={(v) => setView(v as "review" | "recent")} className="mb-4">
        <TabsList>
          <TabsTrigger value="review">Waiting to be paid{view === "review" && rows ? ` (${rows.length})` : ""}</TabsTrigger>
          <TabsTrigger value="recent">Recently reviewed</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Requested</TableHead>
              <TableHead>Wallet</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Pay</TableHead>
              <TableHead>Send to</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === undefined ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                  <Banknote className="mx-auto mb-2 size-6" />
                  {view === "review" ? "No withdrawals waiting. New requests from the app show up here." : "No reviewed withdrawals yet."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="flex flex-col">
                      <DateTime ms={r.createdAt} />
                      <span className="text-[11px] text-muted-foreground">
                        <RelativeTime ms={r.createdAt} />
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <AccountLink id={r.accountId} number={r.accountNumber} />
                    <div className="num text-[11px] text-muted-foreground">{r.phone}</div>
                  </TableCell>
                  <TableCell className="text-right">
                    <VirtualUsd value={r.amount} tag={false} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">{r.cryptoPayout ? `${r.amount} USDT` : rupees(r.inr)}</TableCell>
                  <TableCell>
                    {r.cryptoPayout ? (
                      <CryptoDetails network={r.cryptoPayout.network} address={r.cryptoPayout.address} />
                    ) : r.payout ? (
                      <BankDetails holder={r.payout.holder} accountNumber={r.payout.accountNumber} ifsc={r.payout.ifsc} />
                    ) : (
                      <span className="text-xs text-muted-foreground">No bank details on this request</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <WithdrawalStatus status={r.status} />
                    {r.rejectReason && <div className="mt-1 max-w-48 text-[11px] text-muted-foreground">{r.rejectReason}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.status === "pending" ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "reject", row: r })}>
                          <X className="size-4" /> Reject
                        </Button>
                        <Button size="sm" onClick={() => setDialog({ kind: "approve", row: r })}>
                          <Check className="size-4" /> Mark paid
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
        title={dialog ? `Mark $${dialog.row.amount} withdrawal as paid?` : ""}
        description={
          dialog ? (
            <>
              Only approve after you have sent <b>{dialog.row.cryptoPayout ? `${dialog.row.amount} USDT` : dialog.row.inr ? `₹${dialog.row.inr}` : `$${dialog.row.amount}`}</b>
              {dialog.row.cryptoPayout ? (
                <>
                  {" "}
                  on <b>{dialog.row.cryptoPayout.network}</b> to <b className="font-mono break-all">{dialog.row.cryptoPayout.address}</b>
                </>
              ) : dialog.row.payout ? (
                <>
                  {" "}
                  to <b>{dialog.row.payout.holder}</b>, A/c <b className="font-mono">{dialog.row.payout.accountNumber}</b>, IFSC{" "}
                  <b className="font-mono">{dialog.row.payout.ifsc}</b>
                </>
              ) : null}
              . The user is told the money has been sent.
            </>
          ) : null
        }
        confirmLabel="Mark paid"
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder={dialog?.row.cryptoPayout ? "e.g. TxID of the USDT transfer" : "e.g. IMPS ref 412345678901"}
        onConfirm={(note) => approve({ id: dialog!.row.id, ...(note ? { note } : {}) })}
        successMessage="Withdrawal marked as paid"
      />
      <ActionDialog
        open={dialog?.kind === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Reject this withdrawal?"
        description="The amount goes back to the wallet it came from, and the reason is shown to the user. For example: “Bank account name doesn't match your KYC”."
        confirmLabel="Reject and return funds"
        destructive
        requireReason
        reasonLabel="Reason (shown to the user)"
        reasonPlaceholder="Bank account name doesn't match your KYC"
        onConfirm={(reason) => reject({ id: dialog!.row.id, reason })}
        successMessage="Withdrawal rejected, amount returned"
      />
    </>
  );
}
