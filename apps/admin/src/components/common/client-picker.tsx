"use client";

import { useQuery } from "convex/react";
import { Search } from "lucide-react";
import { useState } from "react";
import { StatusBadge } from "@/components/common/badges";
import { Input } from "@/components/ui/input";
import { useDebounced } from "@/hooks/use-debounced";
import { api, type Id } from "@/lib/convex";

/** Finds a client by account number, phone or Clerk id. Any of their wallets leads to the client. */
export function ClientPicker({ onPick, autoFocus }: { onPick: (accountId: Id<"accounts">) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim(), 250);
  const res = useQuery(api.admin.search.search, term.length >= 2 ? { q: term } : "skip");
  return (
    <div className="max-w-md space-y-2">
      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Account number or phone" aria-label="Find a client" className="pl-9" autoFocus={autoFocus} />
      </div>
      {term.length >= 2 && (
        <div className="overflow-hidden rounded-lg border">
          {res === undefined ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">Searching…</p>
          ) : res.users.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">No client matches “{term}”.</p>
          ) : (
            res.users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  onPick(u.id);
                  setQ("");
                }}
                className="flex w-full items-center gap-3 border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
              >
                <span className="num font-medium">#{u.number}</span>
                <span className="num text-muted-foreground">{u.phone}</span>
                <span className="ml-auto">
                  <StatusBadge status={u.status} />
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
