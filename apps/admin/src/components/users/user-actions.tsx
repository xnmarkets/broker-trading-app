"use client";

import { useAction, useMutation } from "convex/react";
import { LIMITS, type Role } from "@protrade/backend/convex/admin/permissions";
import { useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualTag } from "@/components/common/money";
import { useMe } from "@/components/shell/me";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { downloadBlob } from "@/lib/csv";
import { date, DAY_MS, usd } from "@/lib/format";
import { useNow } from "@/hooks/use-now";

export type UserDetail = NonNullable<FunctionReturnType<typeof api.admin.users.get>>;
export type UserAction = "block" | "unblock" | "signout" | "leverage" | "adjust" | "reset" | "grant" | "revoke" | "message" | "erase";

/** All account-level actions for the user detail page. Each previews its effect and needs a reason. */
export function UserActionDialogs({ user, action, onClose, metrics }: { user: UserDetail; action: UserAction | null; onClose: () => void; metrics: { equity: number } | null }) {
  const id = user.row.id;
  const close = (o: boolean) => !o && onClose();
  switch (action) {
    case "block":
      return <BlockDialog id={id} number={user.row.number} block onClose={close} />;
    case "unblock":
      return <BlockDialog id={id} number={user.row.number} block={false} onClose={close} />;
    case "signout":
      return <SignOutDialog id={id} onClose={close} />;
    case "leverage":
      return <LeverageDialog id={id} current={user.row.leverage} options={user.leverageOptions} onClose={close} />;
    case "adjust":
      return <AdjustDialog id={id} balance={user.row.balance} cap={user.maxVirtualBalance} onClose={close} />;
    case "reset":
      return <ResetDialog id={id} balance={user.row.balance} positions={user.row.positions.length} orders={user.orders.length} starting={user.startingBalance} equity={metrics?.equity ?? null} onClose={close} />;
    case "grant":
      return <GrantProDialog id={id} proUntil={user.row.proUntil} onClose={close} />;
    case "revoke":
      return <RevokeProDialog id={id} proUntil={user.row.proUntil} onClose={close} />;
    case "message":
      return <MessageDialog id={id} onClose={close} />;
    case "erase":
      return <EraseDialog id={id} number={user.row.number} onClose={close} />;
    default:
      return null;
  }
}

type Close = (o: boolean) => void;

function BlockDialog({ id, number, block, onClose }: { id: Id<"accounts">; number: string; block: boolean; onClose: Close }) {
  const run = useMutation(block ? api.admin.users.block : api.admin.users.unblock);
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title={block ? `Block #${number}` : `Unblock #${number}`}
      destructive={block}
      confirmLabel={block ? "Block account" : "Unblock account"}
      preview={
        block ? (
          <ul className="list-disc space-y-0.5 pl-4">
            <li>New orders are rejected at once; open positions stay until closed.</li>
            <li>The user can’t buy Pro and sees “Your account is blocked, contact support”.</li>
            <li>They’re banned in Clerk, which signs them out on every device.</li>
          </ul>
        ) : (
          <>Trading and Pro purchases work again, and the Clerk ban is lifted so they can sign in.</>
        )
      }
      onConfirm={(reason) => run({ accountId: id, reason })}
      successMessage={block ? "Account blocked" : "Account unblocked"}
    />
  );
}

function SignOutDialog({ id, onClose }: { id: Id<"accounts">; onClose: Close }) {
  const run = useMutation(api.admin.users.signOutEverywhere);
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Sign out of all devices"
      confirmLabel="Sign out everywhere"
      preview="Every active Clerk session for this user is revoked. They can sign in again with their phone number."
      onConfirm={(reason) => run({ accountId: id, reason })}
      successMessage="Sign-out requested"
    />
  );
}

function LeverageDialog({ id, current, options, onClose }: { id: Id<"accounts">; current: number; options: number[]; onClose: Close }) {
  const run = useMutation(api.admin.users.setLeverage);
  const [lev, setLev] = useState(String(current));
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Change leverage"
      confirmLabel="Change leverage"
      disabled={Number(lev) === current}
      preview={<>Leverage goes from 1:{current} to 1:{lev}. It applies to new positions; per-symbol caps still limit it.</>}
      onConfirm={(reason) => run({ accountId: id, leverage: Number(lev), reason })}
      successMessage="Leverage changed"
    >
      <div className="space-y-1.5">
        <Label>Leverage</Label>
        <Select value={lev} onValueChange={setLev}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o} value={String(o)}>
                1:{o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </ActionDialog>
  );
}

