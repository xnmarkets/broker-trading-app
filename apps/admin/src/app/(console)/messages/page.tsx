"use client";

import { parseAsStringLiteral, useQueryState } from "nuqs";
import { PageHeader } from "@/components/common/page-header";
import { Announcements } from "@/components/messages/announcements";
import { Compose } from "@/components/messages/compose";
import { History } from "@/components/messages/history";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = ["compose", "history", "announcements"] as const;

export default function MessagesPage() {
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("compose"));
  return (
    <>
      <PageHeader title="Notifications & announcements" description="In-app messages to one user or a segment, and banners on the app's Home screen. No push notifications yet." />
      <Tabs value={tab} onValueChange={(v) => void setTab(v as (typeof TABS)[number])}>
        <TabsList className="mb-4">
          <TabsTrigger value="compose">Compose</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="announcements">Announcements</TabsTrigger>
        </TabsList>
        <TabsContent value="compose">
          <Compose onSent={() => void setTab("history")} />
        </TabsContent>
        <TabsContent value="history">
          <History />
        </TabsContent>
        <TabsContent value="announcements">
          <Announcements />
        </TabsContent>
      </Tabs>
    </>
  );
}
