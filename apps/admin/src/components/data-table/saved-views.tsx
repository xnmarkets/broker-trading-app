"use client";

import { Bookmark, Plus, Trash2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

type View = { name: string; query: string };

/** Named filter sets for a table, kept in this browser. A view is just the URL's query string. */
export function SavedViews({ tableId }: { tableId: string }) {
  const key = `pt:views:${tableId}`;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [views, setViews] = useState<View[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    try {
      setViews(JSON.parse(localStorage.getItem(key) ?? "[]") as View[]);
    } catch {
      setViews([]);
    }
  }, [key]);

  const save = (next: View[]) => {
    setViews(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage unavailable: the view lasts until reload.
    }
  };
  const current = params.toString();

  return (
    <DropdownMenu onOpenChange={(o) => !o && setNaming(false)}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9">
          <Bookmark /> <span className="hidden lg:inline">Views</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Saved views</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => router.replace(pathname)}>All (no filters)</DropdownMenuItem>
        {views.map((v) => (
          <DropdownMenuItem key={v.name} onSelect={() => router.replace(`${pathname}?${v.query}`)} className="justify-between">
            <span className={v.query === current ? "font-medium text-primary" : ""}>{v.name}</span>
            <button
              type="button"
              aria-label={`Delete view ${v.name}`}
              className="text-muted-foreground hover:text-destructive"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                save(views.filter((x) => x.name !== v.name));
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {naming ? (
          <form
            className="flex gap-1 p-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              save([...views.filter((v) => v.name !== name.trim()), { name: name.trim(), query: current }]);
              setName("");
              setNaming(false);
            }}
          >
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" className="h-8" onKeyDown={(e) => e.stopPropagation()} />
            <Button type="submit" size="sm" className="h-8">
              Save
            </Button>
          </form>
        ) : (
          <DropdownMenuItem
            disabled={!current}
            onSelect={(e) => {
              e.preventDefault();
              setNaming(true);
            }}
          >
            <Plus /> Save current filters…
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
