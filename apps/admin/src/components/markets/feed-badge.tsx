import type { FeedState } from "@protrade/shared";
import { Badge } from "@/components/ui/badge";
import { LiveDot } from "@/components/common/states";

const FEED: Record<FeedState, ["success" | "warning" | "muted" | "outline", string]> = {
  live: ["success", "Live"],
  connecting: ["muted", "Connecting"],
  stale: ["warning", "Stale"],
  idle: ["outline", "Idle"],
  closed: ["muted", "Market closed"],
};

export function FeedBadge({ state }: { state: FeedState | undefined }) {
  if (!state) return <span className="text-muted-foreground">—</span>;
  const [variant, label] = FEED[state];
  if (state === "live") return <LiveDot label={label} className="text-success" />;
  return <Badge variant={variant}>{label}</Badge>;
}
