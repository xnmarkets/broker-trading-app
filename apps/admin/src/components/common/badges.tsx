import { Crown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { date } from "@/lib/format";

export function StatusBadge({ status }: { status: "ACTIVE" | "BLOCKED" | string }) {
  return status === "BLOCKED" ? <Badge variant="danger">Blocked</Badge> : <Badge variant="success">Active</Badge>;
}

export function ProBadge({ state, until }: { state: "active" | "expired" | "never"; until?: number | null }) {
  if (state === "active")
    return (
      <Badge className="border-primary/30 bg-primary/15 text-primary dark:text-[#b4a9ff]">
        <Crown /> Pro{until ? ` · until ${date(until)}` : ""}
      </Badge>
    );
  if (state === "expired") return <Badge variant="muted">Pro expired{until ? ` ${date(until)}` : ""}</Badge>;
  return <Badge variant="outline" className="text-muted-foreground">Free</Badge>;
}

const PAYMENT: Record<string, ["success" | "warning" | "danger" | "muted" | "outline", string]> = {
  paid: ["success", "Paid"],
  created: ["muted", "Created"],
  failed: ["danger", "Failed"],
  refunded: ["warning", "Refunded"],
  partially_refunded: ["warning", "Part refunded"],
  pending: ["muted", "Pending"],
  processed: ["success", "Processed"],
};

export function PaymentStatus({ status }: { status: string }) {
  const [variant, label] = PAYMENT[status] ?? ["outline", status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {tags.map((t) => (
        <Badge key={t} variant="outline" className="font-normal">
          {t}
        </Badge>
      ))}
    </span>
  );
}

const KYC: Record<string, ["success" | "warning" | "danger" | "muted" | "outline", string]> = {
  none: ["outline", "KYC not started"],
  pending: ["warning", "KYC pending"],
  approved: ["success", "KYC verified"],
  rejected: ["danger", "KYC rejected"],
};

export function KycBadge({ status, short }: { status: string; short?: boolean }) {
  const [variant, label] = KYC[status] ?? ["outline", status];
  return <Badge variant={variant} className={variant === "outline" ? "text-muted-foreground" : undefined}>{short ? label.replace(/^KYC /, "").replace(/^./, (c) => c.toUpperCase()) : label}</Badge>;
}
