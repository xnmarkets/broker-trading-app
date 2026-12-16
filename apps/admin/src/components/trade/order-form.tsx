"use client";

import { ACCOUNT_TYPE_INFO, closePriceFor, commissionSides, openPriceFor, pendingSide, requiredMargin, validatePendingPrice, validateStops, validateVolume, type PendingType, type Side } from "@protrade/shared";
import { useMutation } from "convex/react";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { CopyId } from "@/components/common/copy-id";
import { DateTime } from "@/components/common/time";
import { FeedBadge } from "@/components/markets/feed-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Board } from "@/hooks/use-board";
import { useNow } from "@/hooks/use-now";
import { api, type FunctionReturnType } from "@/lib/convex";
import { usd } from "@/lib/format";

export type TradeClient = NonNullable<FunctionReturnType<typeof api.admin.trading.accounts>>;
export type TradeAccount = TradeClient["accounts"][number];
type Placed = Extract<FunctionReturnType<typeof api.admin.trading.placeOrder>, { ok: true }>;

const TYPE_LABEL: Record<"market" | Side | PendingType, string> = {
  market: "Market order",
  buy: "Buy",
  sell: "Sell",
  buy_limit: "Buy Limit",
  sell_limit: "Sell Limit",
  buy_stop: "Buy Stop",
  sell_stop: "Sell Stop",
};
const PENDING: PendingType[] = ["buy_limit", "sell_limit", "buy_stop", "sell_stop"];
const PENDING_HINT: Record<PendingType, string> = {
  buy_limit: "Buys if the price falls to this level (below the ask).",
  sell_limit: "Sells if the price rises to this level (above the bid).",
  buy_stop: "Buys if the price rises to this level (above the ask).",
  sell_stop: "Sells if the price falls to this level (below the bid).",
};

const isPrice = (s: string) => /^\d{1,9}(\.\d{1,8})?$/.test(s) && Number(s) > 0;

