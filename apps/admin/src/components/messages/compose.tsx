"use client";

import { useMutation, useQuery } from "convex/react";
import { FileUp, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { useMe } from "@/components/shell/me";
import { APP_ROUTES } from "@/components/users/user-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDebounced } from "@/hooks/use-debounced";
import { api, type Doc } from "@/lib/convex";
import { dateTime, istDayStart, DAY_MS, num } from "@/lib/format";
import { useNow } from "@/hooks/use-now";
import { GhostRows, InboxRowPreview, PhoneFrame } from "./previews";

type Segment = Doc<"broadcasts">["segment"];
type SegKind = "all" | "pro" | "non_pro" | "inactive" | "open_positions" | "signed_up";

const SEGMENTS: Array<{ value: SegKind; label: string }> = [
  { value: "all", label: "Everyone" },
  { value: "pro", label: "Pro users" },
  { value: "non_pro", label: "Free users" },
  { value: "inactive", label: "Inactive for N days" },
  { value: "open_positions", label: "Has open positions" },
  { value: "signed_up", label: "Signed up between" },
];

/** Account numbers from pasted text or a CSV: any 6–12 digit run, de-duplicated. */
const parseNumbers = (text: string) => [...new Set(text.match(/\b\d{6,12}\b/g) ?? [])];

export function Compose({ onSent }: { onSent: () => void }) {
  const me = useMe();
  const canBroadcast = me.can("messages.broadcast");
  const sendOne = useMutation(api.admin.users.sendMessage);
  const broadcast = useMutation(api.admin.messages.createBroadcast);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [route, setRoute] = useState("none");
  const [audience, setAudience] = useState<"one" | "segment" | "csv">("one");
  const [number, setNumber] = useState("");
  const [segKind, setSegKind] = useState<SegKind>("all");
  const [days, setDays] = useState("7");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [csv, setCsv] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [confirm, setConfirm] = useState(false);

  const numbers = useMemo(() => parseNumbers(csv), [csv]);
  const segment: Segment | null = useMemo(() => {
    if (audience === "csv") return numbers.length ? { kind: "accounts", numbers } : null;
    if (audience !== "segment") return null;
    if (segKind === "inactive") return Number(days) >= 1 ? { kind: "inactive", days: Number(days) } : null;
    if (segKind === "signed_up") return from && to ? { kind: "signed_up", from: istDayStart(from), to: istDayStart(to) + DAY_MS } : null;
    return { kind: segKind };
  }, [audience, segKind, days, from, to, numbers]);
  const debouncedSegment = useDebounced(segment, 300);
  const size = useQuery(api.admin.messages.segmentSize, debouncedSegment ? { segment: debouncedSegment } : "skip");
  const debouncedNumber = useDebounced(number.trim().replace(/^#/, ""), 300);
  const user = useQuery(api.admin.users.byNumber, audience === "one" && debouncedNumber.length >= 6 ? { number: debouncedNumber } : "skip");

  const now = useNow(30_000);
  const scheduledAt = when === "later" && at ? new Date(at).getTime() : undefined;
  const contentOk = title.trim().length >= 2 && body.trim().length >= 2;
  const audienceOk = audience === "one" ? !!user : segment !== null;
  const timeOk = when === "now" || (scheduledAt !== undefined && scheduledAt > now);
  const ready = contentOk && audienceOk && timeOk;
  const reach = audience === "one" ? 1 : size?.count;

  const reset = () => {
    setTitle("");
    setBody("");
    setRoute("none");
    setNumber("");
    setCsv("");
  };

  const send = async () => {
    const r = route === "none" ? null : route;
    if (audience === "one" && user) {
      await sendOne({ accountId: user.id, title, body, ...(r ? { route: r } : {}) });
      toast.success(`Message sent to #${user.number}`);
    } else if (segment) {
      await broadcast({ title, body, route: r, segment, ...(scheduledAt ? { scheduledAt } : {}) });
      toast.success(scheduledAt ? `Broadcast scheduled for ${dateTime(scheduledAt)}` : "Broadcast started", { description: "Follow its progress in History." });
      onSent();
    }
    reset();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Compose</CardTitle>
          <CardDescription>Account notices and product news only. Never investment advice, signals or tips.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="c-title">Title</Label>
            <Input id="c-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="New: practise with gold (XAUUSD)" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <Label htmlFor="c-body">Message</Label>
              <span className="num text-xs text-muted-foreground">{body.length}/1000</span>
            </div>
            <Textarea id="c-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={5} />
          </div>
          <div className="space-y-1.5">
            <Label>Opens screen</Label>
            <Select value={route} onValueChange={setRoute}>
              <SelectTrigger className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {APP_ROUTES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-medium">Audience</legend>
            <RadioGroup value={audience} onValueChange={(v) => setAudience(v as typeof audience)} className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="one" /> One user
              </label>
              <label className={`flex items-center gap-2 text-sm ${canBroadcast ? "" : "opacity-50"}`}>
                <RadioGroupItem value="segment" disabled={!canBroadcast} /> A segment
              </label>
              <label className={`flex items-center gap-2 text-sm ${canBroadcast ? "" : "opacity-50"}`}>
                <RadioGroupItem value="csv" disabled={!canBroadcast} /> Account numbers (CSV)
              </label>
            </RadioGroup>
            {!canBroadcast && <p className="text-xs text-muted-foreground">Your role can message one user at a time. Broadcasts need Admin or Owner.</p>}

            {audience === "one" && (
              <div className="space-y-1.5">
                <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Account number, e.g. 51234567" className="num w-64" aria-label="Account number" />
                {debouncedNumber.length >= 6 &&
                  (user === undefined ? null : user === null ? (
                    <p className="text-xs text-destructive">No account #{debouncedNumber}.</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      #{user.number} · <span className="num">{user.phone}</span> · {user.status === "BLOCKED" ? "blocked" : "active"}
                    </p>
                  ))}
              </div>
            )}
            {audience === "segment" && (
              <div className="flex flex-wrap items-center gap-3">
                <Select value={segKind} onValueChange={(v) => setSegKind(v as SegKind)}>
                  <SelectTrigger className="w-56" aria-label="Segment">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEGMENTS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {segKind === "inactive" && <Input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" className="num w-20" aria-label="Days inactive" />}
                {segKind === "signed_up" && (
                  <>
                    <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="Signed up from" />
                    <span className="text-sm text-muted-foreground">to</span>
                    <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="Signed up to" />
                  </>
                )}
              </div>
            )}
            {audience === "csv" && (
              <div className="space-y-2">
                <Textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={4} placeholder="Paste account numbers (any separator) or upload a CSV" className="font-mono text-xs" />
                <div className="flex items-center gap-3">
                  <Button type="button" variant="outline" size="sm" asChild>
                    <label className="cursor-pointer">
                      <FileUp /> Upload CSV
                      <input
                        type="file"
                        accept=".csv,text/csv,text/plain"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void file.text().then(setCsv);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </Button>
                  <span className="num text-xs text-muted-foreground">{num(numbers.length)} account numbers found</span>
                </div>
              </div>
            )}
            {segment && (
              <p className="text-sm">
                Reaches{" "}
                <span className="num font-semibold">
                  {size === undefined ? "…" : size.count === null ? "an unknown number of" : `${size.exact ? "" : "about "}${num(size.count)}`}
                </span>{" "}
                accounts{audience === "csv" ? " (unknown numbers are skipped)" : ""}.
              </p>
            )}
          </fieldset>

          {audience !== "one" && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">When</legend>
              <RadioGroup value={when} onValueChange={(v) => setWhen(v as "now" | "later")} className="flex gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="now" /> Send now
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="later" /> Schedule
                </label>
              </RadioGroup>
              {when === "later" && (
                <div className="flex items-center gap-3">
                  <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="w-60" aria-label="Send at" />
                  {scheduledAt && <span className="text-xs text-muted-foreground">{dateTime(scheduledAt)}</span>}
                </div>
              )}
            </fieldset>
          )}

          <div className="flex justify-end">
            <Button disabled={!ready} onClick={() => setConfirm(true)}>
              <Send /> {audience === "one" ? "Send message" : when === "later" ? "Schedule broadcast" : "Send broadcast"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-2 lg:sticky lg:top-20 lg:self-start">
        <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Inbox preview</div>
        <PhoneFrame title="Inbox">
          <div className="space-y-2">
            <InboxRowPreview title={title} body={body} route={route === "none" ? null : route} />
            <GhostRows />
          </div>
        </PhoneFrame>
      </div>

      <ActionDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={audience === "one" ? `Send to #${user?.number ?? ""}` : "Send this broadcast"}
        requireReason={false}
        confirmText={audience !== "one" && (reach ?? 0) > 10 ? "SEND" : undefined}
        confirmLabel={audience === "one" ? "Send" : when === "later" ? "Schedule" : "Send now"}
        preview={
          <>
            “{title}” goes to the in-app inbox of {reach === undefined || reach === null ? "the selected accounts" : <span className="num font-semibold">{num(reach)} account{reach === 1 ? "" : "s"}</span>}
            {scheduledAt ? ` on ${dateTime(scheduledAt)}` : " now"}. It can&apos;t be unsent{audience !== "one" ? ", but a scheduled broadcast can be cancelled before it starts" : ""}.
          </>
        }
        onConfirm={send}
      />
    </div>
  );
}
