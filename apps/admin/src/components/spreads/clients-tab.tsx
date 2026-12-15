"use client";

import { ACCOUNT_TYPE_INFO, type SymbolSpec } from "@protrade/shared";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ArrowLeft, Pencil, RotateCcw, UserRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { ClientPicker } from "@/components/common/client-picker";
import { EmptyState, ErrorState } from "@/components/common/states";
import { RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Board } from "@/hooks/use-board";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { EffectiveTable } from "./effective-table";
import { globalRulesOf, rulesText, type GlobalSpread, type Group, type View } from "./lib";
import { RulesEditor, readRows, rowsOf, type RuleRow } from "./rule-fields";
import { OpenPositionsNote, SpreadPreview } from "./spread-table";

type Client = NonNullable<FunctionReturnType<typeof api.admin.spreads.client>>;
const NONE = "none";

export function ClientsTab({
  global,
  groups,
  specs,
  board,
  view,
  clientId,
  onClient,
  groupId,
  onGroup,
}: {
  global: GlobalSpread;
  groups: Group[];
  specs: SymbolSpec[];
  board: Board | undefined;
  view: View;
  clientId: string | null;
  onClient: (id: string | null) => void;
  groupId: string | null;
  onGroup: (id: string | null) => void;
}) {
  if (clientId) return <ClientPanel accountId={clientId as Id<"accounts">} global={global} groups={groups} specs={specs} board={board} view={view} onBack={() => onClient(null)} />;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="max-w-3xl text-sm text-muted-foreground">Find a client to see the spread they get, put them in a group, or give them their own. It covers all of the client’s accounts, demo included.</p>
        <ClientPicker onPick={onClient} />
      </div>
      <ClientList groups={groups} groupId={groupId} onGroup={onGroup} onClient={onClient} />
    </div>
  );
}

