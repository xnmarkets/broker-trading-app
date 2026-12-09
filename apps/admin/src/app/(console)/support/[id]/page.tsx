"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Loader2, MessageSquareText, Pin, Send, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PaymentStatus, ProBadge, StatusBadge } from "@/components/common/badges";
import { Inr, VirtualUsd } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { CATEGORY_LABEL, Priority, SlaTimer, TicketStatus, waitSpan } from "@/components/support/ticket-bits";
import { AccountLink } from "@/components/users/account-link";
import { Side } from "@/components/users/user-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, type Doc, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { ago, date, num, planLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

type Status = Doc<"supportTickets">["status"];
type PriorityT = Doc<"supportTickets">["priority"];
const UNASSIGNED = "__none";

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const ticketId = id as Id<"supportTickets">;
  const t = useQuery(api.admin.support.ticket, { ticketId });
  const update = useMutation(api.admin.support.update);
  const assignees = useQuery(api.admin.support.assignees);
  const me = useMe();

  if (t === undefined)
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Skeleton className="h-[480px]" />
        <Skeleton className="h-[480px]" />
      </div>
    );
  if (t === null)
    return (
      <ErrorState
        title="Ticket not found"
        body="It may have been removed with an erased user. Go back to the inbox."
        action={
          <Button variant="outline" asChild>
            <Link href="/support">Back to inbox</Link>
          </Button>
        }
      />
    );

  const r = t.row;
  const patch = (p: { status?: Status; priority?: PriorityT; assigneeId?: Id<"admins"> | null }, msg: string) =>
    void update({ ticketId, ...p })
      .then(() => toast.success(msg))
      .catch((e) => toast.error(errorMessage(e)));

  return (
    <>
      <PageHeader
        title={r.subject}
        description={
          <>
            {CATEGORY_LABEL[r.category] ?? r.category} · opened <RelativeTime ms={r.createdAt} /> by <AccountLink id={r.accountId} number={r.accountNumber} />
          </>
        }
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/support">
                <ArrowLeft /> Inbox
              </Link>
            </Button>
            {r.status !== "resolved" ? (
              <Button variant="outline" onClick={() => patch({ status: "resolved" }, "Marked resolved")}>
                Mark resolved
              </Button>
            ) : (
              <Button variant="outline" onClick={() => patch({ status: "open" }, "Reopened")}>
                Reopen
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <TicketStatus status={r.status} />
          <Priority priority={r.priority} />
          <SlaTimer awaitingAdmin={r.awaitingAdmin} since={r.updatedAt} status={r.status} />
        </div>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Thread messages={t.messages} />
          <ReplyBox ticketId={ticketId} status={r.status} />
        </div>

        <aside className="space-y-4">
          <Card className="gap-3">
            <CardHeader className="pb-0">
              <CardTitle className="text-sm">Ticket</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Field label="Status">
                <Select value={r.status} onValueChange={(v) => patch({ status: v as Status }, "Status updated")}>
                  <SelectTrigger className="w-full" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="pending">Waiting on user</SelectItem>
                    <SelectItem value="resolved">Resolved</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Priority">
                <Select value={r.priority} onValueChange={(v) => patch({ priority: v as PriorityT }, "Priority updated")}>
                  <SelectTrigger className="w-full" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["low", "normal", "high", "urgent"].map((p) => (
                      <SelectItem key={p} value={p} className="capitalize">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Assignee">
                <div className="flex gap-2">
                  <Select value={r.assignee?.id ?? UNASSIGNED} onValueChange={(v) => patch({ assigneeId: v === UNASSIGNED ? null : (v as Id<"admins">) }, "Assignee updated")}>
                    <SelectTrigger className="w-full" size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                      {assignees?.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {r.assignee?.id !== me.id && (
                    <Button size="sm" variant="outline" onClick={() => patch({ assigneeId: me.id }, "Assigned to you")}>
                      Take
                    </Button>
                  )}
                </div>
              </Field>
              <dl className="grid grid-cols-2 gap-y-1 pt-1 text-xs">
                <dt className="text-muted-foreground">First response</dt>
                <dd className="text-right">{r.firstResponseAt ? `${waitSpan(r.firstResponseAt - r.createdAt)} after opening` : "Not yet"}</dd>
                <dt className="text-muted-foreground">Last update</dt>
                <dd className="text-right">
                  <RelativeTime ms={r.updatedAt} />
                </dd>
              </dl>
            </CardContent>
          </Card>

          <Card className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between pb-0">
              <CardTitle className="text-sm">Account</CardTitle>
              <Button size="sm" variant="ghost" asChild>
                <Link href={`/users/${r.accountId}`}>
                  <UserRound /> Open
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <AccountLink id={r.accountId} number={r.accountNumber} />
                <span className="num text-muted-foreground">{r.phone}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge status={t.account.status} />
                <ProBadge state={t.account.proState} until={t.account.proUntil} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Balance</dt>
                <dd className="text-right">
                  <VirtualUsd value={t.account.balance} />
                </dd>
                <dt className="text-muted-foreground">Realised P/L</dt>
                <dd className="text-right">
                  <VirtualUsd value={t.account.realizedPnl} pnl tag={false} />
                </dd>
                <dt className="text-muted-foreground">Leverage</dt>
                <dd className="num text-right">1:{t.account.leverage}</dd>
                <dt className="text-muted-foreground">Trades / open</dt>
                <dd className="num text-right">
                  {num(t.account.tradeCount)} / {num(t.account.openPositions)}
                </dd>
                <dt className="text-muted-foreground">Signed up</dt>
                <dd className="text-right">{date(t.account.createdAt)}</dd>
                <dt className="text-muted-foreground">Last active</dt>
                <dd className="text-right">{ago(t.account.lastSeenAt)}</dd>
              </dl>
            </CardContent>
          </Card>

          <SideList title="Recent trades" empty="No closed trades yet.">
            {t.recentTrades.map((tr) => (
              <li key={tr.id} className="flex items-center gap-2 text-xs">
                <Side side={tr.side} />
                <span className="font-medium">{tr.symbol}</span>
                <span className="num text-muted-foreground">{tr.lots}</span>
                <span className="ml-auto">
                  <VirtualUsd value={tr.profit} pnl tag={false} />
                </span>
                <RelativeTime ms={tr.closedAt} className="w-16 text-right text-muted-foreground" />
              </li>
            ))}
          </SideList>

          <SideList title="Pro payments" empty="Never bought Pro.">
            {t.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-xs">
                <Link href={`/payments/${p.id}`} className="hover:text-primary hover:underline">
                  {planLabel(p.plan)}
                </Link>
                <PaymentStatus status={p.status} />
                <span className="ml-auto">
                  <Inr paise={p.amount} />
                </span>
                <span className="w-20 text-right text-muted-foreground">{date(p.at)}</span>
              </li>
            ))}
          </SideList>

          <SideList title="Notes" empty="No internal notes. Add them on the user's page.">
            {t.notes.map((n, i) => (
              <li key={i} className="space-y-0.5 text-xs">
                <p className="whitespace-pre-line">
                  {n.pinned && <Pin className="mr-1 inline size-3 text-primary" />}
                  {n.body}
                </p>
                <DateTime ms={n.at} className="text-muted-foreground" />
              </li>
            ))}
          </SideList>
        </aside>
      </div>
    </>
  );
}

function Thread({ messages }: { messages: Array<{ id: string; from: "user" | "admin"; author: string | null; body: string; createdAt: number }> }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);
  return (
    <Card className="gap-0 py-0">
      <div className="max-h-[60vh] space-y-4 overflow-y-auto p-5">
        {messages.map((m) => (
          <div key={m.id} className={cn("flex flex-col gap-1", m.from === "admin" ? "items-end" : "items-start")}>
            <div className={cn("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line", m.from === "admin" ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>{m.body}</div>
            <span className="text-[11px] text-muted-foreground">
              {m.from === "admin" ? (m.author ?? "Support") : "User"} · <RelativeTime ms={m.createdAt} />
            </span>
          </div>
        ))}
        <div ref={end} />
      </div>
    </Card>
  );
}

function ReplyBox({ ticketId, status }: { ticketId: Id<"supportTickets">; status: Status }) {
  const reply = useMutation(api.admin.support.reply);
  const saved = useQuery(api.admin.support.savedReplies);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (next: Status) => {
    setBusy(true);
    try {
      await reply({ ticketId, body, status: next });
      toast.success(next === "resolved" ? "Replied and resolved" : "Reply sent", { description: "The user gets an in-app notification." });
      setBody("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="gap-3 p-4">
      <Label htmlFor="reply" className="sr-only">
        Reply
      </Label>
      <Textarea
        id="reply"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={5}
        maxLength={4000}
        placeholder={status === "resolved" ? "Replying reopens the conversation for the user…" : "Write a reply. No investment advice or tips."}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim() && !busy) void send("pending");
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <MessageSquareText /> Saved reply
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-xs">
            <DropdownMenuLabel>Insert a saved reply</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {saved?.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">None yet. Add some from the inbox.</div>}
            {saved?.map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => setBody((b) => (b.trim() ? `${b}\n\n${s.body}` : s.body))}>
                {s.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="text-xs text-muted-foreground">⌘/Ctrl + Enter to send</span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={!body.trim() || busy} onClick={() => void send("resolved")}>
            Send & resolve
          </Button>
          <Button disabled={!body.trim() || busy} onClick={() => void send("pending")}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Send reply
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function SideList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children.length ? <ul className="space-y-2">{children}</ul> : <p className="text-xs text-muted-foreground">{empty}</p>}</CardContent>
    </Card>
  );
}
