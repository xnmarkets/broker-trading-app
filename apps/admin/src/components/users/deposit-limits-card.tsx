"use client";

import { useMutation, useQuery } from "convex/react";
import { Pencil } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";

type Level = FunctionReturnType<typeof api.admin.limits.platform>;
type Key = keyof Level["defaults"];
type Overrides = Partial<Record<Key, number>>;
type Unit = "usd" | "inr" | "usdt";

/** Every limit, in the order shown. `unit` says how the value is written. */
const ROWS: Array<{ key: Key; label: string; unit: Unit; group: string }> = [
  { key: "upiMinUsd", label: "Minimum deposit", unit: "usd", group: "UPI / bank deposit" },
  { key: "upiMaxInr", label: "Maximum deposit", unit: "inr", group: "UPI / bank deposit" },
  { key: "cryptoMinUsd", label: "Minimum deposit", unit: "usdt", group: "Crypto deposit" },
  { key: "cryptoMaxUsd", label: "Maximum deposit", unit: "usdt", group: "Crypto deposit" },
  { key: "withdrawMinUsd", label: "Minimum withdrawal", unit: "usd", group: "Withdrawal" },
  { key: "withdrawMaxUsd", label: "Maximum withdrawal", unit: "usd", group: "Withdrawal" },
  { key: "standardMinUsd", label: "Standard", unit: "usd", group: "Minimum per deposit into a trading account" },
  { key: "zeroMinUsd", label: "Zero Spread", unit: "usd", group: "Minimum per deposit into a trading account" },
  { key: "rawMinUsd", label: "Raw Spread", unit: "usd", group: "Minimum per deposit into a trading account" },
];

function fmt(v: number | null, unit: Unit) {
  if (v === null) return "No limit";
  if (unit === "inr") return `₹${v.toLocaleString("en-IN")}`;
  if (unit === "usdt") return `${v.toLocaleString("en-US")} USDT`;
  return `$${v.toLocaleString("en-US")}`;
}

/** App-wide limits for all users, on App settings. */
export function AppLimitsCard() {
  const data = useQuery(api.admin.limits.platform);
  const run = useMutation(api.admin.limits.setPlatform);
  const me = useMe();
  if (data === undefined) return <Skeleton className="h-48 w-full" />;
  return (
    <LimitsCard
      data={data}
      title="Deposit & withdrawal limits (all users)"
      subtitle="Apply to every user. Clients with their own limits (set on their user page) keep those. Blank = built-in default."
      defaultLabel="Built-in default"
      blankHint="built-in default"
      dialogDescription="Applies to all users right away. Leave a field blank to use the built-in default. Clients with their own limits keep those."
      canEdit={me.can("settings.manage")}
      onSave={(limits, reason) => run({ limits, reason })}
    />
  );
}

