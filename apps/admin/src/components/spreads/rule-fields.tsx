"use client";

import { ruleProblem, rulesProblem, type SpreadRule, type SpreadUnit, type SymbolSpec } from "@protrade/shared";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const KINDS = { none: "No change", increase: "Increase by", decrease: "Decrease by", fixed: "Fixed at" } as const;
type Kind = keyof typeof KINDS;

/** A spread rule as typed: the value stays text so it can be half-written. */
export type RuleForm = { kind: Kind; value: string; unit: SpreadUnit };

export const emptyRule: RuleForm = { kind: "increase", value: "", unit: "points" };

export function formOf(rule: SpreadRule | null): RuleForm {
  if (!rule) return { kind: "none", value: "", unit: "points" };
  const kind = rule.mode === "fixed" ? "fixed" : rule.value < 0 ? "decrease" : "increase";
  return { kind, value: String(Math.abs(rule.value)), unit: rule.unit };
}

/** The rule, null for "no change", or undefined while the value isn't a number. */
export function ruleOf(f: RuleForm, symbol: string | null): SpreadRule | null | undefined {
  if (f.kind === "none") return null;
  if (!/^\d{1,7}(\.\d{1,4})?$/.test(f.value.trim())) return undefined;
  const n = Number(f.value.trim());
  return { symbol, mode: f.kind === "fixed" ? "fixed" : "floating", unit: f.unit, value: f.kind === "decrease" && n !== 0 ? -n : n };
}

/** Increase / decrease / fixed, a value, and points or pips. */
export function RuleFields({ id, form, onChange, allowNone, label }: { id: string; form: RuleForm; onChange: (f: RuleForm) => void; allowNone?: boolean; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <Select value={form.kind} onValueChange={(v) => onChange({ ...form, kind: v as Kind })}>
        <SelectTrigger className="w-36" aria-label={`${label}: adjustment`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(KINDS) as Kind[])
            .filter((k) => allowNone || k !== "none")
            .map((k) => (
              <SelectItem key={k} value={k}>
                {KINDS[k]}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      {form.kind !== "none" && (
        <>
          <Input id={id} className="num w-28" inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`${label}: value`} value={form.value} onChange={(e) => onChange({ ...form, value: e.target.value })} />
          <Select value={form.unit} onValueChange={(v) => onChange({ ...form, unit: v as SpreadUnit })}>
            <SelectTrigger className="w-24" aria-label={`${label}: unit`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="points">points</SelectItem>
              <SelectItem value="pips">pips</SelectItem>
            </SelectContent>
          </Select>
        </>
      )}
    </div>
  );
}

export type RuleRow = { symbol: string | null; form: RuleForm };
export const rowsOf = (rules: readonly SpreadRule[]): RuleRow[] => rules.map((r) => ({ symbol: r.symbol, form: formOf(r) }));

/** The rules a list of rows stands for, and the first problem with them. */
export function readRows(rows: RuleRow[], specs: SymbolSpec[]): { rules: SpreadRule[]; problem: string | null } {
  const rules: SpreadRule[] = [];
  for (const r of rows) {
    const rule = ruleOf(r.form, r.symbol);
    if (rule === undefined) return { rules, problem: `${r.symbol ?? "All symbols"}: enter a number.` };
    if (rule) rules.push(rule);
  }
  return { rules, problem: rulesProblem(rules, specs) };
}

/** The spreads of a group or a client: one for all symbols and any number for single symbols. */
export function RulesEditor({ rows, onChange, specs }: { rows: RuleRow[]; onChange: (rows: RuleRow[]) => void; specs: SymbolSpec[] }) {
  const used = new Set(rows.map((r) => r.symbol));
  const free = [null, ...specs.map((s) => s.symbol)].filter((s) => !used.has(s));
  const set = (i: number, patch: Partial<RuleRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      <Label>Spreads</Label>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
      {rows.map((r, i) => {
        const name = r.symbol ?? "All symbols";
        const rule = ruleOf(r.form, r.symbol);
        const spec = specs.find((s) => s.symbol === r.symbol);
        const problem = rule && spec ? ruleProblem(rule, spec) : null;
        return (
          <div key={name} className={cn("rounded-lg border p-2", problem && "border-destructive/50")}>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={r.symbol ?? "*"} onValueChange={(v) => set(i, { symbol: v === "*" ? null : v })}>
                <SelectTrigger className="w-36" aria-label="Symbol">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[r.symbol, ...free].map((s) => (
                    <SelectItem key={s ?? "*"} value={s ?? "*"}>
                      {s ?? "All symbols"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <RuleFields id={`rule-${i}`} label={name} form={r.form} onChange={(form) => set(i, { form })} />
              <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label={`Remove ${name}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <X />
              </Button>
            </div>
            {problem && <p className="mt-1.5 text-xs text-destructive">{problem}</p>}
          </div>
        );
      })}
      {free.length > 0 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { symbol: free[0]!, form: emptyRule }])}>
          <Plus /> Add spread
        </Button>
      )}
    </div>
  );
}
