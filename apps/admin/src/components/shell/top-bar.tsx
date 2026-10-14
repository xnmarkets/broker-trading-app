"use client";

import { Moon, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { AlertsBell } from "./alerts-bell";
import { EnvBadge } from "./env-badge";
import { NAV, navFor } from "./nav";
import { openCommand } from "./shortcuts";

export function TopBar() {
  const pathname = usePathname();
  const item = navFor(pathname);
  const group = NAV.find((g) => g.items.includes(item!));
  const detail = item && pathname !== item.href;
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/60 md:px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <Breadcrumb className="hidden min-w-0 sm:block">
        <BreadcrumbList>
          {group && group.label !== item?.title && (
            <>
              <BreadcrumbItem className="hidden md:block">{group.label}</BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
            </>
          )}
          <BreadcrumbItem>
            {detail ? <a href={item!.href}>{item!.title}</a> : <BreadcrumbPage>{item?.title ?? "XN Markets Admin"}</BreadcrumbPage>}
          </BreadcrumbItem>
          {detail && (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Detail</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex items-center gap-1.5">
        <EnvBadge />
        <Button variant="outline" size="sm" className="h-8 w-9 justify-start gap-2 text-muted-foreground sm:w-64" onClick={openCommand}>
          <Search className="size-4" />
          <span className="hidden flex-1 text-left sm:inline">Search…</span>
          <kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[10px] sm:inline">⌘K</kbd>
        </Button>
        <AlertsBell />
        <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          {resolvedTheme === "dark" ? <Sun /> : <Moon />}
        </Button>
      </div>
    </header>
  );
}
