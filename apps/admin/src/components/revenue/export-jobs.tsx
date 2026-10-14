"use client";

import { useMutation, useQuery } from "convex/react";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ChartCard } from "@/components/charts/chart-card";
import { RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, type Doc } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { date, num } from "@/lib/format";
import type { Range } from "@/lib/ranges";

type Kind = Doc<"exports">["kind"];

const KINDS: Array<{ kind: Kind; label: string; body: string; dated: boolean; audit?: boolean }> = [
  { kind: "users", label: "Users", body: "Every account, masked phone, balance, Pro state.", dated: false },
  { kind: "trades", label: "Trades", body: "Closed trades in the period, with P/L (virtual).", dated: true },
  { kind: "ledger", label: "Ledger", body: "Every virtual balance entry in the period.", dated: true },
  { kind: "payments", label: "Payments", body: "Pro orders and payments in the period.", dated: true },
  { kind: "refunds", label: "Refunds", body: "Refunds made in the period.", dated: true },
  { kind: "revenue_daily", label: "Revenue by day", body: "Gross, refunds, net, fees and GST per IST day.", dated: true },
  { kind: "revenue_monthly", label: "Revenue by month", body: "The same, per calendar month.", dated: true },
  { kind: "audit", label: "Audit log", body: "Every admin action in the period.", dated: true, audit: true },
];
const LABEL = Object.fromEntries(KINDS.map((k) => [k.kind, k.label])) as Record<Kind, string>;

/** Large CSV exports: run on the server, saved to Convex storage, downloadable here. */
export function ExportJobs({ range }: { range: Range }) {
  const me = useMe();
  const start = useMutation(api.admin.exports.start);
  const jobs = useQuery(api.admin.exports.mine);
  const [busy, setBusy] = useState<Kind | null>(null);
  const run = async (kind: Kind, dated: boolean) => {
    setBusy(kind);
    try {
      await start({ kind, ...(dated ? { from: range.from, to: range.to } : {}) });
      toast.success(`${LABEL[kind]} export started`, { description: "It appears below when the file is ready. Recorded in the audit log." });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <ChartCard title="CSV exports" description={`Dated exports cover ${range.label.toLowerCase()} (${date(range.from)} – ${date(range.to - 1)}). Phone numbers are always masked.`}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {KINDS.filter((k) => !k.audit || me.can("audit.view")).map((k) => (
          <button
            key={k.kind}
            type="button"
            disabled={busy !== null}
            onClick={() => void run(k.kind, k.dated)}
            className="group flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
          >
            {busy === k.kind ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" /> : <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-primary" />}
            <span>
              <span className="block text-sm font-medium">{k.label}</span>
              <span className="block text-xs text-muted-foreground">{k.body}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-5 space-y-2">
        <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Your recent exports</div>
        {jobs === undefined ? null : jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Exports you start appear here with a download link. Files are kept in Convex storage.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-36 font-medium">{LABEL[j.kind]}</span>
                <span className="text-xs text-muted-foreground">{j.from ? `${date(j.from)} – ${date((j.to ?? j.createdAt) - 1)}` : "All time"}</span>
                <span className="ml-auto flex items-center gap-3">
                  {j.status === "running" && (
                    <span className="flex w-40 items-center gap-2">
                      <Progress value={undefined} className="h-1.5 animate-pulse" />
                      <span className="num text-xs text-muted-foreground">{num(j.rows)}</span>
                    </span>
                  )}
                  {j.status === "failed" && (
                    <Badge variant="danger" title={j.error ?? undefined}>
                      Failed{j.error ? `: ${j.error}` : ""}
                    </Badge>
                  )}
                  {j.status === "done" && <span className="num text-xs text-muted-foreground">{num(j.rows)} rows</span>}
                  <RelativeTime ms={j.createdAt} className="text-xs text-muted-foreground" />
                  {j.status === "done" && j.url && (
                    <Button size="sm" variant="outline" asChild>
                      <a href={j.url} download>
                        <Download /> Download
                      </a>
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ChartCard>
  );
}
