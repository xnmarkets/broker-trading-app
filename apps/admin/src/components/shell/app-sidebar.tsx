"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { api } from "@/lib/convex";
import { EnvBadge } from "./env-badge";
import { Logo } from "./logo";
import { useMe } from "./me";
import { NAV, navFor } from "./nav";
import { UserMenu } from "./user-menu";

export function AppSidebar() {
  const pathname = usePathname();
  const me = useMe();
  const active = navFor(pathname);
  const counts = useQuery(api.admin.support.counts, me.can("support.inbox") ? {} : "skip");
  const kyc = useQuery(api.admin.kyc.counts, me.can("kyc.review") ? {} : "skip");
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="XN Markets Admin">
              <Link href="/">
                <Logo className="size-8" />
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold tracking-tight">XN Markets Admin</span>
                  <span className="truncate text-xs text-muted-foreground">{me.deployment}</span>
                </div>
                <EnvBadge />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {NAV.map((group) => {
          const items = group.items.filter((i) => me.can(i.permission));
          if (items.length === 0) return null;
          return (
            <SidebarGroup key={group.label} className="py-1">
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarMenu>
                {items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active?.href === item.href} tooltip={item.title}>
                      <Link href={item.href}>
                        <item.icon />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                    {item.href === "/support" && counts && counts.open > 0 ? <SidebarMenuBadge className="num">{counts.open}</SidebarMenuBadge> : null}
                    {item.href === "/kyc" && kyc && kyc.pending > 0 ? <SidebarMenuBadge className="num">{kyc.pending}</SidebarMenuBadge> : null}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
