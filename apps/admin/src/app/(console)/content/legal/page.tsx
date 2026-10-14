"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { FileCheck2, History, Lock, Upload } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { Markdown } from "@/components/common/markdown";
import { PageHeader } from "@/components/common/page-header";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useTableExport } from "@/hooks/use-export";
import { api, type Doc, type FunctionReturnType } from "@/lib/convex";
import { dateTime, num } from "@/lib/format";

type DocType = Doc<"legalDocs">["type"];
type Overview = FunctionReturnType<typeof api.admin.content.legalOverview>[number];
const TYPES = ["terms", "privacy", "refund", "simulator_notice"] as const;
const LABEL: Record<DocType, string> = { terms: "Terms of use", privacy: "Privacy policy", refund: "Refund policy", simulator_notice: "Practice-trading notice" };

export default function LegalPage() {
  const [type, setType] = useQueryState("doc", parseAsStringLiteral(TYPES).withDefault("terms"));
  const docs = useQuery(api.admin.content.legalOverview);
  const doc = docs?.find((d) => d.type === type);
  return (
    <>
      <PageHeader title="Legal documents" description="What the app shows in Settings and at sign-up. Publishing creates a new version; older versions stay in the history." />
      <Tabs value={type} onValueChange={(v) => void setType(v as DocType)} className="mb-4">
        <TabsList>
          {TYPES.map((t) => (
            <TabsTrigger key={t} value={t}>
              {LABEL[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {!doc ? <Skeleton className="h-[560px]" /> : <Editor key={`${doc.type}:${doc.version}`} doc={doc} />}
      {type === "terms" && doc && <Acceptances current={doc.version} />}
    </>
  );
}

function Editor({ doc }: { doc: Overview }) {
  const me = useMe();
  const publish = useMutation(api.admin.content.publishLegal);
  const canEdit = me.can("settings.manage");
  const [title, setTitle] = useState(doc.title);
  const [body, setBody] = useState(doc.bodyMarkdown);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const dirty = title !== doc.title || body !== doc.bodyMarkdown;

  // Warn before leaving with unpublished edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={80} className="h-9 max-w-sm font-medium" aria-label="Document title" />
        <span className="text-xs text-muted-foreground">
          {doc.publishedAt ? (
            <>
              v{doc.version} · published {dateTime(doc.publishedAt)}
            </>
          ) : (
            "Built-in text, never published"
          )}
        </span>
        {dirty && <Badge variant="warning">Unpublished changes</Badge>}
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
            <History /> Versions ({doc.versions.length})
          </Button>
          {canEdit && (
            <>
              {dirty && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTitle(doc.title);
                    setBody(doc.bodyMarkdown);
                  }}
                >
                  Discard
                </Button>
              )}
              <Button size="sm" disabled={!dirty} onClick={() => setConfirm(true)}>
                <Upload /> Publish v{doc.version + 1}
              </Button>
            </>
          )}
        </div>
      </div>
      {doc.type === "simulator_notice" && (
        <div className="flex items-start gap-2 border-b bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          This notice is required (development agreement, Schedule C) and always shows on the welcome screen and in Settings. You can reword it, but it must say balances are virtual and have no monetary value.
        </div>
      )}
      <ResizablePanelGroup orientation="horizontal" className="min-h-[520px]">
        <ResizablePanel defaultSize="50%" minSize="25%">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={!canEdit}
            className="h-full min-h-[520px] resize-none rounded-none border-0 font-mono text-[13px] leading-relaxed shadow-none focus-visible:ring-0"
            aria-label="Markdown"
            spellCheck
          />
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="50%" minSize="25%">
          <div className="h-full max-h-[70vh] overflow-y-auto p-5">
            <div className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">Preview</div>
            <h1 className="mb-3 text-xl font-semibold tracking-tight">{title}</h1>
            <Markdown>{body}</Markdown>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>

      <ActionDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Publish ${LABEL[doc.type]} v${doc.version + 1}`}
        requireReason={false}
        confirmLabel="Publish"
        destructive={doc.type === "terms"}
        preview={
          doc.type === "terms" ? (
            <>Every user is asked to accept the new terms the next time they open the app. Acceptances are recorded per version.</>
          ) : (
            <>The app shows the new text immediately. Users aren&apos;t asked to accept it again.</>
          )
        }
        successMessage={(v) => `Published v${String(v)}`}
        onConfirm={() => publish({ type: doc.type, title, bodyMarkdown: body, ...(note.trim() ? { changeNote: note.trim() } : {}) })}
      >
        <div className="space-y-1.5">
          <Label htmlFor="legal-note">What changed (shown in version history)</Label>
          <Input id="legal-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Added the refund window for Pro" />
        </div>
      </ActionDialog>

      <Versions
        doc={doc}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onLoad={
          canEdit
            ? (t, b) => {
                setTitle(t);
                setBody(b);
                setHistoryOpen(false);
                toast.info("Loaded into the editor", { description: "Publish to make it the current version." });
              }
            : undefined
        }
      />
    </Card>
  );
}

function Versions({ doc, open, onOpenChange, onLoad }: { doc: Overview; open: boolean; onOpenChange: (o: boolean) => void; onLoad?: (title: string, body: string) => void }) {
  const [selected, setSelected] = useState<number | null>(null);
  const v = useQuery(api.admin.content.legalVersion, open && selected !== null ? { type: doc.type, version: selected } : "skip");
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) setSelected(null);
        onOpenChange(o);
      }}
    >
      <SheetContent className="w-full sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{LABEL[doc.type]}: versions</SheetTitle>
          <SheetDescription>Every published version. Open one to read it or load it back into the editor.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-6">
          {doc.versions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing published yet: the app shows the built-in text.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {doc.versions.map((ver) => (
                <li key={ver.version}>
                  <button type="button" onClick={() => setSelected(ver.version)} className={`flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-muted/50 ${selected === ver.version ? "bg-primary/5" : ""}`}>
                    <Badge variant={ver.version === doc.version ? "success" : "outline"}>v{ver.version}</Badge>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{ver.changeNote ?? ver.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {dateTime(ver.publishedAt)} · {ver.publishedBy ?? "system"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selected !== null && (
            <Card className="gap-3">
              <CardHeader className="flex flex-row items-center justify-between pb-0">
                <CardTitle className="text-sm">v{selected}</CardTitle>
                {onLoad && v && (
                  <Button size="sm" variant="outline" onClick={() => onLoad(v.title, v.bodyMarkdown)}>
                    Load into editor
                  </Button>
                )}
              </CardHeader>
              <CardContent>{v === undefined ? <Skeleton className="h-40" /> : v === null ? <p className="text-sm text-muted-foreground">Version not found.</p> : <Markdown>{v.bodyMarkdown}</Markdown>}</CardContent>
            </Card>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

type Acc = FunctionReturnType<typeof api.admin.content.acceptances>["page"][number];

function Acceptances({ current }: { current: number }) {
  const counts = useQuery(api.admin.content.acceptanceCounts);
  const [version, setVersion] = useState(current);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.content.acceptances, { version }, { initialNumItems: 50 });
  const onExport = useTableExport<Acc>("terms_acceptances", ["account", "phone_masked", "version", "accepted_at"], (a) => [a.accountNumber, a.phone, a.version, dateTime(a.acceptedAt)]);
  const columns = useMemo<ColumnDef<Acc, unknown>[]>(
    () => [
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "version", header: "Version", accessorKey: "version", cell: ({ row }) => <span className="num">v{row.original.version}</span> },
      { id: "at", header: "Accepted", accessorKey: "acceptedAt", cell: ({ row }) => <DateTime ms={row.original.acceptedAt} /> },
    ],
    [],
  );
  return (
    <Card className="mt-6 gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <FileCheck2 className="size-4" /> Acceptance report
          </CardTitle>
          <CardDescription>Who accepted which version of the terms, and when.</CardDescription>
        </div>
        <Select value={String(version)} onValueChange={(v) => setVersion(Number(v))}>
          <SelectTrigger size="sm" className="w-56" aria-label="Terms version">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(counts ?? [{ version: current, count: 0, capped: false }]).map((c) => (
              <SelectItem key={c.version} value={String(c.version)}>
                v{c.version}
                {c.version === current ? " (current)" : ""} · {num(c.count)}
                {c.capped ? "+" : ""} accepted
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent>
        <DataTable<Acc>
          id="acceptances"
          columns={columns}
          data={results}
          paging={{ status, loadMore }}
          getRowId={(a) => `${a.accountId}:${a.version}`}
          rowHref={(a) => `/users/${a.accountId}`}
          onExport={onExport}
          savedViews={false}
          empty={{ icon: FileCheck2, title: `Nobody has accepted v${version} yet`, body: "Users accept the current terms at sign-up, and again whenever a new version is published." }}
        />
      </CardContent>
    </Card>
  );
}
