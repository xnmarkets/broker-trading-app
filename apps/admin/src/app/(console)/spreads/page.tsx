"use client";

import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO } from "@protrade/shared";
import { useQuery } from "convex/react";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo } from "react";
import { PageHeader } from "@/components/common/page-header";
import { LiveDot } from "@/components/common/states";
import { ClientsTab } from "@/components/spreads/clients-tab";
import { GlobalTab } from "@/components/spreads/global-tab";
import { GroupsTab } from "@/components/spreads/groups-tab";
import { HistoryTab } from "@/components/spreads/history-tab";
import { baseSpecOf } from "@/components/spreads/lib";
import { SymbolSpreadsTab } from "@/components/spreads/symbols-tab";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBoard } from "@/hooks/use-board";
import { api } from "@/lib/convex";

const TABS = ["global", "symbols", "groups", "clients", "history"] as const;
const UNITS = ["points", "pips"] as const;

/** Master Admin → Spread control. */
export default function SpreadsPage() {
  const [q, setQ] = useQueryStates({
    tab: parseAsStringLiteral(TABS).withDefault("global"),
    type: parseAsStringLiteral(ACCOUNT_TYPES).withDefault("standard"),
    unit: parseAsStringLiteral(UNITS).withDefault("points"),
    client: parseAsString,
    group: parseAsString,
  });
  const board = useBoard();
  const global = useQuery(api.admin.spreads.global, {});
  const groups = useQuery(api.admin.spreads.groups, {});
  const symbols = useQuery(api.admin.markets.symbols, {});
  const specs = useMemo(() => (symbols ?? []).map(baseSpecOf), [symbols]);
  const view = { type: q.type, unit: q.unit };
  return (
    <>
      <PageHeader
        title="Spread control"
        description="The spread clients trade at. The first one set applies: the client’s own, then their group’s, then the global spread. A symbol’s minimum and maximum always hold."
        actions={<LiveDot live={board?.feed.connected ?? false} label={board?.feed.connected ? "Feed connected" : "Feed offline"} />}
      />
      <Tabs value={q.tab} onValueChange={(v) => void setQ({ tab: v as (typeof TABS)[number], client: null, group: null })}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="global">Global</TabsTrigger>
            <TabsTrigger value="symbols">Symbols</TabsTrigger>
            <TabsTrigger value="groups">Groups</TabsTrigger>
            <TabsTrigger value="clients">Clients</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>
          {q.tab !== "history" && (
            <div className="flex items-center gap-2">
              <Select value={q.type} onValueChange={(v) => void setQ({ type: v as (typeof ACCOUNT_TYPES)[number] })}>
                <SelectTrigger className="w-40" aria-label="Show spreads for account type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACCOUNT_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {ACCOUNT_TYPE_INFO[t].name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={q.unit} onValueChange={(v) => void setQ({ unit: v as (typeof UNITS)[number] })}>
                <SelectTrigger className="w-28" aria-label="Show spreads in">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="points">points</SelectItem>
                  <SelectItem value="pips">pips</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        {!global || !groups || !symbols ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <>
            <TabsContent value="global">
              <GlobalTab global={global} symbols={symbols} specs={specs} board={board} view={view} />
            </TabsContent>
            <TabsContent value="symbols">
              <SymbolSpreadsTab global={global} symbols={symbols} specs={specs} board={board} view={view} />
            </TabsContent>
            <TabsContent value="groups">
              <GroupsTab global={global} groups={groups} specs={specs} board={board} view={view} onShowClients={(g) => void setQ({ tab: "clients", group: g.id, client: null })} />
            </TabsContent>
            <TabsContent value="clients">
              <ClientsTab global={global} groups={groups} specs={specs} board={board} view={view} clientId={q.client} onClient={(client) => void setQ({ client })} groupId={q.group} onGroup={(group) => void setQ({ group })} />
            </TabsContent>
            <TabsContent value="history">
              <HistoryTab />
            </TabsContent>
          </>
        )}
      </Tabs>
    </>
  );
}
