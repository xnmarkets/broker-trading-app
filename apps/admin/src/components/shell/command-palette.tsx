"use client";

import { useQuery } from "convex/react";
import { Ban, CreditCard, Gift, LifeBuoy, MessageSquare, User, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { api } from "@/lib/convex";
import { inr } from "@/lib/format";
import { useDebounced } from "@/hooks/use-debounced";
import { useMe } from "./me";
import { ALL_NAV } from "./nav";

type Pending = { label: string; action: string } | null;

const ACTIONS = [
  { label: "Block user…", action: "block", icon: Ban, permission: "users.block" as const },
  { label: "Adjust virtual balance…", action: "adjust", icon: Wallet, permission: "users.balance" as const },
  { label: "Grant Pro…", action: "grant", icon: Gift, permission: "users.pro" as const },
  { label: "Message user…", action: "message", icon: MessageSquare, permission: "messages.send" as const },
];

/** ⌘K: jump to any user, payment, ticket or page, and run quick actions on a user. */
export function CommandPalette() {
  const router = useRouter();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const term = useDebounced(q.trim(), 200);
  const results = useQuery(api.admin.search.search, open && term.length >= 2 ? { q: term } : "skip");

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("pt:command", onOpen);
    return () => window.removeEventListener("pt:command", onOpen);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQ("");
    setPending(null);
    router.push(href);
  };
  const pages = ALL_NAV.filter((p) => me.can(p.permission));

  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setPending(null);
      }}
      title="Search"
      description="Find users, payments, tickets and pages"
      shouldFilter={!term || term.length < 2}
    >
      <CommandInput
        placeholder={pending ? `${pending.label} Find the user by phone or account #` : "Search by phone, account #, order or payment id, or a page…"}
        value={q}
        onValueChange={setQ}
      />
      <CommandList>
        <CommandEmpty>{term.length >= 2 && results === undefined ? "Searching…" : "No matches. Try an account number, phone digits or an order_/pay_ id."}</CommandEmpty>
        {results && results.users.length > 0 && (
          <CommandGroup heading={pending ? `${pending.label.replace("…", "")}: pick a user` : "Users"}>
            {results.users.map((u) => (
              <CommandItem key={u.id} value={`user ${u.number} ${u.phone}`} onSelect={() => go(`/users/${u.id}${pending ? `?action=${pending.action}` : ""}`)}>
                <User />
                <span className="num">#{u.number}</span>
                <span className="text-muted-foreground">{u.phone}</span>
                {u.status === "BLOCKED" && <CommandShortcut className="text-destructive">blocked</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!pending && results && results.payments.length > 0 && (
          <CommandGroup heading="Payments">
            {results.payments.map((p) => (
              <CommandItem key={p.id} value={`payment ${p.orderId} ${p.paymentId ?? ""}`} onSelect={() => go(`/payments/${p.id}`)}>
                <CreditCard />
                <span className="num">{p.paymentId ?? p.orderId}</span>
                <CommandShortcut className="num">{inr(p.amount)}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!pending && results && results.tickets.length > 0 && (
          <CommandGroup heading="Tickets">
            {results.tickets.map((t) => (
              <CommandItem key={t.id} value={`ticket ${t.id} ${t.subject}`} onSelect={() => go(`/support/${t.id}`)}>
                <LifeBuoy />
                {t.subject}
                <CommandShortcut>{t.status}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!pending && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Quick actions">
              {ACTIONS.filter((a) => me.can(a.permission)).map((a) => (
                <CommandItem
                  key={a.action}
                  value={`action ${a.label}`}
                  onSelect={() => {
                    setPending({ label: a.label, action: a.action });
                    setQ("");
                  }}
                >
                  <a.icon />
                  {a.label}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Pages">
              {pages.map((p) => (
                <CommandItem key={p.href} value={`page ${p.title} ${p.keywords ?? ""}`} onSelect={() => go(p.href)}>
                  <p.icon />
                  {p.title}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
