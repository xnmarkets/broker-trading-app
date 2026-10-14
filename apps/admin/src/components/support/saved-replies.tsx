"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";

/** Manage canned responses. */
export function SavedRepliesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const replies = useQuery(api.admin.support.savedReplies, open ? {} : "skip");
  const save = useMutation(api.admin.support.saveReply);
  const remove = useMutation(api.admin.support.deleteReply);
  const [editing, setEditing] = useState<{ id?: Id<"savedReplies">; title: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await save(editing);
      toast.success("Saved reply stored");
      setEditing(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Saved replies</DialogTitle>
          <DialogDescription>Canned answers anyone on support can insert into a reply. Edit them before sending.</DialogDescription>
        </DialogHeader>
        {editing ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="sr-title">Title</Label>
              <Input id="sr-title" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} maxLength={60} autoFocus required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sr-body">Reply</Label>
              <Textarea id="sr-body" value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} rows={6} maxLength={4000} required />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Back
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Save
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            {replies?.length === 0 && <p className="text-sm text-muted-foreground">No saved replies yet. Add answers you give often, like how to reset a demo balance.</p>}
            <ul className="divide-y rounded-lg border empty:hidden">
              {replies?.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{r.title}</div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">{r.body}</div>
                  </div>
                  <Button size="icon" variant="ghost" aria-label={`Edit ${r.title}`} onClick={() => setEditing(r)}>
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${r.title}`}
                    onClick={() =>
                      void remove({ id: r.id })
                        .then(() => toast.success("Deleted"))
                        .catch((e) => toast.error(errorMessage(e)))
                    }
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
            <Button variant="outline" onClick={() => setEditing({ title: "", body: "" })}>
              <Plus /> New saved reply
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