function ClientList({ groups, groupId, onGroup, onClient }: { groups: Group[]; groupId: string | null; onGroup: (id: string | null) => void; onClient: (id: string) => void }) {
  const group = groups.find((g) => g.id === groupId);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.spreads.clients, group ? { groupId: group.id } : {}, { initialNumItems: 50 });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Clients with a group or their own spread</h2>
        {groups.length > 0 && (
          <Select value={group?.id ?? "all"} onValueChange={(v) => onGroup(v === "all" ? null : v)}>
            <SelectTrigger className="w-48" aria-label="Filter by group">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All groups</SelectItem>
              {groups.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {status === "LoadingFirstPage" ? (
        <Skeleton className="h-40 w-full" />
      ) : results.length === 0 ? (
        <EmptyState icon={UserRound} title={group ? `No clients in ${group.name}` : "Every client is on the global spread"} body="Clients you set a group or a spread for appear here." />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>Own spread</TableHead>
                <TableHead>Changed</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((c) => (
                <TableRow key={c.accountId}>
                  <TableCell className="font-medium">
                    <span className="num">#{c.number}</span> {c.name && <span className="font-normal text-muted-foreground">{c.name}</span>}
                  </TableCell>
                  <TableCell>{c.groupName ?? <span className="text-muted-foreground">None</span>}</TableCell>
                  <TableCell>{c.rules.length ? rulesText(c.rules) : <span className="text-muted-foreground">None</span>}</TableCell>
                  <TableCell>
                    <RelativeTime ms={c.updatedAt} className="text-xs text-muted-foreground" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => onClient(c.accountId)} aria-label={`Open client ${c.number}`}>
                      Open
                    </Button>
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
    </section>
  );
}

function ClientPanel({ accountId, global, groups, specs, board, view, onBack }: { accountId: Id<"accounts">; global: GlobalSpread; groups: Group[]; specs: SymbolSpec[]; board: Board | undefined; view: View; onBack: () => void }) {
  const me = useMe();
  const canEdit = me.can("spreads.manage");
  const client = useQuery(api.admin.spreads.client, { accountId });
  const save = useMutation(api.admin.spreads.setClient);
  const [action, setAction] = useState<"edit" | "remove" | null>(null);
  const back = (
    <Button variant="ghost" size="sm" onClick={onBack}>
      <ArrowLeft /> All clients
    </Button>
  );
  if (client === undefined) return <Skeleton className="h-96 w-full" />;
  if (client === null) return <ErrorState title="Client not found" body="This account no longer exists." action={back} />;
  const open = client.wallets.reduce((n, w) => n + w.openPositions, 0);
  const group = groups.find((g) => g.id === client.groupId);
  const g = globalRulesOf(global);
  return (
    <div className="space-y-4">
      {back}
      <Card className="gap-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Link href={`/users/${client.accountId}`} className="text-base font-semibold underline-offset-4 hover:underline">
              <span className="num">#{client.number}</span> {client.name}
            </Link>
            <div className="flex flex-wrap gap-1.5">
              {client.wallets.map((w) => (
                <Badge key={w.id} variant="outline" className="num">
                  #{w.number} {ACCOUNT_TYPE_INFO[w.accountType].name}
                  {w.demo ? ", demo" : ""}
                </Badge>
              ))}
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {client.rules.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => setAction("remove")}>
                  <RotateCcw /> Remove own spread
                </Button>
              )}
              <Button size="sm" onClick={() => setAction("edit")}>
                <Pencil /> Edit spread
              </Button>
            </div>
          )}
        </div>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Own spread</dt>
            <dd className="text-sm font-medium">{client.rules.length ? rulesText(client.rules) : "None"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Group</dt>
            <dd className="text-sm font-medium">{client.groupName ?? "None"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Open positions</dt>
            <dd className="num text-sm font-medium">{open}</dd>
          </div>
        </dl>
      </Card>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">In effect now for this client, on a {ACCOUNT_TYPE_INFO[view.type].name} account</h2>
        <EffectiveTable accountId={accountId} view={view} />
      </section>
      {action === "edit" && <EditClient client={client} global={global} groups={groups} specs={specs} board={board} view={view} openPositions={open} onClose={() => setAction(null)} />}
      {action === "remove" && (
        <ActionDialog
          open
          wide
          onOpenChange={(o) => !o && setAction(null)}
          title={`Remove #${client.number}’s own spread`}
          description={`The client goes back to ${client.groupName ? `the ${client.groupName} group’s spread` : "the global spread"}.`}
          confirmLabel="Remove own spread"
          onConfirm={(reason) => save({ accountId: client.accountId, rules: [], reason })}
          successMessage="Own spread removed. The inherited spread is live."
          preview={
            <div className="space-y-2">
              <SpreadPreview before={{ client: client.rules, group: group?.rules ?? [], global: g }} after={{ group: group?.rules ?? [], global: g }} specs={specs} board={board} unit={view.unit} types={[view.type]} />
              <OpenPositionsNote count={open} />
            </div>
          }
        />
      )}
    </div>
  );
}

function EditClient({
  client,
  global,
  groups,
  specs,
  board,
  view,
  openPositions,
  onClose,
}: {
  client: Client;
  global: GlobalSpread;
  groups: Group[];
  specs: SymbolSpec[];
  board: Board | undefined;
  view: View;
  openPositions: number;
  onClose: () => void;
}) {
  const save = useMutation(api.admin.spreads.setClient);
  const [groupId, setGroupId] = useState<string>(client.groupId ?? NONE);
  const [rows, setRows] = useState<RuleRow[]>(() => rowsOf(client.rules));
  const { rules, problem } = readRows(rows, specs);
  const rulesSame = JSON.stringify(rowsOf(rules)) === JSON.stringify(rowsOf(client.rules));
  const unchanged = groupId === (client.groupId ?? NONE) && rulesSame;
  const g = globalRulesOf(global);
  const rulesIn = (id: string) => groups.find((x) => x.id === id)?.rules ?? [];
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={`Spread for client #${client.number}`}
      description="The client’s own spread comes first, then their group’s, then the global one. It covers all their accounts."
      confirmLabel="Save client spread"
      disabled={(problem !== null && !rulesSame) || unchanged}
      onConfirm={(reason) => save({ accountId: client.accountId, groupId: groupId === NONE ? null : (groupId as Id<"spreadGroups">), ...(rulesSame ? {} : { rules }), reason })}
      successMessage={`Spread saved and live for #${client.number}`}
      preview={
        <div className="space-y-2">
          <SpreadPreview before={{ client: client.rules, group: rulesIn(client.groupId ?? NONE), global: g }} after={{ client: rules, group: rulesIn(groupId), global: g }} specs={specs} board={board} unit={view.unit} types={[view.type]} />
          <OpenPositionsNote count={openPositions} />
        </div>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="client-group">Group</Label>
        <Select value={groupId} onValueChange={setGroupId}>
          <SelectTrigger id="client-group" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No group</SelectItem>
            {groups.map((x) => (
              <SelectItem key={x.id} value={x.id}>
                {x.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <RulesEditor rows={rows} onChange={setRows} specs={specs} />
      {problem && !rulesSame && <p className="text-sm text-destructive">{problem}</p>}
    </ActionDialog>
  );
}
