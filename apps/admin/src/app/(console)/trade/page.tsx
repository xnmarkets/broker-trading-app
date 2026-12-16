"use client";

import { ACCOUNT_TYPE_INFO } from "@protrade/shared";
import { useQuery } from "convex/react";
import { parseAsString, useQueryState } from "nuqs";
import { ClientPicker } from "@/components/common/client-picker";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { useMe } from "@/components/shell/me";
import { OrderForm } from "@/components/trade/order-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useBoard } from "@/hooks/use-board";
import { api, type Id } from "@/lib/convex";

/** Master Admin → Position Management → Place order: trade execution on a client's account. */
export default function TradePage() {
  const me = useMe();
  const allowed = me.can("trading.execute");
  const [accountId, setAccountId] = useQueryState("account", parseAsString);
  const [symbol, setSymbol] = useQueryState("symbol", parseAsString.withDefault("XAUUSD"));
  // The symbol being traded streams first, even when the client isn't in the app.
  const board = useBoard(accountId ? [symbol] : []);
  const client = useQuery(api.admin.trading.accounts, allowed && accountId ? { accountId: accountId as Id<"accounts"> } : "skip");
  if (!allowed) return <ErrorState title="You can’t place orders" body="Only Owners and Admins can place orders on a client’s account." />;
  // Any of the client's wallets opens them; trade on that one if it can, else on the first that can.
  const account = client ? (client.accounts.find((a) => a.id === accountId) ?? client.accounts.find((a) => a.blocked === null) ?? client.accounts[0]) : undefined;
  return (
    <>
      <PageHeader title="Place order" description="Buy or sell on a client’s trading account. Orders go through the same engine as the client’s own: live price, the client’s spread, commission and margin checks." />
      {!accountId ? (
        <div className="space-y-2">
          <Label>Client</Label>
          <ClientPicker onPick={(id) => void setAccountId(id)} autoFocus />
        </div>
      ) : client === undefined || !board || board.specs.size === 0 ? (
        <Skeleton className="h-96 w-full" />
      ) : client === null || !account ? (
        <ErrorState
          title={client === null ? "Client not found" : "No trading account"}
          body={client === null ? "This account no longer exists." : "This client has only a fiat wallet. They open a trading account in the app first."}
          action={
            <Button variant="outline" size="sm" onClick={() => void setAccountId(null)}>
              Choose another client
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="account">
                Trading account of #{client.number} {client.name}
              </Label>
              <Select value={account.id} onValueChange={(id) => void setAccountId(id)}>
                <SelectTrigger id="account" className="w-80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {client.accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      #{a.number} {ACCOUNT_TYPE_INFO[a.accountType].name}
                      {a.label ? `, ${a.label}` : ""}
                      {a.demo ? " (demo)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="ghost" onClick={() => void setAccountId(null)}>
              Change client
            </Button>
          </div>
          <OrderForm key={account.id} client={client} account={account} board={board} symbol={symbol} onSymbol={(s) => void setSymbol(s)} />
        </div>
      )}
    </>
  );
}
