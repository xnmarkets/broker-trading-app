"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery } from "convex/react";
import { BadgePercent, Crown, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Inr } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/states";
import { DateTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { CouponDialog } from "@/components/plans/coupon-dialog";
import { PlanEditor, type PlanForm } from "@/components/plans/plan-editor";
import { PlanCardPreview } from "@/components/plans/plan-preview";
import { useMe } from "@/components/shell/me";
import { AccountLink } from "@/components/users/account-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableExport } from "@/hooks/use-export";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { date, dateTime, inr, num, shortId } from "@/lib/format";
import { errorMessage } from "@/lib/errors";

type Data = FunctionReturnType<typeof api.admin.plans.list>;
type Coupon = Data["coupons"][number];

export default function PlansPage() {
  const me = useMe();
  const data = useQuery(api.admin.plans.list);
  const canEdit = me.can("plans.edit");
  const [editing, setEditing] = useState<PlanForm | "new" | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const [viewCoupon, setViewCoupon] = useState<Coupon | null>(null);

  return (
    <>
      <PageHeader
        title="Plans & coupons"
        description="What XN Markets Pro costs in the app. Price changes apply to new orders only; past payments keep their amount and days."
        actions={
          canEdit && (
            <>
              <Button variant="outline" onClick={() => setCouponOpen(true)}>
                <BadgePercent /> New coupon
              </Button>
              <Button onClick={() => setEditing("new")}>
                <Plus /> New plan
              </Button>
            </>
          )
        }
      />
      {data === undefined ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold tracking-tight">Plans</h2>
              {!data.saved && <span className="text-xs text-muted-foreground">Showing the built-in defaults. Saving any plan stores them all.</span>}
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.plans.map((p) => (
                <Card key={p.code} className={p.active ? "" : "opacity-70"}>
                  <CardHeader className="flex flex-row items-start justify-between gap-3">
                    <div className="space-y-1">
                      <CardTitle className="flex items-center gap-2">
                        {p.name}
                        {!p.active && <Badge variant="muted">Hidden</Badge>}
                      </CardTitle>
                      <CardDescription>
                        <span className="font-mono">{p.code}</span> · {num(p.durationDays)} days · order {p.sortOrder}
                      </CardDescription>
                    </div>
                    {canEdit && (
                      <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                        <Pencil /> Edit
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent>
                    <PlanCardPreview plan={p} selected={p.code === "year"} />
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold tracking-tight">Coupons</h2>
            <Coupons coupons={data.coupons} canEdit={canEdit} onOpen={setViewCoupon} onCreate={() => setCouponOpen(true)} />
          </section>
        </div>
      )}

      {editing && data && (
        <PlanEditor
          open
          onOpenChange={(o) => !o && setEditing(null)}
          initial={editing === "new" ? null : editing}
          plans={data.plans}
        />
      )}
      {canEdit && data && <CouponDialog open={couponOpen} onOpenChange={setCouponOpen} plans={data.plans} />}
      <RedemptionsSheet coupon={viewCoupon} onClose={() => setViewCoupon(null)} />
    </>
  );
}

function Coupons({ coupons, canEdit, onOpen, onCreate }: { coupons: Coupon[]; canEdit: boolean; onOpen: (c: Coupon) => void; onCreate: () => void }) {
  const setActive = useMutation(api.admin.plans.setCouponActive);
  const onExport = useTableExport<Coupon>(
    "coupons",
    ["code", "discount", "plans", "valid_from", "valid_to", "redemptions", "max_redemptions", "discount_given_inr", "revenue_inr", "active"],
    (c) => [c.code, c.percentOff !== null ? `${c.percentOff}%` : inr(c.amountOff ?? 0), c.planCodes.join(" ") || "all", dateTime(c.validFrom), dateTime(c.validTo), c.redemptions, c.maxRedemptions, (c.discountGiven / 100).toFixed(2), (c.revenue / 100).toFixed(2), c.active ? "yes" : "no"],
  );
  const columns = useMemo<ColumnDef<Coupon, unknown>[]>(
    () => [
      { id: "code", header: "Code", accessorKey: "code", cell: ({ row }) => <span className="font-mono font-medium">{row.original.code}</span> },
      {
        id: "discount",
        header: "Discount",
        enableSorting: false,
        cell: ({ row }) => (row.original.percentOff !== null ? <span className="num">{row.original.percentOff}% off</span> : <span className="num">{inr(row.original.amountOff ?? 0)} off</span>),
      },
      { id: "plans", header: "Plans", enableSorting: false, cell: ({ row }) => (row.original.planCodes.length ? row.original.planCodes.join(", ") : <span className="text-muted-foreground">All plans</span>) },
      {
        id: "validity",
        header: "Valid",
        enableSorting: false,
        cell: ({ row }) => {
          const c = row.original;
          if (c.validFrom === null && c.validTo === null) return <span className="text-muted-foreground">Always</span>;
          return <span className="text-xs">{c.validFrom ? date(c.validFrom) : "now"} → {c.validTo ? date(c.validTo) : "no end"}</span>;
        },
      },
      {
        id: "redemptions",
        header: "Redemptions",
        accessorKey: "redemptions",
        meta: { align: "right" },
        cell: ({ row }) => (
          <span className="num">
            {num(row.original.redemptions)}
            {row.original.maxRedemptions !== null && <span className="text-muted-foreground"> / {num(row.original.maxRedemptions)}</span>}
          </span>
        ),
      },
      { id: "discountGiven", header: "Discount given", accessorKey: "discountGiven", meta: { align: "right" }, cell: ({ row }) => <Inr paise={row.original.discountGiven} className="text-warning" /> },
      { id: "revenue", header: "Revenue", accessorKey: "revenue", meta: { align: "right" }, cell: ({ row }) => <Inr paise={row.original.revenue} className="font-medium" /> },
      { id: "created", header: "Created", accessorKey: "createdAt", cell: ({ row }) => <DateTime ms={row.original.createdAt} /> },
      {
        id: "active",
        header: "Active",
        accessorKey: "active",
        cell: ({ row }) => (
          <Switch
            checked={row.original.active}
            disabled={!canEdit}
            aria-label={`${row.original.active ? "Deactivate" : "Activate"} ${row.original.code}`}
            onClick={(e) => e.stopPropagation()}
            onCheckedChange={(active) =>
              void setActive({ couponId: row.original.id, active })
                .then(() => toast.success(`${row.original.code} ${active ? "activated" : "deactivated"}`))
                .catch((e) => toast.error(errorMessage(e)))
            }
          />
        ),
      },
    ],
    [canEdit, setActive],
  );
  return (
    <DataTable<Coupon>
      id="coupons"
      columns={columns}
      data={coupons}
      getRowId={(c) => c.id}
      onRowClick={onOpen}
      onExport={onExport}
      savedViews={false}
      empty={{
        icon: BadgePercent,
        title: "No coupons yet",
        body: canEdit ? (
          <>
            Coupons give a percentage or fixed amount off a plan. Users enter the code on the Pro screen.{" "}
            <button className="text-primary underline-offset-4 hover:underline" onClick={onCreate}>
              Create one
            </button>
            .
          </>
        ) : (
          "Coupons give a percentage or fixed amount off a plan. Users enter the code on the Pro screen."
        ),
      }}
    />
  );
}

function RedemptionsSheet({ coupon, onClose }: { coupon: Coupon | null; onClose: () => void }) {
  return (
    <Sheet open={coupon !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl">
        {coupon && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2 font-mono">
                {coupon.code}
                <Badge variant={coupon.active ? "success" : "muted"}>{coupon.active ? "Active" : "Inactive"}</Badge>
              </SheetTitle>
              <SheetDescription>
                {num(coupon.redemptions)} redemptions · <Inr paise={coupon.revenue} /> revenue after <Inr paise={coupon.discountGiven} /> discount
              </SheetDescription>
            </SheetHeader>
            <div className="overflow-y-auto px-4 pb-6">
              <Redemptions couponId={coupon.id} />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Redemptions({ couponId }: { couponId: Id<"coupons"> }) {
  const rows = useQuery(api.admin.plans.redemptions, { couponId });
  if (rows === undefined) return <Skeleton className="h-40" />;
  if (rows.length === 0) return <EmptyState icon={Crown} title="Not redeemed yet" body="Each paid Pro order that used this code appears here." />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Account</TableHead>
          <TableHead className="text-right">Paid</TableHead>
          <TableHead className="text-right">Discount</TableHead>
          <TableHead>Payment</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.paymentId}>
            <TableCell>
              <DateTime ms={r.at} />
            </TableCell>
            <TableCell>
              <AccountLink id={r.accountId} number={r.accountNumber} />
              <div className="num text-xs text-muted-foreground">{r.phone}</div>
            </TableCell>
            <TableCell className="text-right">
              <Inr paise={r.amount} />
            </TableCell>
            <TableCell className="text-right">
              <Inr paise={r.discount} className="text-warning" />
            </TableCell>
            <TableCell>
              <Link href={`/payments/${r.paymentId}`} className="font-mono text-xs text-primary underline-offset-4 hover:underline">
                {shortId(r.paymentId)}
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
