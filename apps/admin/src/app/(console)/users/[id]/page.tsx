"use client";

import Link from "next/link";

import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO } from "@protrade/shared";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Ban,
  ChartNoAxesCombined,
  ChevronDown,
  Download,
  Gauge,
  Gift,
  LogOut,
  MessageSquare,
  RotateCcw,
  ShieldOff,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { KycBadge, ProBadge, StatusBadge } from "@/components/common/badges";
import { CopyId } from "@/components/common/copy-id";
import { ExternalLink } from "@/components/common/external";
import { VirtualTag, VirtualUsd } from "@/components/common/money";
import { MaskedPhone } from "@/components/common/phone";
import { ErrorState, LiveDot } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { useMe } from "@/components/shell/me";
import { UserActionDialogs, useExportUserData, type UserAction } from "@/components/users/user-actions";
import { DepositLimitsCard } from "@/components/users/deposit-limits-card";
import { SpreadCard } from "@/components/users/spread-card";
import {
  AuditTab,
  LedgerTab,
  NotesTab,
  NotificationsTab,
  OrdersTab,
  PaymentsTab,
  PayoutsTab,
  PositionsTab,
  SupportTab,
  TimelineTab,
  TradesTab,
} from "@/components/users/user-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBoard } from "@/hooks/use-board";
import { useFlash } from "@/hooks/use-flash";
import { api, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const ACTIONS: UserAction[] = ["block", "unblock", "signout", "leverage", "adjust", "reset", "grant", "revoke", "message", "erase"];

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const accountId = id as Id<"accounts">;
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const user = useQuery(api.admin.users.get, { accountId });
  const board = useBoard(user?.row.positions.map((p) => p.symbol));
  const clerkInfo = useClerkInfo(accountId);
  const [action, setAction] = useState<UserAction | null>(null);
  const [tab, setTab] = useState(params.get("tab") ?? "positions");
  const exportData = useExportUserData(accountId, user?.row.number ?? "user");

  // ⌘K quick actions land here with ?action=block etc.; closing the dialog clears the URL.
  const urlAction = params.get("action");
  const openAction = action ?? ((ACTIONS as string[]).includes(urlAction ?? "") ? (urlAction as UserAction) : null);
  const closeAction = () => {
    setAction(null);
    if (urlAction) router.replace(`/users/${id}`);
  };

  if (user === undefined) return <DetailSkeleton />;
  if (user === null) return <ErrorState title="User not found" body="This account id doesn't exist. It may have been mistyped; search for the user by phone or account number instead." />;

  const r = user.row;
  const m = board ? board.metrics(r.balance, r.positions) : null;
  const can = me.can;
  const proActive = r.proState === "active";

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="num text-2xl font-semibold tracking-tight">#{r.number}</h1>
            {r.erased ? <Badge variant="muted">Erased</Badge> : <StatusBadge status={r.status} />}
            <ProBadge state={r.proState} until={r.proUntil} />
            {user.kyc.submissionId && can("kyc.review") ? (
              <Link href={`/kyc/${user.kyc.submissionId}`} title="Open the KYC submission">
                <KycBadge status={user.kyc.status} />
              </Link>
            ) : (
              <KycBadge status={user.kyc.status} />
            )}
            {r.seeded && <Badge variant="outline" className="text-muted-foreground">demo data</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <MaskedPhone accountId={r.id} masked={r.phone} />
            <span>
              Signed up <DateTime ms={r.createdAt} className="text-muted-foreground" />
            </span>
            <span>
              Last active <RelativeTime ms={r.lastSeenAt} />
            </span>
            <span>
              Last sign-in {clerkInfo === undefined ? "…" : clerkInfo ? <RelativeTime ms={clerkInfo.lastSignInAt} /> : "n/a"}
            </span>
            {r.appVersion && <span className="num">app v{r.appVersion}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              Account id <CopyId value={r.id} />
            </span>
            {user.clerkUserId && (
              <span className="flex items-center gap-1">
                Clerk <CopyId value={user.clerkUserId} />
                {user.clerkUrl && <ExternalLink href={user.clerkUrl}>dashboard</ExternalLink>}
              </span>
            )}
          </div>
          <TagEditor accountId={r.id} tags={r.tags} editable={can("users.notes")} />
        </div>
        <div className="flex flex-wrap gap-2">
          {can("trading.execute") && !r.erased && (
            <Button variant="outline" asChild>
              <Link href={`/trade?account=${r.id}`}>
                <ChartNoAxesCombined /> Place order
              </Link>
            </Button>
          )}
          <ActionsMenu
            can={can}
            blocked={r.status === "BLOCKED"}
            erased={r.erased}
            proActive={proActive}
            onAction={setAction}
            onExport={exportData}
          />
        </div>
      </div>

      <LiveAccountCard
        live={!!board}
        cells={[
          ["Balance", <VirtualUsd key="b" value={m?.balance ?? r.balance} tag={false} />, m?.balance],
          ["Equity", <VirtualUsd key="e" value={m?.equity ?? null} tag={false} />, m?.equity],
          ["Floating P/L", <VirtualUsd key="f" value={m?.floating ?? null} pnl tag={false} />, m?.floating],
          ["Used margin", <VirtualUsd key="u" value={m?.usedMargin ?? null} tag={false} />, m?.usedMargin],
          ["Free margin", <VirtualUsd key="fm" value={m?.freeMargin ?? null} tag={false} />, m?.freeMargin],
          [
            "Margin level",
            <span key="ml" className={cn("num", m?.marginLevel != null && m.marginLevel < Number(user.marginCallLevel) && "text-loss")}>
              {m?.marginLevel != null ? `${m.marginLevel.toFixed(0)}%` : "—"}
            </span>,
            m?.marginLevel ?? 0,
          ],
          ["Account type", <span key="at">{r.accountType ? ACCOUNT_TYPE_INFO[r.accountType].name : "Not chosen (Standard)"}</span>, r.accountType ? ACCOUNT_TYPES.indexOf(r.accountType) : -1],
          ["Leverage", <span key="l" className="num">1:{r.leverage}</span>, r.leverage],
          ["P/L all time", <VirtualUsd key="p" value={r.realizedPnl} pnl tag={false} />, Number(r.realizedPnl)],
        ]}
        marginCall={user.marginCallActive}
      />

      <SpreadCard accountId={accountId} />
      <DepositLimitsCard accountId={accountId} />

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList className="w-max">
            <TabsTrigger value="positions">Positions {r.positions.length > 0 && <Count n={r.positions.length} />}</TabsTrigger>
            <TabsTrigger value="orders">Pending orders {user.orders.length > 0 && <Count n={user.orders.length} />}</TabsTrigger>
            <TabsTrigger value="trades">Trade history</TabsTrigger>
            <TabsTrigger value="ledger">Ledger</TabsTrigger>
            {can("payments.view") && <TabsTrigger value="payments">Pro & payments</TabsTrigger>}
            {can("payments.view") && <TabsTrigger value="payouts">Bank & withdrawals</TabsTrigger>}
            <TabsTrigger value="notifications">Notifications</TabsTrigger>
            {can("support.inbox") && <TabsTrigger value="support">Support {user.openTickets > 0 && <Count n={user.openTickets} />}</TabsTrigger>}
            <TabsTrigger value="activity">Activity</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
            {can("audit.viewOwn") && <TabsTrigger value="audit">Audit</TabsTrigger>}
          </TabsList>
        </div>
        <TabsContent value="positions" className="mt-4">
          <PositionsTab user={user} board={board} />
        </TabsContent>
        <TabsContent value="orders" className="mt-4">
          <OrdersTab user={user} />
        </TabsContent>
        <TabsContent value="trades" className="mt-4">
          <TradesTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="ledger" className="mt-4">
          <LedgerTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <PaymentsTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="payouts" className="mt-4">
          <PayoutsTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="notifications" className="mt-4">
          <NotificationsTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="support" className="mt-4">
          <SupportTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="activity" className="mt-4">
          <TimelineTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="notes" className="mt-4">
          <NotesTab accountId={accountId} />
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          <AuditTab accountId={accountId} />
        </TabsContent>
      </Tabs>

      <UserActionDialogs user={user} action={openAction} onClose={closeAction} metrics={m} />
    </>
  );
}

function useClerkInfo(accountId: Id<"accounts">) {
  const fetchInfo = useAction(api.admin.clerk.userInfo);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof fetchInfo>> | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchInfo({ accountId })
      .then((x) => live && setInfo(x))
      .catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [accountId, fetchInfo]);
  return info;
}

