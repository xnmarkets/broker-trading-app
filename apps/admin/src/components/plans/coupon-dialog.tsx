"use client";

import { useMutation } from "convex/react";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { inr, istDayStart, DAY_MS } from "@/lib/format";
import { Field, type PlanForm } from "./plan-editor";

const EMPTY = { code: "", kind: "percent" as "percent" | "amount", value: "", from: "", to: "", max: "", perUser: "1", plans: [] as string[] };

/** Create a coupon: percent or fixed ₹ off, optional dates, caps and plan restriction. */
export function CouponDialog({ open, onOpenChange, plans }: { open: boolean; onOpenChange: (o: boolean) => void; plans: PlanForm[] }) {
  const create = useMutation(api.admin.plans.createCoupon);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const value = Number(f.value);
  const example = plans.find((p) => p.active);
  const exampleDiscount =
    example && value > 0 ? Math.min(f.kind === "percent" ? Math.floor((example.priceInr * value) / 100) : Math.round(value * 100), example.priceInr - 100) : 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await create({
        code: f.code,
        percentOff: f.kind === "percent" ? value : null,
        amountOff: f.kind === "amount" ? Math.round(value * 100) : null,
        validFrom: f.from ? istDayStart(f.from) : null,
        validTo: f.to ? istDayStart(f.to) + DAY_MS - 1 : null,
        maxRedemptions: f.max ? Number(f.max) : null,
        perUserLimit: f.perUser ? Number(f.perUser) : null,
        planCodes: f.plans,
      });
      toast.success(`Coupon ${f.code.toUpperCase()} created`);
      setF(EMPTY);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New coupon</DialogTitle>
          <DialogDescription>Users enter the code on the Pro screen. The discount comes off the Pro price only; it never adds virtual funds.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
        >
          <Field label="Code" id="coupon-code" hint="3–20 letters, digits, - or _. Stored in capitals.">
            <Input id="coupon-code" value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} className="font-mono" placeholder="DIWALI25" required autoFocus />
          </Field>
          <div className="space-y-1.5">
            <Label htmlFor="coupon-value">Discount</Label>
            <div className="flex gap-2">
              <ToggleGroup type="single" variant="outline" value={f.kind} onValueChange={(v) => v && set("kind", v as "percent" | "amount")}>
                <ToggleGroupItem value="percent">% off</ToggleGroupItem>
                <ToggleGroupItem value="amount">₹ off</ToggleGroupItem>
              </ToggleGroup>
              <Input id="coupon-value" inputMode="decimal" value={f.value} onChange={(e) => set("value", e.target.value)} className="num" placeholder={f.kind === "percent" ? "25" : "200"} required />
            </div>
            {example && exampleDiscount > 0 && (
              <p className="text-xs text-muted-foreground">
                {example.name}: <span className="num">{inr(example.priceInr)}</span> → <span className="num font-medium text-foreground">{inr(example.priceInr - exampleDiscount)}</span>
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valid from (IST)" id="coupon-from">
              <Input id="coupon-from" type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
            </Field>
            <Field label="Valid until (IST)" id="coupon-to">
              <Input id="coupon-to" type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
            </Field>
            <Field label="Total redemptions" id="coupon-max" hint="Empty = unlimited.">
              <Input id="coupon-max" inputMode="numeric" value={f.max} onChange={(e) => set("max", e.target.value)} className="num" />
            </Field>
            <Field label="Per user" id="coupon-per" hint="Empty = unlimited.">
              <Input id="coupon-per" inputMode="numeric" value={f.perUser} onChange={(e) => set("perUser", e.target.value)} className="num" />
            </Field>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Plans</legend>
            <p className="text-xs text-muted-foreground">Leave all unticked to allow every plan.</p>
            <div className="flex flex-wrap gap-4">
              {plans.map((p) => (
                <label key={p.code} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={f.plans.includes(p.code)} onCheckedChange={(c) => set("plans", c ? [...f.plans, p.code] : f.plans.filter((x) => x !== p.code))} />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.code || !(value > 0)}>
              {busy && <Loader2 className="animate-spin" />}
              Create coupon
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
