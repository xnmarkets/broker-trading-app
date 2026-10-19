"use client";

import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * Every destructive or money-affecting action: a dialog that previews the result, asks for a
 * reason (required by the audit log), optionally asks to type a confirmation, then runs.
 */
export function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  preview,
  children,
  confirmLabel,
  destructive,
  requireReason = true,
  reasonLabel = "Reason (saved in the audit log)",
  reasonPlaceholder = "e.g. Requested by the user over email on 14 Oct",
  confirmText,
  disabled,
  onConfirm,
  successMessage,
  wide,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  /** What will happen, e.g. "Pro will end on 12 Nov 2026 instead of 12 Dec 2026". */
  preview?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  /** If set, the user must type this exactly (e.g. "CONFIRM" or an account number). */
  confirmText?: string;
  disabled?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
  successMessage?: string | ((result: unknown) => string);
  /** For long forms: a wider dialog that scrolls. */
  wide?: boolean;
}) {
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonOk = !requireReason || reason.trim().length >= 3;
  const typedOk = !confirmText || typed.trim() === confirmText;
  const reset = () => {
    setReason("");
    setTyped("");
    setError(null);
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await onConfirm(reason.trim());
      const msg = typeof successMessage === "function" ? successMessage(result) : successMessage;
      if (msg) toast.success(msg);
      reset();
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className={wide ? "max-h-[90vh] overflow-y-auto sm:max-w-3xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (reasonOk && typedOk && !disabled && !busy) void run();
          }}
        >
          {children}
          {preview && (
            <div className={cn("rounded-lg border px-3 py-2.5 text-sm", destructive ? "border-destructive/30 bg-destructive/5" : "border-primary/25 bg-primary/5")}>
              <div className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">What will happen</div>
              {preview}
            </div>
          )}
          {requireReason && (
            <div className="space-y-1.5">
              <Label htmlFor="action-reason">{reasonLabel}</Label>
              <Textarea id="action-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={reasonPlaceholder} rows={2} maxLength={500} autoFocus={!children} />
            </div>
          )}
          {confirmText && (
            <div className="space-y-1.5">
              <Label htmlFor="action-confirm">
                Type <span className="font-mono font-semibold">{confirmText}</span> to confirm
              </Label>
              <Input id="action-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="font-mono" />
            </div>
          )}
          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={!reasonOk || !typedOk || disabled || busy}>
              {busy && <Loader2 className="animate-spin" />}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
