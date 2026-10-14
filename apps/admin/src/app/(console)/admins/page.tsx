"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useAction, useMutation, useQuery } from "convex/react";
import { Check, Loader2, Minus, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PERMISSIONS, ROLES, ROLE_LABEL, ROLE_PERMISSIONS, type Permission, type Role } from "@protrade/backend/convex/admin/permissions";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type FunctionReturnType } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";

type Row = FunctionReturnType<typeof api.admin.admins.list>[number];

const ROLE_HINT: Record<Role, string> = {
  owner: "Everything, including managing admins.",
  admin: "Everything except managing admins.",
  support: "Users, support inbox, one-to-one messages. Capped balance adjustments and Pro grants.",
  finance: "Payments, refunds, plans and coupons.",
  viewer: "Read-only dashboard, users and payments.",
};

export default function AdminsPage() {
  const me = useMe();
  const rows = useQuery(api.admin.admins.list);
  const refresh2fa = useMutation(api.admin.admins.refreshTwoFactor);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleChange, setRoleChange] = useState<{ row: Row; role: Role } | null>(null);
  const [activeChange, setActiveChange] = useState<Row | null>(null);
  const owners = (rows ?? []).filter((r) => r.role === "owner" && r.active).length;

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "name",
        header: "Admin",
        accessorKey: "name",
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5 font-medium">
              {row.original.name}
              {row.original.id === me.id && <Badge variant="outline">You</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">{row.original.email}</div>
          </div>
        ),
      },
      {
        id: "role",
        header: "Role",
        accessorKey: "role",
        cell: ({ row }) => {
          const r = row.original;
          const lastOwner = r.role === "owner" && r.active && owners <= 1;
          return (
            <Select value={r.role} disabled={lastOwner || r.id === me.id} onValueChange={(v) => setRoleChange({ row: r, role: v as Role })}>
              <SelectTrigger size="sm" className="w-32" aria-label={`Role for ${r.email}`} onClick={(e) => e.stopPropagation()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {ROLE_LABEL[role]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        },
      },
      {
        id: "state",
        header: "Status",
        accessorFn: (r) => (r.active ? (r.joined ? 2 : 1) : 0),
        cell: ({ row }) => (!row.original.active ? <Badge variant="muted">Deactivated</Badge> : row.original.joined ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Invited</Badge>),
      },
      {
        id: "2fa",
        header: "2FA",
        accessorFn: (r) => (r.twoFactor === null ? -1 : Number(r.twoFactor)),
        cell: ({ row }) => (
          <span className="flex items-center gap-1">
            {row.original.twoFactor === null ? (
              <span className="text-xs text-muted-foreground">Unknown</span>
            ) : row.original.twoFactor ? (
              <Badge variant="success">On</Badge>
            ) : (
              <Badge variant="danger">Off</Badge>
            )}
            {row.original.joined && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label="Refresh 2FA status from Clerk"
                    onClick={() =>
                      void refresh2fa({ adminId: row.original.id })
                        .then(() => toast.success("Checking Clerk…"))
                        .catch((e) => toast.error(errorMessage(e)))
                    }
                  >
                    <RefreshCw className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Refresh from Clerk</TooltipContent>
              </Tooltip>
            )}
          </span>
        ),
      },
      { id: "seen", header: "Last active", accessorKey: "lastSeenAt", cell: ({ row }) => <RelativeTime ms={row.original.lastSeenAt} className="text-xs text-muted-foreground" fallback={row.original.joined ? "never" : "not signed in yet"} /> },
      { id: "invitedBy", header: "Invited by", accessorKey: "invitedBy", cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.invitedBy ?? "bootstrap"}</span> },
      {
        id: "active",
        header: "Access",
        accessorKey: "active",
        cell: ({ row }) => {
          const r = row.original;
          const lastOwner = r.role === "owner" && r.active && owners <= 1;
          return <Switch checked={r.active} disabled={lastOwner || r.id === me.id} aria-label={`${r.active ? "Deactivate" : "Reactivate"} ${r.email}`} onCheckedChange={() => setActiveChange(r)} />;
        },
      },
    ],
    [me.id, owners, refresh2fa],
  );

  if (!me.can("admins.manage")) return null;
  return (
    <>
      <PageHeader
        title="Admins & roles"
        description="Who can use this console. Invites go out by email from Clerk; every admin signs in with a password and an authenticator app."
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus /> Invite admin
          </Button>
        }
      />
      <div className="space-y-6">
        <DataTable<Row> id="admins" columns={columns} data={rows} getRowId={(r) => r.id} savedViews={false} empty={{ icon: ShieldCheck, title: "No admins", body: "Run admin/bootstrap:createOwner once to create the first Owner." }} />
        <RoleMatrix />
      </div>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      {roleChange && <RoleDialog change={roleChange} onClose={() => setRoleChange(null)} />}
      {activeChange && <ActiveDialog row={activeChange} onClose={() => setActiveChange(null)} />}
    </>
  );
}

