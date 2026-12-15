"use client";

import { describeRule, rulesProblem, type SymbolSpec } from "@protrade/shared";
import { useMutation } from "convex/react";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Board } from "@/hooks/use-board";
import { api } from "@/lib/convex";
import { EffectiveTable } from "./effective-table";
import { globalRulesOf, type GlobalSpread, type SymbolRow, type View } from "./lib";
import { RuleFields, formOf, ruleOf } from "./rule-fields";
import { OpenPositionsNote, SpreadPreview } from "./spread-table";

export function GlobalTab({ global, symbols, specs, board, view }: { global: GlobalSpread; symbols: SymbolRow[]; specs: SymbolSpec[]; board: Board | undefined; view: View }) {
  const me = useMe();
  const [editing, setEditing] = useState<{ enabled: boolean } | null>(null);
  const canEdit = me.can("spreads.manage");
  return (
    <div className="space-y-6">
      <Card className="gap-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium">
              Global spread {!global.enabled ? <Badge variant="muted">Off</Badge> : global.rule ? <Badge variant="success">On</Badge> : <Badge variant="outline">On, no spread set</Badge>}
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              The default for every client and symbol without a setting of its own. Switching it off removes only this default; spreads set for a symbol, group or client keep working.
            </p>
          </div>
          {canEdit && (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <Switch id="global-on" checked={global.enabled} onCheckedChange={(enabled) => setEditing({ enabled })} />
                <Label htmlFor="global-on">Global control</Label>
              </div>
              <Button variant="outline" size="sm" onClick={() => setEditing({ enabled: global.enabled })}>
                <Pencil /> Edit
              </Button>
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="All symbols" value={describeRule(global.rule)} />
          <Stat label="Symbols with their own" value={String(global.symbolRules.length)} />
          <Stat label="Groups / clients set" value={`${global.groups} / ${global.clients}`} />
          <div>
            <dt className="text-xs text-muted-foreground">Last change</dt>
            <dd className="text-sm font-medium">
              <RelativeTime ms={global.updatedAt} />
            </dd>
          </div>
        </dl>
      </Card>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">In effect now for clients without their own setting</h2>
        <EffectiveTable view={view} />
      </section>
      {editing && <EditGlobal enabled={editing.enabled} global={global} symbols={symbols} specs={specs} board={board} view={view} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="num text-sm font-medium">{value}</dd>
    </div>
  );
}

function EditGlobal({
  enabled: initial,
  global,
  symbols,
  specs,
  board,
  view,
  onClose,
}: {
  enabled: boolean;
  global: GlobalSpread;
  symbols: SymbolRow[];
  specs: SymbolSpec[];
  board: Board | undefined;
  view: View;
  onClose: () => void;
}) {
  const save = useMutation(api.admin.spreads.setGlobal);
  const [enabled, setEnabled] = useState(initial);
  const [form, setForm] = useState(() => formOf(global.rule));
  const rule = ruleOf(form, null);
  const next = { enabled, rule: rule ?? null, symbolRules: global.symbolRules };
  const unchanged = enabled === global.enabled && JSON.stringify(formOf(next.rule)) === JSON.stringify(formOf(global.rule));
  // Switching off is always allowed; the saved value is checked again when it's switched back on.
  const onlyOff = !enabled && JSON.stringify(formOf(next.rule)) === JSON.stringify(formOf(global.rule));
  const problem = rule === undefined ? "Enter a number." : rule && !onlyOff ? rulesProblem([rule], specs) : null;
  const own = new Set(global.symbolRules.map((r) => r.symbol));
  const affected = symbols.filter((s) => !own.has(s.symbol));
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Global spread"
      description="For all clients and all symbols, on Standard, Zero and Raw accounts. A symbol, group or client with its own spread isn’t changed by it."
      confirmLabel="Save global spread"
      disabled={problem !== null || unchanged}
      onConfirm={(reason) => save({ enabled, rule: next.rule, reason })}
      successMessage="Global spread saved and live"
      preview={
        <div className="space-y-2">
          <SpreadPreview before={{ global: globalRulesOf(global) }} after={{ global: globalRulesOf(next) }} specs={specs} board={board} unit={view.unit} types={[view.type]} symbols={affected.map((s) => s.symbol)} />
          <OpenPositionsNote count={affected.reduce((n, s) => n + s.openPositions, 0)} />
        </div>
      }
    >
      <div className="flex items-center gap-2">
        <Switch id="dialog-global-on" checked={enabled} onCheckedChange={setEnabled} />
        <Label htmlFor="dialog-global-on">Global control {enabled ? "on" : "off"}</Label>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="global-value">Spread for all symbols</Label>
        <RuleFields id="global-value" label="Global spread" form={form} onChange={setForm} allowNone />
        <p className="text-xs text-muted-foreground">
          Increase and decrease change the floating base spread. Fixed replaces it: clients get that spread whatever the market does. In pips, each symbol converts with its own digits.
        </p>
        {problem && <p className="text-sm text-destructive">{problem}</p>}
      </div>
    </ActionDialog>
  );
}
