import { Bell, ChevronRight, Megaphone, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A phone-shaped frame in the app's dark theme. */
export function PhoneFrame({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("dark mx-auto w-full max-w-[300px] rounded-[2rem] border-4 border-muted bg-background p-3 text-foreground shadow-xl", className)} aria-label="Preview in the app">
      <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-muted" />
      <div className="mb-3 px-1 text-lg font-semibold tracking-tight">{title}</div>
      {children}
    </div>
  );
}

/** One notification row as the app's Inbox draws it. */
export function InboxRowPreview({ title, body, route, unread = true }: { title: string; body: string; route?: string | null; unread?: boolean }) {
  return (
    <div className="flex gap-3 rounded-xl border bg-card p-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-primary/15 text-primary">
        <Bell className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold">{title || "Title"}</span>
          {unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">now</span>
        </div>
        <p className="mt-0.5 line-clamp-4 text-xs leading-relaxed whitespace-pre-line text-muted-foreground">{body || "Your message appears here."}</p>
        {route && (
          <span className="mt-1.5 inline-flex items-center gap-0.5 text-xs font-medium text-primary">
            Open <ChevronRight className="size-3" />
          </span>
        )}
      </div>
    </div>
  );
}

/** The Home screen banner as the app draws it. */
export function BannerPreview({ title, body, ctaLabel }: { title: string; body: string; ctaLabel: string | null }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/30 via-primary/10 to-card p-4">
      <X className="absolute top-3 right-3 size-4 text-muted-foreground" aria-label="Dismiss" />
      <div className="flex items-center gap-2 pr-6">
        <Megaphone className="size-4 text-primary" />
        <span className="text-sm font-semibold">{title || "Announcement title"}</span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{body || "Banner text appears here."}</p>
      {ctaLabel && <span className="mt-3 inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground">{ctaLabel}</span>}
    </div>
  );
}

/** Skeleton rows so previews read like a real screen. */
export function GhostRows({ n = 2 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex gap-3 rounded-xl border bg-card p-3 opacity-50">
          <span className="size-9 shrink-0 rounded-[11px] bg-muted" />
          <div className="flex-1 space-y-1.5 py-1">
            <div className="h-2.5 w-2/3 rounded bg-muted" />
            <div className="h-2 w-full rounded bg-muted" />
          </div>
        </div>
      ))}
    </>
  );
}
