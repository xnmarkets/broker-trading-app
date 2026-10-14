"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { shortId } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Any id, shortened, with a copy button. */
export function CopyId({ value, short = true, className, label }: { value: string; short?: boolean; className?: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-0.5", className)}>
      <span className="num truncate text-xs" title={value}>
        {label ?? (short ? shortId(value) : value)}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-6 shrink-0 text-muted-foreground"
            aria-label={`Copy ${value}`}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              void navigator.clipboard.writeText(value).then(() => {
                setDone(true);
                setTimeout(() => setDone(false), 1200);
              });
            }}
          >
            {done ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{done ? "Copied" : "Copy"}</TooltipContent>
      </Tooltip>
    </span>
  );
}