function AdjustDialog({ id, balance, cap, onClose }: { id: Id<"accounts">; balance: string; cap: string; onClose: Close }) {
  const me = useMe();
  const run = useMutation(api.admin.users.adjustBalance);
  const [dir, setDir] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const limit = LIMITS[me.role as Role].maxAdjustUsd;
  const n = Number(amount);
  const valid = /^\d{1,9}(\.\d{1,2})?$/.test(amount) && n > 0;
  const signed = dir === "credit" ? n : -n;
  const after = Number(balance) + signed;
  const overLimit = limit !== null && n > limit;
  const bad = after < 0 || after > Number(cap);
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Adjust virtual balance"
      description="A virtual credit or debit, recorded in the ledger as a support adjustment. It is never linked to a payment and has no monetary value."
      confirmLabel={dir === "credit" ? "Credit virtual USD" : "Debit virtual USD"}
      destructive={dir === "debit"}
      disabled={!valid || overLimit || bad}
      preview={
        valid ? (
          <>
            Balance goes from <b className="num">{usd(balance)}</b> to <b className="num">{usd(after)}</b> <VirtualTag />
            {bad && <div className="mt-1 text-destructive">{after < 0 ? "A debit can't go below $0." : `The max virtual balance is ${usd(cap)}.`}</div>}
            {overLimit && <div className="mt-1 text-destructive">Your role can adjust at most {usd(limit!)} per action.</div>}
          </>
        ) : (
          "Enter an amount."
        )
      }
      onConfirm={(reason) => run({ accountId: id, amount: signed.toFixed(2), reason })}
      successMessage="Virtual balance adjusted"
    >
      <RadioGroup value={dir} onValueChange={(v) => setDir(v as "credit" | "debit")} className="flex gap-4">
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="credit" /> Credit
        </label>
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="debit" /> Debit
        </label>
      </RadioGroup>
      <div className="space-y-1.5">
        <Label htmlFor="adj-amount">
          Amount <span className="text-muted-foreground">(virtual USD)</span>
        </Label>
        <div className="relative">
          <span className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">$</span>
          <Input id="adj-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} className="num pl-6" autoFocus />
        </div>
        {limit !== null && <p className="text-xs text-muted-foreground">Your role’s limit: {usd(limit)} per action.</p>}
      </div>
    </ActionDialog>
  );
}

function ResetDialog({ id, balance, positions, orders, starting, equity, onClose }: { id: Id<"accounts">; balance: string; positions: number; orders: number; starting: string; equity: number | null; onClose: Close }) {
  const run = useMutation(api.admin.users.resetBalance);
  const [to, setTo] = useState(starting);
  const valid = /^\d{1,9}(\.\d{1,2})?$/.test(to);
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Reset virtual account"
      destructive
      confirmLabel="Reset account"
      disabled={!valid}
      preview={
        <ul className="list-disc space-y-0.5 pl-4">
          <li>
            Closes {positions} open position{positions === 1 ? "" : "s"} at the last price{equity !== null && positions > 0 ? ` (equity now ${usd(equity)})` : ""} and cancels {orders} pending order{orders === 1 ? "" : "s"}.
          </li>
          <li>
            Balance goes from <span className="num">{usd(balance)}</span> to <span className="num">{valid ? usd(to) : "…"}</span> <VirtualTag />
          </li>
        </ul>
      }
      onConfirm={(reason) => run({ accountId: id, balance: to, reason })}
      successMessage="Account reset"
    >
      <div className="space-y-1.5">
        <Label htmlFor="reset-to">
          New balance <span className="text-muted-foreground">(virtual USD)</span>
        </Label>
        <Input id="reset-to" value={to} onChange={(e) => setTo(e.target.value.replace(/[^\d.]/g, ""))} className="num w-48" />
      </div>
    </ActionDialog>
  );
}

function GrantProDialog({ id, proUntil, onClose }: { id: Id<"accounts">; proUntil: number | null; onClose: Close }) {
  const me = useMe();
  const run = useMutation(api.admin.users.grantPro);
  const cap = LIMITS[me.role as Role].maxProGrantDays;
  const [days, setDays] = useState("7");
  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= 3650 && (cap === null || n <= cap);
  const now = useNow(60_000);
  const base = proUntil && proUntil > now ? proUntil : now;
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Grant Pro (courtesy)"
      description="Free Pro days from support. Not linked to any payment."
      confirmLabel="Grant Pro"
      disabled={!valid}
      preview={
        valid ? (
          <>
            Pro will run until <b>{date(base + n * DAY_MS)}</b>
            {proUntil && proUntil > now ? <> instead of {date(proUntil)}</> : null}. The user gets an in-app notification.
          </>
        ) : (
          `Enter 1–${cap ?? 3650} days.`
        )
      }
      onConfirm={(reason) => run({ accountId: id, days: n, reason })}
      successMessage="Pro granted"
    >
      <div className="space-y-1.5">
        <Label htmlFor="grant-days">Days</Label>
        <div className="flex flex-wrap gap-2">
          <Input id="grant-days" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} className="num w-24" autoFocus />
          {[7, 14, 30, 365].filter((d) => cap === null || d <= cap).map((d) => (
            <button key={d} type="button" onClick={() => setDays(String(d))} className="rounded-md border px-2 text-xs hover:bg-accent">
              {d === 365 ? "1 year" : `${d} days`}
            </button>
          ))}
        </div>
        {cap !== null && <p className="text-xs text-muted-foreground">Your role can grant up to {cap} days per action.</p>}
      </div>
    </ActionDialog>
  );
}

