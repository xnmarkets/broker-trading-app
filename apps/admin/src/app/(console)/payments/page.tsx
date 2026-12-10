"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePaginatedQuery } from "convex/react";
import { CreditCard } from "lucide-react";
import Link from "next/link";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo } from "react";
import { PaymentStatus } from "@/components/common/badges";
import { CopyId } from "@/components/common/copy-id";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { DateRangeFilter, FilterSelect } from "@/components/data-table/filters";
import { AccountLink } from "@/components/users/account-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebounced } from "@/hooks/use-debounced";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType } from "@/lib/convex";
import { dateTime, METHOD_LABEL, methodLabel, planLabel } from "@/lib/format";

type Row = FunctionReturnType<typeof api.admin.payments.list>["page"][number];
const STATUSES = ["paid", "created", "failed", "refunded", "partially_refunded"] as const;

export default function PaymentsPage() {
  const [f, setF] = useQueryStates({
    search: parseAsString.withDefault(""),
    status: parseAsStringLiteral(STATUSES),
    plan: parseAsString,
    method: parseAsString,
    from: parseAsInteger,
    to: parseAsInteger,
    min: parseAsInteger,
    max: parseAsInteger,
    refunded: parseAsStringLiteral(["yes", "no"] as const),
  });
  const search = useDebounced(f.search, 300);
  const args = {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.plan ? { plan: f.plan } : {}),
    ...(f.method ? { method: f.method } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.min ? { minAmount: f.min * 100 } : {}),
    ...(f.max ? { maxAmount: f.max * 100 } : {}),
    ...(f.refunded ? { refunded: f.refunded === "yes" } : {}),
  };
  const { results, status, loadMore } = usePaginatedQuery(api.admin.payments.list, args, { initialNumItems: 50 });
  const onExport = useTableExport<Row>(
    "payments",
    ["time", "account", "phone_masked", "plan", "amount_inr", "coupon", "method", "status", "order_id", "payment_id", "refunded_inr"],
    (p) => [dateTime(p.paidAt ?? p.createdAt), p.accountNumber, p.phone, p.plan, (p.amount / 100).toFixed(2), p.coupon, p.method, p.status, p.orderId, p.paymentId, (p.amountRefunded / 100).toFixed(2)],
  );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { id: "time", header: "Time", accessorFn: (r) => r.paidAt ?? r.createdAt, cell: ({ row }) => <DateTime ms={row.original.paidAt ?? row.original.createdAt} /> },
      { id: "account", header: "Account", accessorKey: "accountNumber", cell: ({ row }) => <AccountLink id={row.original.accountId} number={row.original.accountNumber} /> },
      { id: "phone", header: "Phone", enableSorting: false, cell: ({ row }) => <span className="num text-muted-foreground">{row.original.phone}</span> },
      { id: "plan", header: "Plan", accessorKey: "plan", cell: ({ row }) => planLabel(row.original.plan) },
      {
        id: "amount",
        header: "Amount",
        accessorKey: "amount",
        meta: { align: "right" },
        cell: ({ row }) => (
          <span className="flex flex-col items-end">
            <Inr paise={row.original.amount} className="font-medium" />
            {row.original.amountRefunded > 0 && <span className="num text-[11px] text-warning">−{(row.original.amountRefunded / 100).toLocaleString("en-IN")} refunded</span>}
          </span>
        ),
      },
      { id: "coupon", header: "Coupon", accessorKey: "coupon", cell: ({ row }) => (row.original.coupon ? <span className="font-mono text-xs">{row.original.coupon}</span> : <span className="text-muted-foreground">—</span>) },
      { id: "method", header: "Method", accessorKey: "method", cell: ({ row }) => methodLabel(row.original.method) },
      { id: "status", header: "Status", accessorKey: "status", cell: ({ row }) => <PaymentStatus status={row.original.status} /> },
      { id: "order", header: "Order id", enableSorting: false, cell: ({ row }) => <CopyId value={row.original.orderId} /> },
      { id: "payment", header: "Payment id", enableSorting: false, cell: ({ row }) => (row.original.paymentId ? <CopyId value={row.original.paymentId} /> : <span className="text-muted-foreground">—</span>) },
    ],
    [],
  );
  const filtered = Object.keys(args).length > 0;
  return (
    <>
      <PageHeader
        title="Payments"
        description="Pro and deposit payments, all paid by direct UPI and confirmed under UPI review. Older rows came through Razorpay."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/payments/upi">UPI review</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/payments/withdrawals">Withdrawals</Link>
            </Button>
          </>
        }
      />
      <DataTable<Row>
        id="payments"
        columns={columns}
        data={results}
        paging={{ status, loadMore }}
        getRowId={(r) => r.id}
        rowHref={(r) => `/payments/${r.id}`}
        search={{ value: f.search, onChange: (v) => void setF({ search: v || null }), placeholder: "XN… reference, 12-digit UTR, account # or phone" }}
        filtered={filtered}
        onClearFilters={() => void setF({ search: null, status: null, plan: null, method: null, from: null, to: null, min: null, max: null, refunded: null })}
        onExport={onExport}
        initialHidden={["phone", "order"]}
        empty={{ icon: CreditCard, title: "No payments yet", body: "Every UPI payment started in the app creates a row here, whether it's paid, rejected or abandoned." }}
        filters={
          <>
            <FilterSelect label="Status" value={f.status} onChange={(v) => void setF({ status: v })} options={STATUSES.map((s) => ({ value: s, label: s.replace("_", " ") }))} />
            <FilterSelect label="Plan" value={f.plan} onChange={(v) => void setF({ plan: v })} options={[{ value: "month", label: "1 month" }, { value: "year", label: "12 months" }]} />
            <FilterSelect label="Method" value={f.method} onChange={(v) => void setF({ method: v })} options={Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label }))} />
            <DateRangeFilter from={f.from} to={f.to} onChange={(from, to) => void setF({ from, to })} />
            <FilterSelect label="Refunded" value={f.refunded} onChange={(v) => void setF({ refunded: v })} options={[{ value: "yes", label: "Refunded" }, { value: "no", label: "Not refunded" }]} />
            <div className="flex items-center gap-1">
              <Input value={f.min ?? ""} onChange={(e) => void setF({ min: e.target.value ? Number(e.target.value) : null })} placeholder="₹ min" className="h-9 w-20" inputMode="numeric" aria-label="Minimum amount in rupees" />
              <Input value={f.max ?? ""} onChange={(e) => void setF({ max: e.target.value ? Number(e.target.value) : null })} placeholder="₹ max" className="h-9 w-20" inputMode="numeric" aria-label="Maximum amount in rupees" />
            </div>
          </>
        }
      />
    </>
  );
}
