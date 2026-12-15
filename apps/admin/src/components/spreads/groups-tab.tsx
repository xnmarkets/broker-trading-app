"use client";

import { describeRule, type SymbolSpec } from "@protrade/shared";
import { useMutation } from "convex/react";
import { Pencil, Plus, Trash2, UsersRound } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { EmptyState } from "@/components/common/states";
import { RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Board } from "@/hooks/use-board";
import { api } from "@/lib/convex";
import { globalRulesOf, type GlobalSpread, type Group, type View } from "./lib";
import { RulesEditor, emptyRule, readRows, rowsOf, type RuleRow } from "./rule-fields";
import { OpenPositionsNote, SpreadPreview } from "./spread-table";

export function GroupsTab({
  global,
  groups,
  specs,
  board,
  view,
  onShowClients,
}: {
  global: GlobalSpread;
  groups: Group[];
  specs: SymbolSpec[];
  board: Board | undefined;
  view: View;
  onShowClients: (g: Group) => void;
}) {
  const me = useMe();
  const canEdit = me.can("spreads.manage");
  const remove = useMutation(api.admin.spreads.deleteGroup);
  const [editing, setEditing] = useState<Group | "new" | null>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">Give several clients the same spread, e.g. VIP or partners. A group’s spread replaces the global one for its clients. Add clients on the Clients tab.</p>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> New group
          </Button>
        )}
      </div>
      {groups.length === 0 ? (
        <EmptyState icon={UsersRound} title="No groups yet" body="Groups you create appear here with their spreads and how many clients they have." />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Group</TableHead>
                <TableHead>Spreads</TableHead>
                <TableHead className="text-right">Clients</TableHead>
                <TableHead>Changed</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g) => (
                <TableRow key={g.id} data-group={g.name}>
                  <TableCell className="font-medium">{g.name}</TableCell>
                  <TableCell>
                    {g.rules.length === 0 ? (
                      <span className="text-muted-foreground">None: its clients get the global spread</span>
                    ) : (
                      g.rules.map((r) => (
                        <div key={r.symbol ?? "*"} className="text-sm">
                          <span className="text-muted-foreground">{r.symbol ?? "All symbols"}</span> <span className="num">{describeRule(r)}</span>
                        </div>
                      ))
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="link" size="sm" className="num" onClick={() => onShowClients(g)} aria-label={`Show clients in ${g.name}`}>
                      {g.clients >= 1000 ? "1,000+" : g.clients}
                    </Button>
                  </TableCell>
                  <TableCell>
                    <RelativeTime ms={g.updatedAt} className="text-xs text-muted-foreground" />
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {canEdit && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(g)} aria-label={`Edit ${g.name}`}>
                          <Pencil /> Edit
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(g)} aria-label={`Delete ${g.name}`}>
                          <Trash2 /> Delete
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && <EditGroup group={editing === "new" ? null : editing} global={global} specs={specs} board={board} view={view} onClose={() => setEditing(null)} />}
      {deleting && (
        <ActionDialog
          open
          destructive
          onOpenChange={(o) => !o && setDeleting(null)}
          title={`Delete ${deleting.name}`}
          confirmLabel="Delete group"
          disabled={deleting.clients > 0}
          preview={deleting.clients > 0 ? `It still has ${deleting.clients} client${deleting.clients === 1 ? "" : "s"}. Move them to another group, or to none, first.` : "The group is empty, so no client’s spread changes. A deleted group can’t be restored."}
          onConfirm={(reason) => remove({ groupId: deleting.id, reason })}
          successMessage={`${deleting.name} deleted`}
        />
      )}
    </div>
  );
}

function EditGroup({ group, global, specs, board, view, onClose }: { group: Group | null; global: GlobalSpread; specs: SymbolSpec[]; board: Board | undefined; view: View; onClose: () => void }) {
  const save = useMutation(api.admin.spreads.saveGroup);
  const [name, setName] = useState(group?.name ?? "");
  const [rows, setRows] = useState<RuleRow[]>(() => (group ? rowsOf(group.rules) : [{ symbol: null, form: emptyRule }]));
  const { rules, problem } = readRows(rows, specs);
  const clean = name.trim().replace(/\s+/g, " ");
  const nameOk = clean.length >= 2 && clean.length <= 40;
  const unchanged = group !== null && clean === group.name && JSON.stringify(rowsOf(rules)) === JSON.stringify(rowsOf(group.rules));
  const g = globalRulesOf(global);
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={group ? `Edit ${group.name}` : "New client group"}
      description="A client’s own spread still comes first. Symbols not listed here stay on the global spread."
      confirmLabel={group ? "Save group" : "Create group"}
      disabled={!nameOk || problem !== null || unchanged}
      onConfirm={(reason) => save({ groupId: group?.id ?? null, name: clean, rules, reason })}
      successMessage={group ? "Group saved and live for its clients" : "Group created. Add clients on the Clients tab."}
      preview={
        <div className="space-y-2">
          <SpreadPreview before={{ group: group?.rules ?? [], global: g }} after={{ group: rules, global: g }} specs={specs} board={board} unit={view.unit} types={[view.type]} />
          {group && <OpenPositionsNote />}
        </div>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="group-name">Name</Label>
        <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. VIP" className="max-w-xs" autoComplete="off" />
      </div>
      <RulesEditor rows={rows} onChange={setRows} specs={specs} />
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </ActionDialog>
  );
}
