"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, Megaphone, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/states";
import { useMe } from "@/components/shell/me";
import { APP_ROUTES } from "@/components/users/user-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type FunctionReturnType } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { dateTime } from "@/lib/format";
import { useNow } from "@/hooks/use-now";
import { BannerPreview, GhostRows, PhoneFrame } from "./previews";

type Ann = FunctionReturnType<typeof api.admin.messages.announcements>[number];
const AUDIENCE: Record<Ann["audience"], string> = { all: "Everyone", pro: "Pro users", non_pro: "Free users" };

function liveState(a: Ann, now: number): ["success" | "outline" | "muted", string] {
  if (!a.active) return ["muted", "Off"];
  if (a.startsAt > now) return ["outline", "Scheduled"];
  if (a.endsAt !== null && a.endsAt <= now) return ["muted", "Ended"];
  return ["success", "Showing"];
}

export function Announcements() {
  const me = useMe();
  const rows = useQuery(api.admin.messages.announcements);
  const save = useMutation(api.admin.messages.saveAnnouncement);
  const [editing, setEditing] = useState<Ann | "new" | null>(null);
  const canEdit = me.can("messages.broadcast");
  const now = useNow(30_000);

  const toggle = async (a: Ann, active: boolean) => {
    try {
      const { id, title, body, ctaLabel, ctaRoute, audience, startsAt, endsAt } = a;
      await save({ id, title, body, ctaLabel, ctaRoute, audience, startsAt, endsAt, active });
      toast.success(active ? "Announcement on" : "Announcement off");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">A banner at the top of the app&apos;s Home screen. Users can dismiss each one.</p>
        {canEdit && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New announcement
          </Button>
        )}
      </div>
      {rows === undefined ? (
        <Skeleton className="h-40" />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState icon={Megaphone} title="No announcements" body="Create a banner for news like a new symbol or a maintenance window. It can start and end on a schedule." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((a) => {
            const [variant, label] = liveState(a, now);
            return (
              <Card key={a.id} className="gap-3 p-4">
                <div className="dark rounded-xl bg-background p-2">
                  <BannerPreview title={a.title} body={a.body} ctaLabel={a.ctaLabel} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={variant}>{label}</Badge>
                  <span>{AUDIENCE[a.audience]}</span>·<span>{dateTime(a.startsAt)}</span>
                  {a.endsAt && <span>→ {dateTime(a.endsAt)}</span>}
                </div>
                {canEdit && (
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm">
                      <Switch checked={a.active} onCheckedChange={(v) => void toggle(a, v)} /> Enabled
                    </label>
                    <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                      <Pencil /> Edit
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {editing && <Editor initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** "2026-10-14T17:46" in the browser's local time, for datetime-local inputs. */
const toLocalInput = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

function Editor({ initial, onClose }: { initial: Ann | null; onClose: () => void }) {
  const save = useMutation(api.admin.messages.saveAnnouncement);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [ctaLabel, setCtaLabel] = useState(initial?.ctaLabel ?? "");
  const [ctaRoute, setCtaRoute] = useState(initial?.ctaRoute ?? "none");
  const [audience, setAudience] = useState<Ann["audience"]>(initial?.audience ?? "all");
  const [start, setStart] = useState(() => toLocalInput(initial?.startsAt ?? Date.now()));
  const [end, setEnd] = useState(initial?.endsAt ? toLocalInput(initial.endsAt) : "");
  const [active, setActive] = useState(initial?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withCta = ctaRoute !== "none";

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await save({
        ...(initial ? { id: initial.id } : {}),
        title,
        body,
        ctaLabel: withCta ? ctaLabel.trim() || null : null,
        ctaRoute: withCta ? ctaRoute : null,
        audience,
        startsAt: new Date(start).getTime(),
        endsAt: end ? new Date(end).getTime() : null,
        active,
      });
      toast.success(initial ? "Announcement saved" : "Announcement created");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit announcement" : "New announcement"}</DialogTitle>
          <DialogDescription>Shown on Home to the chosen audience between the start and end time. Times are in your browser&apos;s time zone.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-6 md:grid-cols-[1fr_300px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="a-title">Title</Label>
              <Input id="a-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} required />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label htmlFor="a-body">Text</Label>
                <span className="num text-xs text-muted-foreground">{body.length}/240</span>
              </div>
              <Textarea id="a-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={240} rows={3} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Button opens</Label>
                <Select value={ctaRoute} onValueChange={setCtaRoute}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APP_ROUTES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.value === "none" ? "No button" : r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="a-cta">Button label</Label>
                <Input id="a-cta" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} maxLength={24} disabled={!withCta} placeholder="See plans" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="a-start">Starts</Label>
                <Input id="a-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="a-end">Ends (optional)</Label>
                <Input id="a-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Audience</Label>
                <Select value={audience} onValueChange={(v) => setAudience(v as Ann["audience"])}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(AUDIENCE).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <Switch checked={active} onCheckedChange={setActive} /> Enabled
              </label>
            </div>
            {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          </div>
          <div className="space-y-2">
            <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Live preview · Home</div>
            <PhoneFrame title="Home">
              <div className="space-y-2">
                <BannerPreview title={title} body={body} ctaLabel={withCta ? ctaLabel || "Open" : null} />
                <GhostRows n={3} />
              </div>
            </PhoneFrame>
          </div>
          <DialogFooter className="md:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || title.trim().length < 2 || body.trim().length < 2 || (withCta && !ctaLabel.trim())}>
              {busy && <Loader2 className="animate-spin" />}
              {initial ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