/** This client's own limits, on their user page. They apply to all of the client's wallets. */
export function DepositLimitsCard({ accountId }: { accountId: Id<"accounts"> }) {
  const data = useQuery(api.admin.limits.get, { accountId });
  const run = useMutation(api.admin.limits.set);
  const me = useMe();
  if (data === undefined) return <Skeleton className="mt-6 h-48 w-full" />;
  if (data === null) return null;
  return (
    <div className="mt-6">
      <LimitsCard
        data={data}
        title="Deposit & withdrawal limits"
        subtitle={<>For this client (#{data.clientNumber}) across all their wallets. Blank = the app-wide limit (App settings).</>}
        defaultLabel="App-wide"
        blankHint="app-wide"
        dialogDescription={`Client #${data.clientNumber}. Leave a field blank to use the app-wide limit. Applies to all of this client's wallets right away.`}
        canEdit={me.can("users.limits")}
        onSave={(limits, reason) => run({ accountId, limits, reason })}
      />
    </div>
  );
}

function LimitsCard({
  data,
  title,
  subtitle,
  defaultLabel,
  blankHint,
  dialogDescription,
  canEdit,
  onSave,
}: {
  data: Level;
  title: string;
  subtitle: ReactNode;
  defaultLabel: string;
  blankHint: string;
  dialogDescription: string;
  canEdit: boolean;
  onSave: (limits: Overrides, reason: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const custom = Object.keys(data.overrides).length;
  let lastGroup = "";
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium">
            {title}
            {custom > 0 ? <Badge variant="outline">{custom} custom</Badge> : <Badge variant="muted">Defaults</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        {canEdit && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> Edit limits
          </Button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2 text-left font-normal">Limit</th>
              <th className="px-4 py-2 text-right font-normal">{defaultLabel}</th>
              <th className="px-4 py-2 text-right font-normal">In effect</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => {
              const head = r.group !== lastGroup;
              lastGroup = r.group;
              const isCustom = data.overrides[r.key] !== undefined;
              return [
                head ? (
                  <tr key={`${r.key}-g`} className="bg-muted/30">
                    <td colSpan={3} className="px-4 py-1.5 text-xs font-medium text-muted-foreground">
                      {r.group}
                    </td>
                  </tr>
                ) : null,
                <tr key={r.key} className="border-b last:border-0">
                  <td className="px-4 py-2">{r.label}</td>
                  <td className="num px-4 py-2 text-right text-muted-foreground">{fmt(data.defaults[r.key], r.unit)}</td>
                  <td className="num px-4 py-2 text-right">
                    {fmt(data.effective[r.key], r.unit)}
                    {isCustom && (
                      <Badge variant="outline" className="ml-2">
                        custom
                      </Badge>
                    )}
                  </td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
      {editing && <EditLimitsDialog data={data} description={dialogDescription} blankHint={blankHint} onSave={onSave} onClose={() => setEditing(false)} />}
    </Card>
  );
}

const NUM_RE = /^\d+(\.\d{1,2})?$/;

function EditLimitsDialog({
  data,
  description,
  blankHint,
  onSave,
  onClose,
}: {
  data: Level;
  description: string;
  blankHint: string;
  onSave: (limits: Overrides, reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [vals, setVals] = useState<Record<Key, string>>(
    () => Object.fromEntries(ROWS.map((r) => [r.key, data.overrides[r.key] !== undefined ? String(data.overrides[r.key]) : ""])) as Record<Key, string>,
  );
  const bad = ROWS.filter((r) => vals[r.key].trim() !== "" && !NUM_RE.test(vals[r.key].trim()));
  const limits = Object.fromEntries(ROWS.filter((r) => vals[r.key].trim() !== "").map((r) => [r.key, Number(vals[r.key].trim())])) as Overrides;
  const changed = ROWS.filter((r) => limits[r.key] !== data.overrides[r.key]);
  const unitLabel = (u: Unit) => (u === "inr" ? "₹" : u === "usdt" ? "USDT" : "$");
  const upiMin = limits.upiMinUsd ?? data.defaults.upiMinUsd;
  const upiMinInr = upiMin !== null ? Math.ceil(upiMin * Number(data.inrPerUsd) - 1e-9) : null;
  let lastGroup = "";
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Edit deposit & withdrawal limits"
      description={description}
      confirmLabel="Save limits"
      disabled={bad.length > 0 || changed.length === 0}
      preview={
        changed.length === 0 ? (
          <>No changes yet.</>
        ) : (
          <ul className="space-y-0.5">
            {changed.map((r) => (
              <li key={r.key}>
                {r.group} · {r.label}: {fmt(data.effective[r.key], r.unit)} → {fmt(limits[r.key] ?? data.defaults[r.key], r.unit)}
                {limits[r.key] === undefined ? ` (${blankHint})` : ""}
              </li>
            ))}
          </ul>
        )
      }
      onConfirm={(reason) => onSave(limits, reason)}
      successMessage="Limits saved"
    >
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {ROWS.map((r) => {
          const head = r.group !== lastGroup;
          lastGroup = r.group;
          return [
            head ? (
              <div key={`${r.key}-g`} className="pt-2 text-xs font-medium text-muted-foreground sm:col-span-2">
                {r.group}
              </div>
            ) : null,
            <div key={r.key} className="space-y-1">
              <Label htmlFor={`lim-${r.key}`}>
                {r.label} ({unitLabel(r.unit)})
              </Label>
              <Input
                id={`lim-${r.key}`}
                className="num"
                inputMode="decimal"
                value={vals[r.key]}
                placeholder={`${blankHint[0]!.toUpperCase()}${blankHint.slice(1)}: ${fmt(data.defaults[r.key], r.unit)}`}
                onChange={(e) => setVals((s) => ({ ...s, [r.key]: e.target.value.replace(r.unit === "inr" ? /[^\d]/g : /[^\d.]/g, "") }))}
                aria-invalid={bad.includes(r)}
              />
              {r.key === "upiMinUsd" && upiMinInr !== null && (
                <p className="text-xs text-muted-foreground">
                  ≈ ₹{upiMinInr.toLocaleString("en-IN")} at ₹{data.inrPerUsd} = $1
                </p>
              )}
            </div>,
          ];
        })}
      </div>
    </ActionDialog>
  );
}