function Count({ n }: { n: number }) {
  return <span className="num ml-1 rounded-full bg-muted px-1.5 text-[10px]">{n}</span>;
}

function ActionsMenu({
  can,
  blocked,
  erased,
  proActive,
  onAction,
  onExport,
}: {
  can: ReturnType<typeof useMe>["can"];
  blocked: boolean;
  erased: boolean;
  proActive: boolean;
  onAction: (a: UserAction) => void;
  onExport: () => void;
}) {
  const any = ["users.block", "users.trading", "users.balance", "users.pro", "messages.send", "exports", "users.erase"].some((p) => can(p as never));
  if (!any) return null;
  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      {can("messages.send") && !erased && (
        <Button variant="outline" onClick={() => onAction("message")}>
          <MessageSquare /> Message
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>
            Actions <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {can("users.block") && !erased && (
            <>
              <DropdownMenuLabel>Account state</DropdownMenuLabel>
              {blocked ? (
                <DropdownMenuItem onSelect={() => onAction("unblock")}>
                  <UserCheck /> Unblock
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onAction("block")} className="text-destructive focus:text-destructive">
                  <Ban /> Block
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => onAction("signout")}>
                <LogOut /> Sign out of all devices
              </DropdownMenuItem>
            </>
          )}
          {can("users.trading") && (
            <DropdownMenuItem onSelect={() => onAction("leverage")}>
              <Gauge /> Change leverage
            </DropdownMenuItem>
          )}
          {can("users.balance") && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="flex items-center">
                Virtual balance <VirtualTag />
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onAction("adjust")}>
                <Wallet /> Adjust (credit / debit)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("reset")}>
                <RotateCcw /> Reset account
              </DropdownMenuItem>
            </>
          )}
          {can("users.pro") && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>XN Markets Pro</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onAction("grant")}>
                <Gift /> {proActive ? "Extend Pro" : "Grant Pro"}
              </DropdownMenuItem>
              {proActive && (
                <DropdownMenuItem onSelect={() => onAction("revoke")}>
                  <ShieldOff /> Revoke Pro
                </DropdownMenuItem>
              )}
            </>
          )}
          {(can("exports") || can("users.erase")) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Personal data (DPDP)</DropdownMenuLabel>
              {can("exports") && (
                <DropdownMenuItem onSelect={onExport}>
                  <Download /> Export user data (JSON)
                </DropdownMenuItem>
              )}
              {can("users.erase") && !erased && (
                <DropdownMenuItem onSelect={() => onAction("erase")} className="text-destructive focus:text-destructive">
                  <Trash2 /> Erase user…
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function LiveAccountCard({ cells, live, marginCall }: { cells: Array<[string, ReactNode, number | undefined]>; live: boolean; marginCall: boolean }) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <span className="flex items-center text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Account · virtual USD <VirtualTag />
        </span>
        <span className="flex items-center gap-2">
          {marginCall && <Badge variant="danger">Margin call</Badge>}
          <LiveDot live={live} label={live ? "live" : "connecting"} />
        </span>
      </div>
      <div className="grid grid-cols-2 divide-border sm:grid-cols-4 xl:grid-cols-8 xl:divide-x">
        {cells.map(([label, node, raw]) => (
          <Cell key={label} label={label} raw={raw}>
            {node}
          </Cell>
        ))}
      </div>
    </Card>
  );
}

function Cell({ label, raw, children }: { label: string; raw: number | undefined; children: ReactNode }) {
  const flash = useFlash(raw === undefined ? raw : Math.round(raw * 100));
  return (
    <div className={cn("space-y-1 px-4 py-3", flash)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold">{children}</div>
    </div>
  );
}

function TagEditor({ accountId, tags, editable }: { accountId: Id<"accounts">; tags: string[]; editable: boolean }) {
  const set = useMutation(api.admin.users.setTags);
  const [adding, setAdding] = useState("");
  const save = async (next: string[]) => {
    try {
      await set({ accountId, tags: next });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <Badge key={t} variant="outline" className="gap-1 font-normal">
          {t}
          {editable && (
            <button type="button" aria-label={`Remove tag ${t}`} onClick={() => void save(tags.filter((x) => x !== t))} className="text-muted-foreground hover:text-destructive">
              <X className="size-3" />
            </button>
          )}
        </Badge>
      ))}
      {editable && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (adding.trim()) void save([...tags, adding.trim()]).then(() => setAdding(""));
          }}
        >
          <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="+ tag" className="h-6 w-24 px-2 text-xs" aria-label="Add a tag" />
        </form>
      )}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-10 w-full max-w-2xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
