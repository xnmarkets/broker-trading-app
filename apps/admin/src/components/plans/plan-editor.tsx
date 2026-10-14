"use client";

import { useMutation } from "convex/react";
import { Loader2, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { inr } from "@/lib/format";
import { PlanCardPreview } from "./plan-preview";

export interface PlanForm {
  code: string;
  name: string;
  durationDays: number;
  priceInr: number;
  active: boolean;
  sortOrder: number;
  badge: string | null;
  featureBullets: string[];
}

/** Edit or create a plan, with the app's plan card rendered live beside the form. */
export function PlanEditor({ open, onOpenChange, initial, plans }: { open: boolean; onOpenChange: (o: boolean) => void; initial: PlanForm | null; plans: PlanForm[] }) {
  const save = useMutation(api.admin.plans.savePlan);
  const [p, setP] = useState<PlanForm>(
    initial ?? { code: "", name: "", durationDays: 90, priceInr: 59900, active: true, sortOrder: Math.max(0, ...plans.map((x) => x.sortOrder)) + 1, badge: null, featureBullets: [""] },
  );
  // Price is edited in rupees; stored in paise.
  const [rupees, setRupees] = useState(String(p.priceInr / 100));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof PlanForm>(k: K, val: PlanForm[K]) => setP((cur) => ({ ...cur, [k]: val }));
  const priceChanged = initial !== null && initial.priceInr !== p.priceInr;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await save({ plan: { ...p, featureBullets: p.featureBullets.map((b) => b.trim()).filter(Boolean) }, ...(reason.trim() ? { reason: reason.trim() } : {}) });
      toast.success(initial ? `${p.name} saved` : `${p.name} created`, { description: "The app shows it on the next open of the Pro screen." });
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{initial ? `Edit ${initial.name}` : "New plan"}</DialogTitle>
          <DialogDescription>Changes apply to new orders immediately. Existing Pro passes keep the days they paid for.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-6 md:grid-cols-[1fr_340px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name" id="plan-name">
                <Input id="plan-name" value={p.name} onChange={(e) => set("name", e.target.value)} maxLength={40} placeholder="3 months" required />
              </Field>
              <Field label="Code" id="plan-code" hint={initial ? "Fixed once created." : "Lowercase, used in payments and exports."}>
                <Input id="plan-code" value={p.code} onChange={(e) => set("code", e.target.value.toLowerCase())} disabled={initial !== null} className="font-mono" placeholder="quarter" required />
              </Field>
              <Field label="Duration (days)" id="plan-days">
                <Input id="plan-days" type="number" min={1} max={3650} value={p.durationDays} onChange={(e) => set("durationDays", Number(e.target.value))} className="num" required />
              </Field>
              <Field label="Price (₹)" id="plan-price">
                <Input
                  id="plan-price"
                  inputMode="decimal"
                  value={rupees}
                  onChange={(e) => {
                    setRupees(e.target.value);
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) set("priceInr", Math.round(n * 100));
                  }}
                  className="num"
                  required
                />
              </Field>
              <Field label="Badge" id="plan-badge" hint="Optional, e.g. “Save 37%”.">
                <Input id="plan-badge" value={p.badge ?? ""} onChange={(e) => set("badge", e.target.value || null)} maxLength={24} />
              </Field>
              <Field label="Order" id="plan-order" hint="Lower shows first.">
                <Input id="plan-order" type="number" value={p.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value))} className="num" />
              </Field>
            </div>
            <div className="space-y-2">
              <Label>Feature bullets</Label>
              {p.featureBullets.map((b, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={b}
                    maxLength={80}
                    aria-label={`Feature bullet ${i + 1}`}
                    onChange={(e) => set("featureBullets", p.featureBullets.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove bullet" onClick={() => set("featureBullets", p.featureBullets.filter((_, j) => j !== i))}>
                    <X />
                  </Button>
                </div>
              ))}
              {p.featureBullets.length < 8 && (
                <Button type="button" variant="outline" size="sm" onClick={() => set("featureBullets", [...p.featureBullets, ""])}>
                  <Plus /> Add bullet
                </Button>
              )}
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
              <span>
                <span className="block text-sm font-medium">Show in the app</span>
                <span className="block text-xs text-muted-foreground">Hidden plans can’t be bought. At least one plan must stay visible.</span>
              </span>
              <Switch checked={p.active} onCheckedChange={(v) => set("active", v)} />
            </label>
            <Field label="Reason (saved in the audit log)" id="plan-reason">
              <Textarea id="plan-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Diwali pricing agreed with Sahil" />
            </Field>
          </div>
          <div className="space-y-3">
            <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Live preview · app Pro screen</div>
            <PlanCardPreview plan={p} />
            {priceChanged && (
              <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs">
                New orders will pay <span className="num font-semibold">{inr(p.priceInr)}</span> instead of <span className="num">{inr(initial!.priceInr)}</span>. Orders already created keep the old price.
              </p>
            )}
            {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter className="md:col-span-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {initial ? "Save plan" : "Create plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
