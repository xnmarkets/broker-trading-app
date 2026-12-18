"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * Every admin action. With nothing to fill in (no fields and no reason the user is shown), it
 * runs at once when opened, in one click. Otherwise a dialog collects the fields, then runs.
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
  requireReason = false,
  reasonLabel = "Reason (saved in the audit log)",
  reasonPlaceholder = "e.g. Requested by the user over email on 14 Oct",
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
  disabled?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
  successMessage?: string | ((result: unknown) => string);
  /** For long forms: a wider dialog that scrolls. */
  wide?: boolean;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonOk = !requireReason || reason.trim().length >= 3;
  const reset = () => {
    setReason("");
    setError(null);
  };
  // Nothing to fill in: run as soon as it opens, without showing a dialog.
  const instant = !children && !requireReason && !disabled;
  const started = useRef(false);
  useEffect(() => {
    if (!open) {
      started.current = false;
      return;
    }
    if (!instant || started.current) return;
    started.current = true;
    const t = toast.loading(`${confirmLabel}…`);
    onConfirm("")
      .then((result) => {
        const msg = typeof successMessage === "function" ? successMessage(result) : successMessage;
        if (msg) toast.success(msg, { id: t });
        else toast.dismiss(t);
      })
      .catch((e: unknown) => toast.error(errorMessage(e), { id: t }))
      .finally(() => onOpenChange(false));
    // Runs once per opening; the callbacks are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, instant]);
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
  if (instant) return null;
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
            if (reasonOk && !disabled && !busy) void run();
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
          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={!reasonOk || disabled || busy}>
              {busy && <Loader2 className="animate-spin" />}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
