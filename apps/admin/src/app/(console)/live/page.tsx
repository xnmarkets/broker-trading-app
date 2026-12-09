"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "convex/react";
import { Activity, Crown, Radio, UserRound, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { PageHeader } from "@/components/common/page-header";
import { LiveDot } from "@/components/common/states";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { AccountLink } from "@/components/users/account-link";
import { waitSpan } from "@/components/support/ticket-bits";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/hooks/use-now";
import { api, type FunctionReturnType } from "@/lib/convex";
import { num } from "@/lib/format";

type Client = FunctionReturnType<typeof api.admin.live.online>["clients"][number];

/** Who has the app open right now. Updates with every heartbeat (about every 15 s per user). */
export default function LivePage() {
  const router = useRouter();
  const now = useNow(5_000);
  // Rounded so the subscription changes only every 15 s: idle clients age out without a new heartbeat.
  const data = useQuery(api.admin.live.online, { now: Math.floor(now / 15_000) * 15_000 });
  const clients = data?.clients;

  const stats = useMemo(() => {
    const list = clients ?? [];
    const signedIn = list.filter((c) => c.accountId !== null);
    const users = new Set(signedIn.map((c) => c.accountId));
    const focus = new Map<string, number>();
    const versions = new Map<string, number>();
    for (const c of list) {
      for (const s of c.focus) focus.set(s, (focus.get(s) ?? 0) + 1);
      const v = c.appVersion ?? "unknown";
      versions.set(v, (versions.get(v) ?? 0) + 1);
    }
    const sort = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return {
      total: list.length,
      users: users.size,
      guests: list.length - signedIn.length,
      pro: new Set(signedIn.filter((c) => c.pro).map((c) => c.accountId)).size,
      trading: new Set(signedIn.filter((c) => c.openPositions > 0).map((c) => c.accountId)).size,
      focus: sort(focus),
      versions: sort(versions),
    };
  }, [clients]);

  const columns = useMemo<ColumnDef<Client, unknown>[]>(
    () => [
      {
        id: "account",
        header: "User",
        accessorFn: (c) => `${c.name ?? ""} ${c.accountNumber ?? ""}`,
        cell: ({ row }) =>
          row.original.accountId ? (
            <div className="flex items-center gap-2">
              <LiveDot />
              <div>
                <div className="font-medium">{row.original.name ?? <span className="text-muted-foreground">No name yet (KYC not submitted)</span>}</div>
                <AccountLink id={row.original.accountId} number={row.original.accountNumber!} />
                <div className="num text-xs text-muted-foreground">{row.original.phone}</div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <LiveDot />
              <span className="text-muted-foreground">Guest (not signed in)</span>
            </div>
          ),
      },
      {
        id: "badges",
        header: "Account",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="flex flex-wrap gap-1">
            {row.original.status === "BLOCKED" && <Badge variant="danger">Blocked</Badge>}
            {row.original.pro && (
              <Badge className="border-primary/30 bg-primary/15 text-primary dark:text-[#b4a9ff]">
                <Crown /> Pro
              </Badge>
            )}
            {row.original.accountId && !row.original.pro && row.original.status !== "BLOCKED" && <span className="text-xs text-muted-foreground">Free</span>}
          </span>
        ),
      },
      {
        id: "focus",
        header: "Looking at",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.focus.length ? (
            <span className="flex flex-wrap gap-1">
              {row.original.focus.map((s) => (
                <Badge key={s} variant="outline" className="font-mono">
                  {s}
                </Badge>
              ))}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Home / other screens</span>
          ),
      },
      { id: "positions", header: "Open positions", accessorKey: "openPositions", meta: { align: "right" }, cell: ({ row }) => <span className="num">{num(row.original.openPositions)}</span> },
      {
        id: "since",
        header: "Online for",
        accessorFn: (c) => c.onlineSince ?? c.seenAt,
        cell: ({ row }) => <span className="num text-xs">{waitSpan(Math.max(0, now - (row.original.onlineSince ?? row.original.seenAt)))}</span>,
      },
      { id: "seen", header: "Last heartbeat", accessorKey: "seenAt", cell: ({ row }) => <RelativeTime ms={row.original.seenAt} className="text-xs text-muted-foreground" /> },
      { id: "version", header: "App version", accessorFn: (c) => c.appVersion ?? "", cell: ({ row }) => <span className="num text-xs text-muted-foreground">{row.original.appVersion ?? "—"}</span> },
    ],
    [now],
  );

  const loading = data === undefined;
  return (
    <>
      <PageHeader
        title="Live now"
        description="Everyone with XN Markets open on their phone right now. Updates by itself; someone drops off about 45 s after they close or background the app."
        actions={<LiveDot label={loading ? "Connecting…" : `${num(stats.total)} online`} />}
      />
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Stat icon={Radio} label="Apps open" value={stats.total} loading={loading} />
          <Stat icon={UserRound} label="Signed-in users" value={stats.users} loading={loading} />
          <Stat icon={UsersRound} label="Guests" hint="On the welcome or sign-in screen" value={stats.guests} loading={loading} />
          <Stat icon={Crown} label="Pro users online" value={stats.pro} loading={loading} />
          <Stat icon={Activity} label="With open positions" value={stats.trading} loading={loading} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <DataTable<Client>
            id="live"
            columns={columns}
            data={clients}
            getRowId={(c) => c.clientId}
            onRowClick={(c) => c.accountId && router.push(`/users/${c.accountId}`)}
            savedViews={false}
            initialHidden={["version"]}
            empty={{ icon: Radio, title: "Nobody's online right now", body: "As soon as someone opens the app, they appear here within a few seconds." }}
          />
          <div className="space-y-4">
            <Breakdown title="What they're looking at" rows={stats.focus} empty="Nobody has a chart open." mono loading={loading} />
            <Breakdown title="App versions" rows={stats.versions} empty="—" loading={loading} />
            {data?.capped && <p className="text-xs text-muted-foreground">Showing the 500 most recent sessions.</p>}
          </div>
        </div>
      </div>
    </>
  );
}

function Stat({ icon: Icon, label, value, hint, loading }: { icon: typeof Radio; label: string; value: number; hint?: string; loading: boolean }) {
  return (
    <Card className="gap-1.5 px-5 py-4" title={hint}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </div>
      {loading ? <Skeleton className="h-7 w-14" /> : <div className="num text-2xl font-semibold tracking-tight">{num(value)}</div>}
    </Card>
  );
}

function Breakdown({ title, rows, empty, mono, loading }: { title: string; rows: Array<[string, number]>; empty: ReactNode; mono?: boolean; loading: boolean }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-20" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="space-y-2">
            {rows.slice(0, 8).map(([k, n]) => (
              <li key={k} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span className={mono ? "font-mono" : undefined}>{k}</span>
                  <span className="num">{num(n)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-chart-1 transition-[width]" style={{ width: `${(n / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
