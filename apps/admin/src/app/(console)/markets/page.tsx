"use client";

import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { PageHeader } from "@/components/common/page-header";
import { LiveDot } from "@/components/common/states";
import { ExecutionsTab } from "@/components/markets/executions-tab";
import { ExposureTab } from "@/components/markets/exposure-tab";
import { FeedTab } from "@/components/markets/feed-tab";
import { RiskTab } from "@/components/markets/risk-tab";
import { SymbolsTab } from "@/components/markets/symbols-tab";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBoard } from "@/hooks/use-board";

const TABS = ["symbols", "exposure", "executions", "risk", "feed"] as const;

export default function MarketsPage() {
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("symbols"));
  const board = useBoard();
  return (
    <>
      <PageHeader
        title="Markets & risk"
        description="Symbol pricing and limits, what users hold, every fill with its quote, margin events, and the market-data feed."
        actions={
          <>
            <LiveDot live={board?.feed.connected ?? false} label={board?.feed.connected ? "Feed connected" : "Feed offline"} />
            <Button variant="outline" asChild>
              <Link href="/markets/positions">All positions & orders</Link>
            </Button>
          </>
        }
      />
      <Tabs value={tab} onValueChange={(v) => void setTab(v as (typeof TABS)[number])}>
        <TabsList className="mb-4">
          <TabsTrigger value="symbols">Symbols</TabsTrigger>
          <TabsTrigger value="exposure">Exposure</TabsTrigger>
          <TabsTrigger value="executions">Executions</TabsTrigger>
          <TabsTrigger value="risk">Risk events</TabsTrigger>
          <TabsTrigger value="feed">Feed tools</TabsTrigger>
        </TabsList>
        <TabsContent value="symbols">
          <SymbolsTab board={board} />
        </TabsContent>
        <TabsContent value="exposure">
          <ExposureTab />
        </TabsContent>
        <TabsContent value="executions">
          <ExecutionsTab />
        </TabsContent>
        <TabsContent value="risk">
          <RiskTab />
        </TabsContent>
        <TabsContent value="feed">
          <FeedTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
