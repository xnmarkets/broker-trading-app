"use client";

import { useMutation, useQuery } from "convex/react";
import { Pencil, Smartphone } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { CopyId } from "@/components/common/copy-id";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";

const VPA_RE = /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,63}$/;

const SOURCE_LABEL = { admin: "Set in admin", env: "From UPI_VPA env", default: "Built-in default" } as const;

/** The UPI ID every new payment goes to, with a Change button for admins who manage settings. */
export function UpiIdCard() {
  const me = useMe();
  const s = useQuery(api.admin.payments.upiSettings);
  const save = useMutation(api.admin.payments.setUpi);
  const [open, setOpen] = useState(false);
  const [vpa, setVpa] = useState("");
  const [payee, setPayee] = useState("");
  const canEdit = me.can("settings.manage");
  const vpaOk = VPA_RE.test(vpa.trim());
  const payeeOk = payee.trim().length >= 2 && payee.trim().length <= 50;

  if (s === undefined) return <Skeleton className="mb-4 h-20 rounded-lg" />;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">
      <Smartphone className="size-5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">Payments go to</div>
        <div className="flex flex-wrap items-center gap-2">
          {s.vpa ? <CopyId value={s.vpa} short={false} /> : <span className="text-sm text-destructive">UPI is off</span>}
          {s.payee && <span className="text-sm text-muted-foreground">· {s.payee}</span>}
          <Badge variant="outline">{SOURCE_LABEL[s.source]}</Badge>
        </div>
      </div>
      {canEdit && (
        <Button
          variant="outline"
          onClick={() => {
            setVpa(s.vpa ?? "");
            setPayee(s.payee ?? "XN Markets");
            setOpen(true);
          }}
        >
          <Pencil /> Change UPI ID
        </Button>
      )}
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Change the UPI ID"
        description="Every new “Pay with UPI” in the app goes to this UPI ID. Orders already waiting for a UTR keep the ID they were shown. Test it with a ₹1 payment from PhonePe and Google Pay after changing it."
        preview={vpaOk ? <>New payments will go to <b className="font-mono">{vpa.trim()}</b>.</> : null}
        confirmLabel="Save UPI ID"
        disabled={!vpaOk || !payeeOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Switched to the PhonePe business account"
        onConfirm={(reason) => save({ vpa: vpa.trim(), payee: payee.trim(), ...(reason ? { reason } : {}) })}
        successMessage="UPI ID updated"
      >
        <div className="space-y-1.5">
          <Label htmlFor="upi-vpa">UPI ID</Label>
          <Input id="upi-vpa" value={vpa} onChange={(e) => setVpa(e.target.value)} placeholder="9876543210@ybl" className="font-mono" autoComplete="off" />
          {vpa.trim() !== "" && !vpaOk && <p className="text-xs text-destructive">A UPI ID looks like name@ybl or 9876543210@paytm.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="upi-payee">Payee name</Label>
          <Input id="upi-payee" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="XN Markets" maxLength={50} />
          <p className="text-xs text-muted-foreground">Sent with the payment link. Some UPI apps show the bank account holder’s name instead.</p>
        </div>
      </ActionDialog>
    </div>
  );
}
