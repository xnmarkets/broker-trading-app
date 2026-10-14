"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const OPEN = "pt:shortcuts";
export const openShortcuts = () => window.dispatchEvent(new Event(OPEN));
export const openCommand = () => window.dispatchEvent(new Event("pt:command"));

const SHORTCUTS: Array<[string[], string]> = [
  [["⌘", "K"], "Search users, payments, tickets and pages"],
  [["g", "o"], "Go to the dashboard"],
  [["g", "u"], "Go to users"],
  [["g", "p"], "Go to payments"],
  [["g", "s"], "Go to the support inbox"],
  [["g", "m"], "Go to markets"],
  [["/"], "Focus the search box on this page"],
  [["?"], "Show this help"],
];

const GO: Record<string, string> = { o: "/", u: "/users", p: "/payments", s: "/support", m: "/markets", a: "/audit" };

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.closest("[role=dialog]") !== null);

/** Global keyboard shortcuts and their help dialog. */
export function Shortcuts() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommand();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === "?") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "/") {
        const search = document.querySelector<HTMLInputElement>("[data-page-search]");
        if (search) {
          e.preventDefault();
          search.focus();
          search.select();
        }
      } else if (e.key === "g") {
        pendingG = Date.now();
      } else if (pendingG && Date.now() - pendingG < 1200 && GO[e.key]) {
        e.preventDefault();
        pendingG = 0;
        router.push(GO[e.key]!);
      } else {
        pendingG = 0;
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN, onOpen);
    };
  }, [router]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Press a key sequence anywhere outside a text field.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y">
          {SHORTCUTS.map(([keys, label]) => (
            <li key={label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span>{label}</span>
              <span className="flex gap-1">
                {keys.map((k) => (
                  <kbd key={k} className="min-w-6 rounded-md border bg-muted px-1.5 py-0.5 text-center font-mono text-xs">
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
