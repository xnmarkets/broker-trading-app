import type { ReactNode } from "react";
import { EnvBadge } from "./env-badge";
import { Logo } from "./logo";

/** The split layout around Clerk's sign-in and invitation sign-up. */
export function AuthFrame({ children, title, subtitle }: { children: ReactNode; title: string; subtitle: string }) {
  return (
    <main className="relative grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden border-r bg-card lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-40 -left-40 size-[520px] rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute -right-32 bottom-0 size-[420px] rounded-full bg-success/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Logo className="size-9" />
          <span className="text-lg font-semibold tracking-tight">XN Markets Admin</span>
          <EnvBadge />
        </div>
        <div className="relative max-w-md space-y-4">
          <h1 className="text-4xl font-semibold tracking-tight text-balance">Run the whole product from one console.</h1>
          <p className="text-muted-foreground text-pretty">
            Users, Pro payments, markets, messages and legal text: live, permissioned and audited. Virtual balances stay virtual;
            the only real money here is XN Markets Pro.
          </p>
        </div>
        <p className="relative text-xs text-muted-foreground">XN Markets · All in one trading app. Sign-in is by invitation only. Two-factor authentication is required.</p>
      </section>
      <section className="flex flex-col items-center justify-center gap-6 px-4 py-10">
        <div className="flex items-center gap-3 lg:hidden">
          <Logo className="size-8" />
          <span className="font-semibold">XN Markets Admin</span>
          <EnvBadge />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {children}
      </section>
    </main>
  );
}
