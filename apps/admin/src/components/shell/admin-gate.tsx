"use client";

import { SignOutButton, useClerk } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { LockKeyhole, LogOut } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";
import { Logo } from "./logo";
import { MeProvider } from "./me";

/**
 * Renders the console only for an active admin. Waits for Convex to accept the Clerk token, then
 * asks `admin.me` for the role. Anyone else sees "No access" with a sign-out button.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.admin.me.me, isAuthenticated ? {} : "skip");
  const touch = useMutation(api.admin.me.touch);
  const clerk = useClerk();

  useEffect(() => {
    if (!isAuthenticated) return;
    void touch({}).catch(() => {});
    const id = setInterval(() => void touch({}).catch(() => {}), 5 * 60_000);
    return () => clearInterval(id);
  }, [isAuthenticated, touch]);

  if (isLoading || (isAuthenticated && me === undefined)) return <ShellSkeleton />;
  if (!isAuthenticated) {
    return (
      <NoAccess
        title="Couldn't verify your session"
        body="Convex didn't accept the sign-in token. The XN Markets Admin Clerk app may not have the Convex integration activated, or CLERK_ADMIN_JWT_ISSUER_DOMAIN isn't set on this deployment."
        action={<Button onClick={() => void clerk.signOut({ redirectUrl: "/sign-in" })}>Sign out</Button>}
      />
    );
  }
  if (me && me.status === "ok") return <MeProvider value={me}>{children}</MeProvider>;
  const email = me && "email" in me ? me.email : null;
  return (
    <NoAccess
      title={me?.status === "inactive" ? "Your admin access is turned off" : "No access"}
      body={
        me?.status === "inactive"
          ? "An Owner deactivated this admin account. Ask them to reactivate it."
          : `${email ?? "This account"} isn't a XN Markets admin. Ask an Owner to invite this email from Admins & roles.`
      }
      action={
        <SignOutButton redirectUrl="/sign-in">
          <Button variant="outline">
            <LogOut /> Sign out
          </Button>
        </SignOutButton>
      }
    />
  );
}

function NoAccess({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-xl bg-muted">
          <LockKeyhole className="size-5 text-muted-foreground" />
        </div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">{body}</p>
        <div className="mt-6 flex justify-center">{action}</div>
      </div>
    </main>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="hidden w-64 border-r bg-sidebar p-4 md:block">
        <div className="mb-8 flex items-center gap-2">
          <Logo className="size-8" />
          <Skeleton className="h-4 w-28" />
        </div>
        {Array.from({ length: 9 }).map((_, i) => (
          <Skeleton key={i} className="mb-3 h-7 w-full" />
        ))}
      </div>
      <div className="flex-1 p-6">
        <Skeleton className="mb-6 h-8 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
