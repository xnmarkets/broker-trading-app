"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useAction, usePaginatedQuery, useQuery } from "convex/react";
import { Loader2, RotateCw, Webhook } from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyId } from "@/components/common/copy-id";
import { PageHeader } from "@/components/common/page-header";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { FilterSelect } from "@/components/data-table/filters";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { dateTime } from "@/lib/format";
import { errorMessage } from "@/lib/errors";

type Row = FunctionReturnType<typeof api.admin.payments.webhooks>["page"][number];

export default function WebhooksPage() {
  const [f, setF] = useQueryStates({ sig: parseAsStringLiteral(["invalid"] as const), event: parseAsString });
  const { results, status, loadMore } = usePaginatedQuery(api.admin.payments.webhooks, f.sig ? { invalidOnly: true } : {}, { initialNumItems: 50 });
  const [open, setOpen] = useState<Row | null>(null);
  const onExport = useTableExport<Row>("webhooks", ["received", "event", "signature_valid", "order", "payment", "refund", "result", "replays"], (h) => [dateTime(h.at), h.event, h.signatureValid ? "yes" : "no", h.orderId, h.paymentId, h.refundId, h.result, h.replays]);
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { id: "at", header: "Received", accessorKey: "at", cell: ({ row }) => <DateTime ms={row.original.at} /> },
      { id: "event", header: "Event", accessorKey: "event", cell: ({ row }) => <span className="font-mono text-xs">{row.original.event}</span> },
      { id: "sig", header: "Signature", accessorKey: "signatureValid", cell: ({ row }) => (row.original.signatureValid ? <Badge variant="success">valid</Badge> : <Badge variant="danger">invalid</Badge>) },
      { id: "ref", header: "Reference", enableSorting: false, cell: ({ row }) => { const r = row.original.refundId ?? row.original.paymentId ?? row.original.orderId; return r ? <CopyId value={r} /> : <span className="text-muted-foreground">—</span>; } },
      { id: "result", header: "Result", accessorKey: "result", cell: ({ row }) => <span className="text-xs">{row.original.result}{row.original.replays > 0 && <span className="text-muted-foreground"> · replayed {row.original.replays}×</span>}</span> },
    ],
    [],
  );
  const rows = f.event ? results.filter((r) => r.id === f.event) : results;
  return (
    <>
      <PageHeader title="Webhook log" description="Every Razorpay webhook, valid or not, with what processing did. Card, UPI and bank details are removed before storing." />
      <DataTable<Row>
        id="webhooks"
        columns={columns}
        data={rows}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        onRowClick={setOpen}
        onExport={onExport}
        filtered={!!f.sig || !!f.event}
        onClearFilters={() => void setF({ sig: null, event: null })}
        empty={{ icon: Webhook, title: "No webhooks received", body: "Add a webhook in the Razorpay dashboard pointing at the URL under Content → Integrations. Events appear here as they arrive." }}
        filters={<FilterSelect label="Signature" value={f.sig} onChange={(v) => void setF({ sig: v })} options={[{ value: "invalid", label: "Invalid only" }]} />}
      />
      <EventSheet row={open} onClose={() => setOpen(null)} />
    </>
  );
}

function EventSheet({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const me = useMe();
  const payload = useQuery(api.admin.payments.webhook, row ? { id: row.id as Id<"webhookEvents"> } : "skip");
  const replay = useAction(api.admin.payments.replayWebhook);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl">
        {row && (
          <>
            <SheetHeader>
              <SheetTitle className="font-mono">{row.event}</SheetTitle>
              <SheetDescription>
                {dateTime(row.at)} · {row.signatureValid ? "signature valid" : "invalid signature"} · {row.result}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-3 px-4">
              {me.can("payments.refund") && row.signatureValid && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      toast.success(`Replayed: ${(await replay({ id: row.id as Id<"webhookEvents"> })).result}`);
                    } catch (e) {
                      toast.error(errorMessage(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Replay event
                </Button>
              )}
              <p className="text-xs text-muted-foreground">Processing is idempotent: replaying a payment that’s already active changes nothing.</p>
              {payload === undefined ? (
                <Skeleton className="h-64" />
              ) : (
                <ScrollArea className="h-[60vh] rounded-md border bg-muted/30">
                  <pre className="p-3 font-mono text-xs">{payload ? prettify(payload.payload) : "Not found"}</pre>
                </ScrollArea>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function prettify(s: string) {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}
