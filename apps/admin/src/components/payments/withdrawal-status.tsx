import { Badge } from "@/components/ui/badge";

/** Where a withdrawal request stands: waiting for us to pay it, paid, or rejected (money returned). */
export function WithdrawalStatus({ status }: { status: "pending" | "paid" | "rejected" }) {
  if (status === "pending") return <Badge variant="outline">Pending</Badge>;
  if (status === "rejected") return <Badge variant="destructive">Rejected</Badge>;
  return <Badge variant="secondary">Paid</Badge>;
}
