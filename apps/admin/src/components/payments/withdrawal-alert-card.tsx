"use client";

import { useMutation, useQuery } from "convex/react";
import { Mail, Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { useMe } from "@/components/shell/me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";

const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;

/** Who is emailed when a user requests a withdrawal, editable by admins who manage settings. */
export function WithdrawalAlertCard() {
  const me = useMe();
  const s = useQuery(api.admin.withdrawals.alertEmail);
  const save = useMutation(api.admin.withdrawals.setAlertEmail);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const canEdit = me.can("settings.manage");
  const ok = EMAIL_RE.test(email.trim());

  if (s === undefined) return <Skeleton className="mb-4 h-16 rounded-lg" />;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-3">
      <Mail className="size-5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">New withdrawal requests are emailed to</div>
        <div className="text-sm font-medium break-all">{s.email ?? <span className="text-muted-foreground">Nobody (email alerts are off)</span>}</div>
      </div>
      {canEdit && (
        <div className="flex gap-2">
          {s.email && (
            <Button size="sm" variant="ghost" onClick={() => void save({ email: null }).then(() => toast.success("Withdrawal email alerts turned off"), (e) => toast.error(errorMessage(e)))}>
              Turn off
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEmail(s.email ?? "");
              setOpen(true);
            }}
          >
            <Pencil /> {s.email ? "Change email" : "Set email"}
          </Button>
        </div>
      )}
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Withdrawal alert email"
        description="This address gets an email each time a user requests a withdrawal."
        confirmLabel="Save email"
        disabled={!ok}
        onConfirm={() => save({ email: email.trim() })}
        successMessage="Withdrawal alert email updated"
      >
        <div className="space-y-1.5">
          <Label htmlFor="withdrawal-alert-email">Email address</Label>
          <Input id="withdrawal-alert-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" maxLength={254} autoComplete="off" />
          {email.trim() !== "" && !ok && <p className="text-xs text-destructive">Enter one email address, like name@example.com.</p>}
        </div>
      </ActionDialog>
    </div>
  );
}