export function OrderForm({ client, account, board, symbol, onSymbol }: { client: TradeClient; account: TradeAccount; board: Board; symbol: string; onSymbol: (symbol: string) => void }) {
  const place = useMutation(api.admin.trading.placeOrder);
  const symbols = [...board.specs.values()];
  const [kind, setKind] = useState<"market" | PendingType>("market");
  const [lots, setLots] = useState("0.01");
  const [price, setPrice] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [expiry, setExpiry] = useState("");
  const [confirm, setConfirm] = useState<Side | PendingType | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  // One key per order: if the connection drops and it's sent again, the server returns the first
  // result instead of opening a second order. A refused order gets a new key.
  const key = useRef("");

  const now = useNow(10_000);
  const spec = board.specs.get(symbol);
  const quote = board.quote(symbol, account.accountType, client.spreads.find((s) => s.symbol === symbol) ?? null);
  const state = board.state(symbol);
  const metrics = board.metrics(account.balance, account.positions);
  const t = { lots: lots.trim(), price: price.trim(), sl: sl.trim(), tp: tp.trim() };

  /** The first thing wrong with the order on this side, checked the way the engine will. */
  const problemFor = (type: Side | PendingType): string | null => {
    if (!spec || !quote) return "No price for this symbol yet.";
    if (state === "closed") return "The market is closed for this symbol.";
    // The feed starts (or this symbol joins it) when the page opens: it takes a few seconds.
    if (state === "idle" || state === "connecting") return "Connecting to live prices for this symbol…";
    if (state !== "live") return "Prices for this symbol are delayed right now. Try again in a moment.";
    if (validateVolume(spec, t.lots)) return `Lots: ${spec.minLot}–${spec.maxLot} in steps of ${spec.lotStep}.`;
    if ((t.sl && !isPrice(t.sl)) || (t.tp && !isPrice(t.tp))) return "Stop loss and take profit must be prices.";
    const pending = type !== "buy" && type !== "sell";
    if (pending) {
      if (!isPrice(t.price)) return "Enter the order price.";
      if (!validatePendingPrice({ spec, type, price: t.price, quote })) return `${TYPE_LABEL[type]}: the price is on the wrong side of the market or too close to it.`;
      if (expiry && !(new Date(expiry).getTime() > now)) return "The expiry must be in the future.";
    }
    const side = pending ? pendingSide(type) : type;
    const wrong = validateStops({ spec, side, ref: pending ? t.price : closePriceFor(side, quote), sl: t.sl || null, tp: t.tp || null });
    if (wrong) {
      const below = (wrong === "SL") === (side === "buy");
      return `${wrong === "SL" ? "Stop loss" : "Take profit"} for a ${side} must be ${below ? "below" : "above"} the price, at least ${spec.stopsLevelPoints} points away.`;
    }
    return null;
  };

  const marginFor = (type: Side | PendingType): number | null => {
    if (!spec || !quote || validateVolume(spec, t.lots)) return null;
    const at = type === "buy" || type === "sell" ? openPriceFor(type, quote) : t.price;
    if (!isPrice(at)) return null;
    try {
      return requiredMargin({ spec, lots: t.lots, price: at, leverage: account.leverage, rates: board.rates }).toNumber();
    } catch {
      return null;
    }
  };

  const open = (type: Side | PendingType) => {
    key.current = crypto.randomUUID();
    setConfirm(type);
  };
  const types: Array<Side | PendingType> = kind === "market" ? ["sell", "buy"] : [kind];
  const problems = types.map(problemFor);
  // With an SL or TP only one side can be right; explain only when no button works.
  const problem = account.blocked ?? (problems.every((p) => p !== null) ? problems[0] : null);
  const commission = spec && !validateVolume(spec, t.lots) ? commissionSides(spec.pricing[account.accountType].commissionPerSide, t.lots).open.toNumber() : null;
  const margin = marginFor(kind === "market" ? "buy" : kind);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Card className="gap-5 p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="symbol">Symbol</Label>
            <Select
              value={symbol}
              onValueChange={(s) => {
                onSymbol(s);
                setPrice("");
                setSl("");
                setTp("");
              }}
            >
              <SelectTrigger id="symbol" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {symbols.map((s) => (
                  <SelectItem key={s.symbol} value={s.symbol}>
                    {s.symbol}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="order-type">Order type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
              <SelectTrigger id="order-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["market", ...PENDING] as const).map((k) => (
                  <SelectItem key={k} value={k}>
                    {TYPE_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
          <span>
            <span className="text-muted-foreground">Bid</span> <span className="num font-semibold" data-testid="bid">{quote?.bid ?? "—"}</span>
          </span>
          <FeedBadge state={state} />
          <span>
            <span className="text-muted-foreground">Ask</span> <span className="num font-semibold" data-testid="ask">{quote?.ask ?? "—"}</span>
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="lots" label="Lots" value={lots} onChange={setLots} hint={spec && `${spec.minLot}–${spec.maxLot}, steps of ${spec.lotStep}`} />
          {kind !== "market" && <Field id="price" label="Order price" value={price} onChange={setPrice} placeholder={quote?.bid} hint={PENDING_HINT[kind]} />}
          <Field id="sl" label="Stop loss (optional)" value={sl} onChange={setSl} />
          <Field id="tp" label="Take profit (optional)" value={tp} onChange={setTp} />
          {kind !== "market" && (
            <div className="space-y-1.5">
              <Label htmlFor="expiry">Expires (optional, your local time)</Label>
              <Input id="expiry" type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </div>
          )}
        </div>
        {problem && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>}
        <div className="flex gap-3">
          {types.map((type, i) => (
            <Button key={type} size="lg" className="h-12 flex-1" variant={type === "sell" || type.startsWith("sell_") ? "destructive" : "default"} disabled={account.blocked !== null || problems[i] !== null} onClick={() => open(type)}>
              {TYPE_LABEL[type]}
              {kind === "market" && quote && <span className="num">{openPriceFor(type as Side, quote)}</span>}
            </Button>
          ))}
        </div>
      </Card>

      <div className="space-y-4">
        {placed && <PlacedCard placed={placed} onClose={() => setPlaced(null)} />}
        <Card className="gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className="num">#{account.number}</span> {ACCOUNT_TYPE_INFO[account.accountType].name}
            {account.demo && <Badge variant="outline">Demo</Badge>}
          </div>
          <dl className="space-y-1.5 text-sm">
            <Line label="Balance" value={usd(metrics.balance)} />
            <Line label="Equity" value={usd(metrics.equity)} />
            <Line label="Free margin" value={usd(metrics.freeMargin)} />
            <Line label="Leverage" value={`1:${account.leverage}`} />
            <Line label="Open positions" value={String(account.positions.length)} />
          </dl>
          <dl className="space-y-1.5 border-t pt-3 text-sm">
            <Line label="Margin needed" value={margin === null ? "—" : usd(margin)} warn={margin !== null && margin + (commission ?? 0) > metrics.freeMargin} />
            <Line label="Opening commission" value={commission === null ? "—" : usd(commission)} />
          </dl>
        </Card>
      </div>

      {confirm && (
        <ActionDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={`${TYPE_LABEL[confirm]} ${t.lots} ${symbol} for #${account.number}`}
          confirmLabel={`Place ${TYPE_LABEL[confirm].toLowerCase()} order`}
          reasonPlaceholder="e.g. Client asked by phone"
          preview={
            <div className="space-y-1">
              <div>
                {confirm === "buy" || confirm === "sell" ? (
                  <>
                    Fills at the live {confirm === "buy" ? "ask" : "bid"}, now <span className="num font-medium">{quote ? openPriceFor(confirm, quote) : "—"}</span>.
                  </>
                ) : (
                  <>
                    Waits for <span className="num font-medium">{t.price}</span>
                    {expiry ? `, until ${new Date(expiry).toLocaleString()}` : ""}.
                  </>
                )}{" "}
                SL <span className="num">{t.sl || "none"}</span>, TP <span className="num">{t.tp || "none"}</span>.
              </div>
              <div className="text-muted-foreground">
                {account.demo ? "Demo account, virtual money." : "Live account: this uses the client’s own balance."} The client is notified.
              </div>
            </div>
          }
          onConfirm={async (reason) => {
            const market = confirm === "buy" || confirm === "sell";
            const res = await place({
              accountId: account.id,
              symbol,
              type: confirm,
              lots: t.lots,
              price: market ? null : t.price,
              sl: t.sl || null,
              tp: t.tp || null,
              expiresAt: !market && expiry ? new Date(expiry).getTime() : null,
              expectedPrice: market && quote ? openPriceFor(confirm, quote) : null,
              idempotencyKey: key.current,
              reason,
            });
            if (!res.ok) {
              key.current = crypto.randomUUID();
              throw new Error(`Not placed. ${res.message}`);
            }
            setPlaced(res);
            setPrice("");
            setSl("");
            setTp("");
            setExpiry("");
            return res;
          }}
          successMessage={(r) => {
            const p = r as Placed;
            return p.kind === "position" ? `Order #${p.orderId} executed at ${p.price}` : `Order #${p.orderId} placed at ${p.price}`;
          }}
        />
      )}
    </div>
  );
}

function Field({ id, label, value, onChange, hint, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; placeholder?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="num" inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Line({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={warn ? "num font-medium text-destructive" : "num font-medium"}>{value}</dd>
    </div>
  );
}

/** The engine's answer: the order ID and the price it executed at. */
function PlacedCard({ placed: p, onClose }: { placed: Placed; onClose: () => void }) {
  const filled = p.kind === "position";
  return (
    <Card className="gap-3 border-success/40 bg-success/5 p-4" role="status" data-testid="placed">
      <div className="flex items-center gap-2 text-sm font-medium">
        <CheckCircle2 className="size-4 text-success" /> {filled ? "Order executed" : "Pending order placed"}
      </div>
      <dl className="space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Order ID</dt>
          <dd>
            <CopyId value={p.orderId} short={false} className="font-semibold" />
          </dd>
        </div>
        <Line label={filled ? "Execution price" : "Order price"} value={p.price} />
        <Line label="Order" value={`${TYPE_LABEL[p.type]} ${p.lots} ${p.symbol}`} />
        <Line label="SL / TP" value={`${p.sl ?? "none"} / ${p.tp ?? "none"}`} />
        {p.margin && <Line label="Margin" value={usd(Number(p.margin))} />}
        {p.commission && <Line label="Commission" value={usd(Number(p.commission))} />}
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Time</dt>
          <dd>
            <DateTime ms={p.at} />
          </dd>
        </div>
      </dl>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" asChild>
          <Link href={filled ? `/positions/${p.orderId}` : "/positions?status=pending"}>{filled ? "Open position" : "Pending orders"}</Link>
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Dismiss
        </Button>
      </div>
    </Card>
  );
}
