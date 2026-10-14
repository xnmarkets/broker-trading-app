"use client";

import { Suspense, type ReactNode } from "react";
import { AdminGate } from "@/components/shell/admin-gate";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { CommandPalette } from "@/components/shell/command-palette";
import { Shortcuts } from "@/components/shell/shortcuts";
import { TopBar } from "@/components/shell/top-bar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <AdminGate>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <TopBar />
          <div className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-6 lg:px-8">
            <Suspense>{children}</Suspense>
          </div>
        </SidebarInset>
        <CommandPalette />
        <Shortcuts />
      </SidebarProvider>
    </AdminGate>
  );
}