function RevokeProDialog({ id, proUntil, onClose }: { id: Id<"accounts">; proUntil: number | null; onClose: Close }) {
  const run = useMutation(api.admin.users.revokePro);
  const now = useNow(60_000);
  const remaining = proUntil ? Math.max(0, Math.ceil((proUntil - now) / DAY_MS)) : 0;
  const [mode, setMode] = useState<"all" | "days">("all");
  const [days, setDays] = useState("7");
  const n = Number(days);
  const until = mode === "all" ? now : Math.max(now, (proUntil ?? now) - n * DAY_MS);
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Revoke Pro"
      destructive
      confirmLabel="Revoke"
      disabled={!proUntil || proUntil <= now || (mode === "days" && !(n >= 1))}
      preview={proUntil && proUntil > now ? <>Pro will end on <b>{date(until)}</b> instead of {date(proUntil)}. No refund is made; use Payments → Refund for that.</> : "Pro isn't active."}
      onConfirm={(reason) => run({ accountId: id, reason, ...(mode === "days" ? { days: n } : {}) })}
      successMessage="Pro revoked"
    >
      <RadioGroup value={mode} onValueChange={(v) => setMode(v as "all" | "days")} className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="all" /> End Pro now ({remaining} day{remaining === 1 ? "" : "s"} left)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="days" /> Remove
          <Input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} className="num h-8 w-20" disabled={mode !== "days"} /> days
        </label>
      </RadioGroup>
    </ActionDialog>
  );
}

export const APP_ROUTES = [
  { value: "none", label: "No link" },
  { value: "/", label: "Home" },
  { value: "/markets", label: "Markets" },
  { value: "/pro", label: "XN Markets Pro" },
  { value: "/performance", label: "Performance (Pro)" },
  { value: "/wallet", label: "Wallet" },
  { value: "/notifications", label: "Inbox" },
  { value: "/settings", label: "Settings" },
  { value: "/support", label: "Help & feedback" },
];

function MessageDialog({ id, onClose }: { id: Id<"accounts">; onClose: Close }) {
  const run = useMutation(api.admin.users.sendMessage);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [route, setRoute] = useState("none");
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Send an in-app message"
      description="Appears in the user's inbox. Account notices and product news only: never investment advice or tips."
      requireReason={false}
      confirmLabel="Send"
      disabled={title.trim().length < 2 || body.trim().length < 2}
      onConfirm={() => run({ accountId: id, title, body, ...(route !== "none" ? { route } : {}) })}
      successMessage="Message sent"
    >
      <div className="space-y-1.5">
        <Label htmlFor="msg-title">Title</Label>
        <Input id="msg-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoFocus />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="msg-body">Message</Label>
        <Textarea id="msg-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={4} />
      </div>
      <div className="space-y-1.5">
        <Label>Opens</Label>
        <Select value={route} onValueChange={setRoute}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {APP_ROUTES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </ActionDialog>
  );
}

function EraseDialog({ id, number, onClose }: { id: Id<"accounts">; number: string; onClose: Close }) {
  const run = useMutation(api.admin.users.erase);
  const [typed, setTyped] = useState("");
  return (
    <ActionDialog
      open
      onOpenChange={onClose}
      title="Erase this user (DPDP)"
      destructive
      confirmLabel="Erase permanently"
      disabled={typed.trim() !== number}
      preview={
        <ul className="list-disc space-y-0.5 pl-4">
          <li>The phone number is removed and the Clerk user is deleted.</li>
          <li>Notifications, notes and the user’s support messages are deleted.</li>
          <li>Trades, ledger and payments stay, linked to account #{number} only.</li>
          <li>The account is blocked. This can’t be undone.</li>
        </ul>
      }
      onConfirm={(reason) => run({ accountId: id, confirmNumber: typed, reason })}
      successMessage="User erased"
    >
      <div className="space-y-1.5">
        <Label htmlFor="erase-confirm">
          Type the account number <span className="font-mono font-semibold">{number}</span> to confirm
        </Label>
        <Input id="erase-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} className="num" autoComplete="off" />
      </div>
    </ActionDialog>
  );
}

/** Downloads everything stored about the user as JSON (data-access request). Audited. */
export function useExportUserData(id: Id<"accounts">, number: string) {
  const exportData = useAction(api.admin.users.exportData);
  return async () => {
    const t = toast.loading("Collecting the user's data…");
    try {
      const json = await exportData({ accountId: id });
      downloadBlob(`xn-markets-user-${number}.json`, new Blob([json], { type: "application/json" }));
      toast.success("Data export downloaded", { id: t, description: "Recorded in the audit log." });
    } catch (e) {
      const { errorMessage } = await import("@/lib/errors");
      toast.error(errorMessage(e), { id: t });
    }
  };
}
