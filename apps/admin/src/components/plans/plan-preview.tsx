import { Check } from "lucide-react";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PreviewPlan {
  code: string;
  name: string;
  durationDays: number;
  priceInr: number;
  badge: string | null;
  featureBullets: string[];
}

/** The per-month figure the app shows under plans longer than about two months. */
export function perMonthLine(p: Pick<PreviewPlan, "durationDays" | "priceInr">): string {
  const months = Math.round(p.durationDays / 30.4);
  if (months < 2) return "Billed once, no auto-renewal";
  return `${inr(Math.round(p.priceInr / months / 100) * 100)} a month, billed once`;
}

/**
 * The plan card exactly as the app's Pro screen draws it (dark theme, radio, badge, mono price,
 * bullets). Kept in sync with apps/mobile/src/app/pro.tsx.
 */
export function PlanCardPreview({ plan, selected = true, className }: { plan: PreviewPlan; selected?: boolean; className?: string }) {
  return (
    <div className={cn("dark rounded-2xl bg-background p-3 text-foreground", className)} aria-label="Preview of the plan card in the app">
      <div className={cn("flex items-center gap-3 rounded-xl border bg-card p-4", selected && "border-primary bg-primary/8")}>
        <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-input", selected && "border-primary")}>
          {selected && <span className="size-2.5 rounded-full bg-primary" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold">{plan.name || "Plan name"}</span>
            {plan.badge && <span className="rounded-md bg-success/15 px-1.5 py-0.5 text-[11px] font-semibold text-success">{plan.badge}</span>}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">{perMonthLine(plan)}</div>
        </div>
        <span className="num text-[17px] font-bold">{inr(plan.priceInr)}</span>
      </div>
      {plan.featureBullets.filter(Boolean).length > 0 && (
        <ul className="mt-2.5 space-y-1.5 px-2 pb-1">
          {plan.featureBullets.filter(Boolean).map((b, i) => (
            <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
              {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
