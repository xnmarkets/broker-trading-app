"use client";

import { useMutation, usePaginatedQuery } from "convex/react";
import { History, RotateCcw } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { CopyId } from "@/components/common/copy-id";
import { EmptyState } from "@/components/common/states";
import { DateTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/convex";
import { changedFields, type Change } from "./lib";
import { OpenPositionsNote } from "./spread-table";

const SCOPES = { global: "Global", symbol: "Symbol", group: "Group", client: "Client" } as const;
type Scope = keyof typeof SCOPES;

export function HistoryTab() {
  const me = useMe();
  const [scope, setScope] = useState<Scope | "all">("all");
  const [restoring, setRestoring] = useState<Change | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.spreads.history, scope === "all" ? {} : { scope }, { initialNumItems: 50 });
  const restore = useMutation(api.admin.spreads.restore);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">Every spread change, who made it, and the old and new values. Restore puts a setting back to how it was before that change, and is recorded as a change itself.</p>
        <Select value={scope} onValueChange={(v) => setScope(v as Scope | "all")}>
          <SelectTrigger className="w-40" aria-label="Level">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All levels</SelectItem>
            {Object.entries(SCOPES).map(([k, l]) => (
              <SelectItem key={k} value={k}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {status === "LoadingFirstPage" ? (
        <Skeleton className="h-64 w-full" />
      ) : results.length === 0 ? (
        <EmptyState icon={History} title="No spread changes yet" body="Changes made here or in Markets & risk are listed with their old and new values." />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Admin</TableHead>
                <TableHead>Setting</TableHead>
                <TableHead>Old → new</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((c) => (
                <TableRow key={c.id} className="align-top" data-scope={c.scope}>
                  <TableCell>
                    <DateTime ms={c.at} />
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{c.adminEmail}</div>
                    <CopyId value={c.adminId} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 font-medium">
                      <Badge variant="outline">{SCOPES[c.scope]}</Badge> {c.label}
                    </div>
                    <div className="text-xs text-muted-foreground">{c.before === null ? "Created" : c.after === null ? "Deleted" : c.restored ? "Restored" : "Changed"}</div>
                  </TableCell>
                  <TableCell>
                    <Diff change={c} />
                  </TableCell>
                  <TableCell className="max-w-56 text-xs whitespace-normal text-muted-foreground">{c.reason}</TableCell>
                  <TableCell className="text-right">
                    {me.can("spreads.manage") && c.before && c.after && (
                      <Button size="sm" variant="ghost" onClick={() => setRestoring(c)}>
                        <RotateCcw /> Restore
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {status === "CanLoadMore" && (
        <Button variant="outline" size="sm" onClick={() => loadMore(50)}>
          Load more
        </Button>
      )}
      {restoring && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setRestoring(null)}
          title={`Restore ${restoring.label}`}
          description="Puts back all spread settings this entry shows as old. Later changes to the same setting are undone too."
          confirmLabel="Restore old values"
          onConfirm={(reason) => restore({ changeId: restoring.id, reason })}
          successMessage={`${restoring.label} restored and live`}
          preview={
            <div className="space-y-2">
              <Diff change={{ before: restoring.after, after: restoring.before }} />
              <OpenPositionsNote />
            </div>
          }
        />
      )}
    </div>
  );
}

function Diff({ change }: { change: Pick<Change, "before" | "after"> }) {
  return (
    <ul className="space-y-0.5 text-sm">
      {changedFields(change.before, change.after).map((f) => (
        <li key={f.field}>
          <span className="text-muted-foreground">{f.field}:</span> <span className="num">{f.from}</span> → <span className="num font-medium">{f.to}</span>
        </li>
      ))}
    </ul>
  );
}