function RoleDialog({ change, onClose }: { change: { row: Row; role: Role }; onClose: () => void }) {
  const run = useMutation(api.admin.admins.changeRole);
  const { row, role } = change;
  const gained = ROLE_PERMISSIONS[role].filter((p) => !ROLE_PERMISSIONS[row.role as Role].includes(p));
  const lost = ROLE_PERMISSIONS[row.role as Role].filter((p) => !ROLE_PERMISSIONS[role].includes(p));
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Make ${row.name} ${ROLE_LABEL[role]}`}
      description={ROLE_HINT[role]}
      confirmLabel="Change role"
      destructive={lost.length > gained.length}
      preview={
        <div className="space-y-1.5 text-xs">
          {gained.length > 0 && (
            <p>
              <span className="font-medium text-success">Gains:</span> {gained.map((p) => PERMISSIONS[p]).join("; ")}.
            </p>
          )}
          {lost.length > 0 && (
            <p>
              <span className="font-medium text-destructive">Loses:</span> {lost.map((p) => PERMISSIONS[p]).join("; ")}.
            </p>
          )}
          <p className="text-muted-foreground">Applies on their next request; no sign-out needed.</p>
        </div>
      }
      successMessage="Role changed"
      onConfirm={(reason) => run({ adminId: row.id, role, reason })}
    />
  );
}

function ActiveDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const run = useMutation(api.admin.admins.setActive);
  const next = !row.active;
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={next ? `Reactivate ${row.name}` : `Deactivate ${row.name}`}
      confirmLabel={next ? "Reactivate" : "Deactivate"}
      destructive={!next}
      preview={next ? <>{row.email} can use the console again with their {ROLE_LABEL[row.role as Role]} role.</> : <>{row.email} loses access immediately and sees “Your admin access is turned off”. Their audit history stays.</>}
      successMessage={next ? "Admin reactivated" : "Admin deactivated"}
      onConfirm={(reason) => run({ adminId: row.id, active: next, reason })}
    />
  );
}

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const invite = useAction(api.admin.admins.invite);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("support");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await invite({ email, name, role });
      if (r.invitationSent) toast.success(`Invitation sent to ${email}`, { description: r.message });
      else toast.warning("Admin added, but no email was sent", { description: r.message });
      setEmail("");
      setName("");
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite an admin</DialogTitle>
          <DialogDescription>They get a Clerk invitation email, set a password and an authenticator app, and land here with this role.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="inv-name">Name</Label>
            <Input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-email">Work email</Label>
            <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as Role)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ROLE_HINT[role]}</p>
          </div>
          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !email || name.trim().length < 2}>
              {busy && <Loader2 className="animate-spin" />} Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RoleMatrix() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Role matrix</CardTitle>
        <CardDescription>Enforced on the server for every request. Support can adjust virtual balances up to $100,000 and grant Pro for up to 30 days at a time.</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Permission</TableHead>
              {ROLES.map((r) => (
                <TableHead key={r} className="text-center">
                  {ROLE_LABEL[r]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(Object.keys(PERMISSIONS) as Permission[]).map((p) => (
              <TableRow key={p}>
                <TableCell className="text-sm">{PERMISSIONS[p]}</TableCell>
                {ROLES.map((r) => (
                  <TableCell key={r} className="text-center">
                    {ROLE_PERMISSIONS[r].includes(p) ? <Check className="mx-auto size-4 text-success" aria-label="Allowed" /> : <Minus className="mx-auto size-4 text-muted-foreground/50" aria-label="Not allowed" />}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
