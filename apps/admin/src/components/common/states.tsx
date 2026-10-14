import { AlertCircle, Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Says what will appear here and how it gets here. */
export function EmptyState({ icon: Icon = Inbox, title, body, action, className }: { icon?: LucideIcon; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-12 text-center", className)}>
      <div className="mb-1 flex size-11 items-center justify-center rounded-xl border bg-muted/50">
        <Icon className="size-5 text-muted-foreground" />
      </div>
      <p className="text-sm font-medium">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted-foreground text-pretty">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** What happened and what to do. Never a stack trace. */
export function ErrorState({ title = "This didn't load", body, action }: { title?: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertCircle className="size-5 text-destructive" />
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}

/** A pulsing dot for live data. */
export function LiveDot({ live = true, className, label }: { live?: boolean; className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground", className)}>
      <span className={cn("size-2 rounded-full", live ? "animate-live-pulse bg-success" : "bg-muted-foreground/50")} aria-hidden />
      {label}
    </span>
  );
}
