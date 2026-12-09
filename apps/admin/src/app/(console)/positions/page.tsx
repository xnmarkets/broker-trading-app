"use client";

import { useQuery } from "convex/react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { PageHeader } from "@/components/common/page-header";
import { CorrectionsTable } from "@/components/positions/corrections-table";
import { ExposureTable } from "@/components/positions/exposure-table";
import { PositionsTable } from "@/components/positions/positions-table";
import { SymbolTrading } from "@/components/positions/symbol-trading";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBoard } from "@/hooks/use-board";
import { api } from "@/lib/convex";

const TABS = ["positions", "exposure", "corrections", "symbols"] as const;

/** Master Admin → Position Management → Full Control. */
export default function PositionControlPage() {
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("positions"));
  const board = useBoard();
  const pending = useQuery(api.admin.positions.pendingCount);
  return (
    <>
      <PageHeader
        title="Position Management · Full control"
        description="Monitor and manage every client position. Direct actions execute at the live price and show their result only once the engine confirms it. Entry-price, volume and accounting corrections need a second admin's approval and never overwrite the original execution."
      />
      <Tabs value={tab} onValueChange={(v) => void setTab(v as (typeof TABS)[number])}>
        <TabsList className="mb-4">
          <TabsTrigger value="positions">Positions</TabsTrigger>
          <TabsTrigger value="exposure">Client exposure</TabsTrigger>
          <TabsTrigger value="corrections">
            Corrections
            {pending ? <Badge className="ml-1.5 h-5 px-1.5">{pending}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="symbols">Symbol trading</TabsTrigger>
        </TabsList>
        <TabsContent value="positions">
          <PositionsTable board={board} />
        </TabsContent>
        <TabsContent value="exposure">
          <ExposureTable />
        </TabsContent>
        <TabsContent value="corrections">
          <CorrectionsTable />
        </TabsContent>
        <TabsContent value="symbols">
          <SymbolTrading />
        </TabsContent>
      </Tabs>
    </>
  );
}
