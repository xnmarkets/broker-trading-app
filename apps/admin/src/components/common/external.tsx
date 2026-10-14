import { ExternalLink as Icon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={cn("inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline", className)}>
      {children}
      <Icon className="size-3" />
    </a>
  );
}
