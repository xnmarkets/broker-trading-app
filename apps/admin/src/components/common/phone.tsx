"use client";

import { useMutation } from "convex/react";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useMe } from "@/components/shell/me";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";

/** Masked by default (+91 98•••••210). Reveal shows the full number and writes an audit row. */
export function MaskedPhone({ accountId, masked }: { accountId: Id<"accounts">; masked: string }) {
  const me = useMe();
  const reveal = useMutation(api.admin.users.revealPhone);
  const [full, setFull] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1">
      <span className="num">{full ?? masked}</span>
      {me.can("users.revealPhone") && masked !== "—" && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-muted-foreground"
              aria-label={full ? "Hide phone number" : "Reveal phone number"}
              onClick={async () => {
                if (full) return setFull(null);
                try {
                  setFull((await reveal({ accountId })) ?? "—");
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              {full ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{full ? "Hide" : "Reveal (recorded in the audit log)"}</TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
