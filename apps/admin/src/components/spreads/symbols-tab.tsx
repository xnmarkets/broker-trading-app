"use client";

import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO, describeRule, dec, pointsPerPip, ruleProblem, type SpreadUnit, type SymbolSpec } from "@protrade/shared";
import { useMutation } from "convex/react";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { useMe } from "@/components/shell/me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Board } from "@/hooks/use-board";
import { api } from "@/lib/convex";
import { globalRulesOf, inUnit, parsePoints, type GlobalSpread, type SymbolRow, type View } from "./lib";
import { RuleFields, formOf, ruleOf } from "./rule-fields";
import { OpenPositionsNote, SpreadPreview } from "./spread-table";

export function SymbolSpreadsTab({ global, symbols, specs, board, view }: { global: GlobalSpread; symbols: SymbolRow[]; specs: SymbolSpec[]; board: Board | undefined; view: View }) {
  const me = useMe();
  const [editing, setEditing] = useState<string | null>(null);
  const canEdit = me.can("spreads.manage");
  const spec = specs.find((s) => s.symbol === editing);
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Base spread, additional spread and limits of each symbol, in {view.unit}. A symbol’s additional spread is for all clients and replaces the global one for that symbol.
      </p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Symbol</TableHead>
              <TableHead>Type</TableHead>
              {ACCOUNT_TYPES.map((t) => (
                <TableHead key={t} className="text-right">
                  Base, {ACCOUNT_TYPE_INFO[t].name}
                </TableHead>
              ))}
              <TableHead className="text-right">Additional</TableHead>
              <TableHead className="text-right">Min</TableHead>
              <TableHead className="text-right">Max</TableHead>
              <TableHead className="text-right">Open positions</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {specs.map((s) => (
              <TableRow key={s.symbol} data-symbol={s.symbol}>
                <TableCell>
                  <div className="font-medium">{s.symbol}</div>
                  <div className="text-xs text-muted-foreground">
                    1 pip = {pointsPerPip(s)} points
                  </div>
                </TableCell>
                <TableCell className="capitalize">{s.spreadType}</TableCell>
                {ACCOUNT_TYPES.map((t) => (
                  <TableCell key={t} className="num text-right">
                    {s.spreadType === "floating" && <span className="text-muted-foreground">market + </span>}
                    {inUnit(s.pricing[t].spreadPoints, s, view.unit)}
                  </TableCell>
                ))}
                <TableCell className="num text-right whitespace-nowrap">{describeRule(global.symbolRules.find((r) => r.symbol === s.symbol) ?? null)}</TableCell>
                <TableCell className="num text-right">{inUnit(s.minSpreadPoints, s, view.unit)}</TableCell>
                <TableCell className="num text-right">{s.maxSpreadPoints === null ? "None" : inUnit(s.maxSpreadPoints, s, view.unit)}</TableCell>
                <TableCell className="num text-right">{symbols.find((r) => r.symbol === s.symbol)?.openPositions ?? 0}</TableCell>
                <TableCell className="text-right">
                  {canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s.symbol)} aria-label={`Edit ${s.symbol}`}>
                      <Pencil /> Edit
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {spec && (
        <EditSymbolSpread key={spec.symbol} spec={spec} positions={symbols.find((r) => r.symbol === spec.symbol)?.openPositions ?? 0} global={global} specs={specs} board={board} view={view} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

const FIELDS = ["standard", "zero", "raw", "min", "max"] as const;
type Field = (typeof FIELDS)[number];

function EditSymbolSpread({
  spec,
  positions,
  global,
  specs,
  board,
  view,
  onClose,
}: {
  spec: SymbolSpec;
  positions: number;
  global: GlobalSpread;
  specs: SymbolSpec[];
  board: Board | undefined;
  view: View;
  onClose: () => void;
}) {
  const save = useMutation(api.admin.spreads.setSymbol);
  const rule0 = global.symbolRules.find((r) => r.symbol === spec.symbol) ?? null;
  const [unit, setUnit] = useState<SpreadUnit>(view.unit);
  const [spreadType, setSpreadType] = useState(spec.spreadType);
  const points0: Record<Field, number | null> = {
    standard: spec.pricing.standard.spreadPoints,
    zero: spec.pricing.zero.spreadPoints,
    raw: spec.pricing.raw.spreadPoints,
    min: spec.minSpreadPoints,
    max: spec.maxSpreadPoints,
  };
  const asText = (p: Record<Field, number | null>, u: SpreadUnit) => Object.fromEntries(FIELDS.map((f) => [f, p[f] === null ? "" : inUnit(p[f], spec, u)])) as Record<Field, string>;
  const [text, setText] = useState(() => asText(points0, view.unit));
  const [form, setForm] = useState(() => formOf(rule0));
  const points = Object.fromEntries(FIELDS.map((f) => [f, parsePoints(text[f], spec, unit)])) as Record<Field, number | null>;
  const label = (f: Field) => (f === "min" ? "Minimum spread" : f === "max" ? "Maximum spread" : `${ACCOUNT_TYPE_INFO[f].name} base spread`);
  const bad = FIELDS.filter((f) => points[f] === null && !(f === "max" && text.max.trim() === ""));
  const rule = ruleOf(form, spec.symbol);
  const next: SymbolSpec = {
    ...spec,
    spreadType,
    pricing: {
      standard: { ...spec.pricing.standard, spreadPoints: points.standard ?? 0 },
      zero: { ...spec.pricing.zero, spreadPoints: points.zero ?? 0 },
      raw: { ...spec.pricing.raw, spreadPoints: points.raw ?? 0 },
    },
    minSpreadPoints: points.min ?? 0,
    maxSpreadPoints: points.max,
  };
  const aboveMax = ACCOUNT_TYPES.find((t) => next.maxSpreadPoints !== null && next.pricing[t].spreadPoints > next.maxSpreadPoints);
  const problem =
    bad.length > 0
      ? `${label(bad[0]!)}: ${unit === "points" ? "a whole number of points" : `pips in steps of ${dec(1).div(pointsPerPip(spec)).toString()}`}.`
      : next.maxSpreadPoints !== null && next.maxSpreadPoints < next.minSpreadPoints
        ? "The maximum must be at least the minimum."
        : aboveMax
          ? `${label(aboveMax)} is above the maximum.`
          : rule === undefined
            ? "Additional spread: enter a number."
            : rule
              ? ruleProblem(rule, next)
              : null;
  const unchanged = spreadType === spec.spreadType && FIELDS.every((f) => points[f] === points0[f]) && rule !== undefined && JSON.stringify(formOf(rule)) === JSON.stringify(formOf(rule0));
  const rulesAfter = { ...global, symbolRules: [...global.symbolRules.filter((r) => r.symbol !== spec.symbol), ...(rule ? [rule] : [])] };
  const switchUnit = (u: SpreadUnit) => {
    // Keeps what can be read; a half-typed value falls back to the saved one.
    setText(asText(Object.fromEntries(FIELDS.map((f) => [f, points[f] ?? (f === "max" && text.max.trim() === "" ? null : points0[f])])) as Record<Field, number | null>, u));
    setUnit(u);
  };
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={`${spec.symbol} spread`}
      description={`For all clients without a group or client spread of their own. 1 pip = ${pointsPerPip(spec)} points.`}
      confirmLabel={`Save ${spec.symbol} spread`}
      disabled={problem !== null || unchanged}
      onConfirm={(reason) =>
        save({
          symbol: spec.symbol,
          spreadType,
          standard: points.standard!,
          zero: points.zero!,
          raw: points.raw!,
          minSpreadPoints: points.min!,
          maxSpreadPoints: points.max,
          rule: rule ?? null,
          reason,
        })
      }
      successMessage={`${spec.symbol} spread saved and live`}
      preview={
        <div className="space-y-2">
          <SpreadPreview before={{ global: globalRulesOf(global) }} after={{ global: globalRulesOf(rulesAfter) }} specs={specs} specsAfter={[next]} board={board} unit={unit} types={ACCOUNT_TYPES} symbols={[spec.symbol]} />
          <OpenPositionsNote count={positions} />
        </div>
      }
    >
      <div className="flex flex-wrap gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="spread-type">Spread type</Label>
          <Select value={spreadType} onValueChange={(v) => setSpreadType(v as typeof spreadType)}>
            <SelectTrigger id="spread-type" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="floating">Floating: market spread + base</SelectItem>
              <SelectItem value="fixed">Fixed: base only</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="spread-unit">Values in</Label>
          <Select value={unit} onValueChange={(v) => switchUnit(v as SpreadUnit)}>
            <SelectTrigger id="spread-unit" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="points">points</SelectItem>
              <SelectItem value="pips">pips</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-5">
        {FIELDS.map((f) => (
          <div key={f} className="space-y-1.5">
            <Label htmlFor={`f-${f}`} className="text-xs">
              {label(f)}
            </Label>
            <Input id={`f-${f}`} className="num" inputMode="decimal" autoComplete="off" value={text[f]} placeholder={f === "max" ? "No maximum" : "0"} onChange={(e) => setText((t) => ({ ...t, [f]: e.target.value }))} aria-invalid={bad.includes(f)} />
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="additional">Additional spread</Label>
        <RuleFields id="additional" label="Additional spread" form={form} onChange={setForm} allowNone />
        {rule === null && global.enabled && global.rule && <p className="text-xs text-muted-foreground">With no change here, the global spread ({describeRule(global.rule)}) applies.</p>}
      </div>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </ActionDialog>
  );
}
