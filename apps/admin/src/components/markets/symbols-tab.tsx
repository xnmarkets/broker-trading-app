"use client";

import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_INFO,
  SERVER_TIME_LABEL,
  dec,
  getSpec,
  isTimeHHMM,
  pointOf,
  pointsToPrice,
  priceToPips,
  spreadLabel,
  spreadPrice,
  tierQuote,
  type AccountType,
  type SymbolSpec,
} from "@protrade/shared";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, CandlestickChart, Pause, Pencil, Zap } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { ActionDialog } from "@/components/common/action-dialog";
import { RelativeTime } from "@/components/common/time";
import { DataTable } from "@/components/data-table/data-table";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Board } from "@/hooks/use-board";
import { useNow } from "@/hooks/use-now";
import { api, type FunctionReturnType } from "@/lib/convex";
import { dateTime, num } from "@/lib/format";
import { FeedBadge } from "./feed-badge";

export type SymbolRow = FunctionReturnType<typeof api.admin.markets.symbols>[number];
type Settings = SymbolRow["effective"];

const specOf = (s: SymbolRow): SymbolSpec => getSpec(s.symbol)!;

/** What one unit of the price is quoted per, e.g. "oz" for gold. */
const perUnit = (spec: SymbolSpec) => (spec.type === "metal" ? "oz" : spec.type === "energy" ? "bbl" : spec.base);

/**
 * Spreads are edited in pips for forex and as a price difference for everything else (USD per oz
 * for gold), and stored in points (1 point = 10^-digits).
 */
function spreadUnit(spec: SymbolSpec) {
  const forex = spec.type === "forex";
  const step = forex ? dec(spec.pipSize) : dec(1);
  return {
    label: forex ? "pips" : `${spec.quote} per ${perUnit(spec)}`,
    show: (points: number) => (forex ? priceToPips(pointsToPrice(points, spec), spec) : pointsToPrice(points, spec)),
    /** Points from the input, or null when it isn't a whole number of points. */
    parse: (input: string): number | null => {
      if (!/^\d+(\.\d+)?$/.test(input.trim())) return null;
      const pts = dec(input.trim()).mul(step).div(pointOf(spec));
      return pts.isInteger() && pts.lte(1_000_000) ? pts.toNumber() : null;
    },
  };
}

const spreadText = (spec: SymbolSpec, points: number) => spreadLabel(pointsToPrice(points, spec), spec);
const hoursText = (h: Settings["tradingHours"]) => (h ? `${h.from}–${h.to}` : "Session");

export function SymbolsTab({ board }: { board: Board | undefined }) {
  const me = useMe();
  const rows = useQuery(api.admin.markets.symbols);
  const now = useNow(30_000);
  const [editing, setEditing] = useState<SymbolRow | null>(null);
  const [news, setNews] = useState<SymbolRow | null>(null);
  const canEdit = me.can("markets.manage");
  // Prices tick several times a second: rebuilding the columns would remount every cell (the table
  // treats cell renderers as components) and close open tooltips. Cells read live values from refs.
  const boardRef = useRef(board);
  boardRef.current = board;
  const nowRef = useRef(now);
  nowRef.current = now;

  const columns = useMemo<ColumnDef<SymbolRow, unknown>[]>(
    () => [
      {
        id: "symbol",
        header: "Symbol",
        accessorKey: "symbol",
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5 font-medium">
              {row.original.symbol}
              {row.original.tradingPaused && (
                <Badge variant="danger">
                  <Pause /> Paused
                </Badge>
              )}
              {row.original.newsUntil !== null && row.original.newsUntil > nowRef.current && (
                <Badge variant="warning">
                  <Zap /> News
                </Badge>
              )}
            </div>
            <div className="text-xs text-muted-foreground">{row.original.name}</div>
          </div>
        ),
      },
      { id: "type", header: "Type", accessorKey: "type", cell: ({ row }) => <span className="capitalize">{row.original.type}</span> },
      {
        id: "covered",
        header: "Plan coverage",
        accessorKey: "covered",
        cell: ({ row }) =>
          row.original.covered ? (
            <Badge variant="success">Covered</Badge>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="muted" className="cursor-help">
                  Not on plan
                </Badge>
              </TooltipTrigger>
              <TooltipContent>The current AllTick plan has no data for this symbol, so it can’t be traded.</TooltipContent>
            </Tooltip>
          ),
      },
      {
        id: "quote",
        header: "Bid / Ask (Standard)",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const q = boardRef.current?.quotes[row.original.symbol];
          return q ? (
            <span className="num whitespace-nowrap">
              {q.bid} <span className="text-muted-foreground">/</span> {q.ask}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        },
      },
      {
        id: "spread",
        header: "Live spread",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const q = boardRef.current?.quotes[row.original.symbol];
          if (!q) return <span className="text-muted-foreground">—</span>;
          const spec = specOf(row.original);
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="num cursor-help whitespace-nowrap">{spreadLabel(spreadPrice(q, spec), spec)}</span>
              </TooltipTrigger>
              <TooltipContent>
                {ACCOUNT_TYPES.map((t) => `${ACCOUNT_TYPE_INFO[t].name} ${spreadLabel(spreadPrice(tierQuote(q, t), spec), spec)}`).join(" · ")}
                {q.rawBid && q.rawAsk ? ` · market ${spreadLabel(dec(q.rawAsk).minus(q.rawBid), spec)}` : ""}
              </TooltipContent>
            </Tooltip>
          );
        },
      },
      { id: "feed", header: "Feed", enableSorting: false, cell: ({ row }) => <FeedBadge state={boardRef.current?.state(row.original.symbol)} /> },
      {
        id: "tick",
        header: "Last tick",
        enableSorting: false,
        cell: ({ row }) => <RelativeTime ms={boardRef.current?.quotes[row.original.symbol]?.at ?? null} className="text-xs text-muted-foreground" fallback="no tick" />,
      },
      {
        id: "standard",
        header: "Standard spread",
        accessorFn: (r) => r.effective.pricing.standard.spreadPoints,
        meta: { align: "right" },
        cell: ({ row }) => {
          const spec = specOf(row.original);
          const e = row.original.effective;
          const b = row.original.base;
          return (
            <Overridable
              value={`${e.spreadType === "fixed" ? "" : "+"}${spreadText(spec, e.pricing.standard.spreadPoints)}`}
              base={`${b.spreadType === "fixed" ? "" : "+"}${spreadText(spec, b.pricing.standard.spreadPoints)}`}
            />
          );
        },
      },
      ...(["zero", "raw"] as const).map(
        (t): ColumnDef<SymbolRow, unknown> => ({
          id: `${t}-commission`,
          header: `${ACCOUNT_TYPE_INFO[t].name} commission`,
          accessorFn: (r) => Number(r.effective.pricing[t].commissionPerSide),
          meta: { align: "right" },
          cell: ({ row }) => <Overridable value={`$${row.original.effective.pricing[t].commissionPerSide}`} base={`$${row.original.base.pricing[t].commissionPerSide}`} />,
        }),
      ),
      {
        id: "limits",
        header: "Spread min / max",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const spec = specOf(row.original);
          const e = row.original.effective;
          return (
            <span className="num text-xs whitespace-nowrap">
              {spreadText(spec, e.minSpreadPoints)} / {e.maxSpreadPoints === null ? "—" : spreadText(spec, e.maxSpreadPoints)}
            </span>
          );
        },
      },
      {
        id: "lots",
        header: "Lots",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => (
          <Overridable value={`${row.original.effective.minLot}–${row.original.effective.maxLot}`} base={`${row.original.base.minLot}–${row.original.base.maxLot}`} />
        ),
      },
      {
        id: "hours",
        header: "Trading hours",
        enableSorting: false,
        cell: ({ row }) => <Overridable value={hoursText(row.original.effective.tradingHours)} base={hoursText(row.original.base.tradingHours)} />,
      },
      {
        id: "leverage",
        header: "Max leverage",
        accessorFn: (r) => r.effective.maxLeverage,
        meta: { align: "right" },
        cell: ({ row }) => <Overridable value={`1:${row.original.effective.maxLeverage}`} base={`1:${row.original.base.maxLeverage}`} />,
      },
      { id: "positions", header: "Open positions", accessorKey: "openPositions", meta: { align: "right" }, cell: ({ row }) => <span className="num">{num(row.original.openPositions)}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canEdit && (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  setNews(row.original);
                }}
              >
                <Zap /> News
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditing(row.original);
                }}
              >
                <Pencil /> Edit
              </Button>
            </div>
          ),
      },
    ],
    [canEdit],
  );
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Spread changes apply as soon as you save (also kept in Spread control’s history); commission, lots, leverage, hours and pausing apply to new orders immediately. Open positions keep the commission
            rate they opened with; closing always works.
          </span>
        </div>
      )}
      <DataTable<SymbolRow>
        id="symbols"
        columns={columns}
        data={rows}
        getRowId={(r) => r.symbol}
        onRowClick={canEdit ? setEditing : undefined}
        savedViews={false}
        initialHidden={["type", "tick", "limits", "lots"]}
        empty={{ icon: CandlestickChart, title: "No symbols", body: "Symbols come from @protrade/shared. If this is empty, the backend didn't deploy correctly." }}
      />
      {editing && <EditSymbol row={editing} onClose={() => setEditing(null)} />}
      {news && <NewsMode row={news} now={now} onClose={() => setNews(null)} />}
    </div>
  );
}

function Overridable({ value, base }: { value: string; base: string }) {
  if (value === base) return <span className="num">{value}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="num cursor-help font-medium text-primary">{value}</span>
      </TooltipTrigger>
      <TooltipContent>Overridden. Default: {base}</TooltipContent>
    </Tooltip>
  );
}

/** Human-readable settings, for the change preview. */
function describe(spec: SymbolSpec, s: Settings): Record<string, string> {
  const sp = (p: number) => spreadText(spec, p);
  const out: Record<string, string> = {
    "Spread type": s.spreadType === "fixed" ? "Fixed" : "Floating",
    "Minimum spread": sp(s.minSpreadPoints),
    "Maximum spread": s.maxSpreadPoints === null ? "no cap" : sp(s.maxSpreadPoints),
    "News spread (at least)": sp(s.newsSpreadPoints),
    "Rollover spread (at least)": sp(s.rolloverSpreadPoints),
    Lots: `${s.minLot}–${s.maxLot}`,
    "Trading hours": s.tradingHours ? `${s.tradingHours.from}–${s.tradingHours.to} server time` : "session hours",
    "Max leverage": `1:${s.maxLeverage}`,
  };
  for (const t of ACCOUNT_TYPES) {
    out[`${ACCOUNT_TYPE_INFO[t].name} spread`] = `${s.spreadType === "fixed" ? "" : "+"}${sp(s.pricing[t].spreadPoints)}`;
    out[`${ACCOUNT_TYPE_INFO[t].name} commission`] = `$${Number(s.pricing[t].commissionPerSide).toFixed(2)} per lot per side`;
  }
  return out;
}

type TierForm = { spread: string; commission: string };

function EditSymbol({ row, onClose }: { row: SymbolRow; onClose: () => void }) {
  const update = useMutation(api.admin.markets.updateSymbol);
  const spec = specOf(row);
  const unit = spreadUnit(spec);
  const e = row.effective;
  const [paused, setPaused] = useState(row.tradingPaused);
  const [spreadType, setSpreadType] = useState(e.spreadType);
  const [tiers, setTiers] = useState<Record<AccountType, TierForm>>(
    () =>
      Object.fromEntries(ACCOUNT_TYPES.map((t) => [t, { spread: unit.show(e.pricing[t].spreadPoints), commission: e.pricing[t].commissionPerSide }])) as Record<
        AccountType,
        TierForm
      >,
  );
  const [minSpread, setMinSpread] = useState(unit.show(e.minSpreadPoints));
  const [maxSpread, setMaxSpread] = useState(e.maxSpreadPoints === null ? "" : unit.show(e.maxSpreadPoints));
  const [newsSpread, setNewsSpread] = useState(unit.show(e.newsSpreadPoints));
  const [rolloverSpread, setRolloverSpread] = useState(unit.show(e.rolloverSpreadPoints));
  const [minLot, setMinLot] = useState(e.minLot);
  const [maxLot, setMaxLot] = useState(e.maxLot);
  const [leverage, setLeverage] = useState(String(e.maxLeverage));
  const [hoursOn, setHoursOn] = useState(e.tradingHours !== null);
  const [from, setFrom] = useState(e.tradingHours?.from ?? "00:05");
  const [to, setTo] = useState(e.tradingHours?.to ?? "23:59");
  const [note, setNote] = useState(row.note ?? "");

  // Parse the form; the first problem found is shown and blocks saving.
  const parse = (): { settings: Settings | null; problem: string | null } => {
    const pricing = {} as Settings["pricing"];
    for (const t of ACCOUNT_TYPES) {
      const sp = unit.parse(tiers[t].spread);
      if (sp === null) return { settings: null, problem: `${ACCOUNT_TYPE_INFO[t].name} spread: a number in ${unit.label}.` };
      if (!/^\d{1,4}(\.\d{1,2})?$/.test(tiers[t].commission.trim())) return { settings: null, problem: `${ACCOUNT_TYPE_INFO[t].name} commission: USD with up to 2 decimals.` };
      pricing[t] = { spreadPoints: sp, commissionPerSide: dec(tiers[t].commission.trim()).toFixed(2) };
    }
    const min = unit.parse(minSpread);
    const max = maxSpread.trim() === "" ? null : unit.parse(maxSpread);
    const newsP = unit.parse(newsSpread);
    const roll = unit.parse(rolloverSpread);
    if (min === null || newsP === null || roll === null || (maxSpread.trim() !== "" && max === null)) {
      return { settings: null, problem: `Spread limits: numbers in ${unit.label} (leave maximum empty for no cap).` };
    }
    if (max !== null && max < min) return { settings: null, problem: "Maximum spread must be at least the minimum." };
    const lot = (s: string) => /^\d{1,4}(\.\d{1,2})?$/.test(s.trim()) && dec(s.trim()).gt(0) && dec(s.trim()).mod(row.lotStep).isZero();
    if (!lot(minLot) || !lot(maxLot) || dec(minLot.trim()).gt(maxLot.trim())) return { settings: null, problem: `Lots: minimum ≤ maximum, in steps of ${row.lotStep}.` };
    const lev = Number(leverage);
    if (!Number.isInteger(lev) || lev < 1 || lev > 1000) return { settings: null, problem: "Max leverage: 1–1000." };
    if (hoursOn && (!isTimeHHMM(from) || !isTimeHHMM(to) || from === to)) return { settings: null, problem: "Trading hours: two different HH:MM times." };
    const lotDp = dec(row.lotStep).decimalPlaces();
    return {
      settings: {
        spreadType,
        pricing,
        minSpreadPoints: min,
        maxSpreadPoints: max,
        newsSpreadPoints: newsP,
        rolloverSpreadPoints: roll,
        minLot: dec(minLot.trim()).toFixed(lotDp),
        maxLot: dec(maxLot.trim()).toFixed(lotDp),
        tradingHours: hoursOn ? { from, to } : null,
        maxLeverage: lev,
      },
      problem: null,
    };
  };
  const { settings, problem } = parse();

  const changes: string[] = [];
  if (paused !== row.tradingPaused) changes.push(paused ? `New ${row.symbol} orders are refused with “Trading is paused for this symbol”. Closing still works.` : `${row.symbol} opens for new orders again.`);
  if (settings) {
    const before = describe(spec, e);
    const after = describe(spec, settings);
    for (const k of Object.keys(after)) if (after[k] !== before[k]) changes.push(`${k}: ${before[k]} → ${after[k]}`);
  }

  const tierLabel = spreadType === "fixed" ? `Spread (${unit.label})` : `Added to market spread (${unit.label})`;
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={`Symbol settings: ${row.symbol}`}
      description={`${row.name}. 1 lot = ${num(Number(row.contractSize))} ${perUnit(spec)} · tick size ${pointOf(spec)} · margin in USD. A field at its default carries no override.`}
      confirmLabel="Save settings"
      destructive={paused && !row.tradingPaused}
      disabled={problem !== null || (changes.length === 0 && note === (row.note ?? ""))}
      preview={changes.length ? <ul className="list-disc space-y-1 pl-4">{changes.map((c) => <li key={c}>{c}</li>)}</ul> : undefined}
      successMessage={`${row.symbol} updated`}
      onConfirm={(reason) => update({ symbol: row.symbol, tradingPaused: paused, settings: settings!, note: note.trim() || null, reason })}
    >
      <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
        <span>
          <span className="block text-sm font-medium">Pause trading</span>
          <span className="block text-xs text-muted-foreground">Blocks new orders in {row.symbol}. Positions can still be closed.</span>
        </span>
        <Switch checked={paused} onCheckedChange={setPaused} />
      </label>

      <Section title="Spread">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field label="Spread type">
            <Select value={spreadType} onValueChange={(v) => setSpreadType(v as Settings["spreadType"])}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="floating">Floating</SelectItem>
                <SelectItem value="fixed">Fixed</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <NumField label={`Minimum (${unit.label})`} value={minSpread} onChange={setMinSpread} hint={`Default ${unit.show(row.base.minSpreadPoints)}`} />
          <NumField
            label={`Maximum (${unit.label})`}
            value={maxSpread}
            onChange={setMaxSpread}
            placeholder="no cap"
            hint={`Default ${row.base.maxSpreadPoints === null ? "no cap" : unit.show(row.base.maxSpreadPoints)}`}
          />
          <NumField label={`News, at least (${unit.label})`} value={newsSpread} onChange={setNewsSpread} hint={`Default ${unit.show(row.base.newsSpreadPoints)}`} />
          <NumField label={`Rollover, at least (${unit.label})`} value={rolloverSpread} onChange={setRolloverSpread} hint={`Default ${unit.show(row.base.rolloverSpreadPoints)}`} />
        </div>
        <p className="text-xs text-muted-foreground">
          Floating: market spread + the account type’s spread. Fixed: the account type’s spread, centred on the market mid. Then held between minimum and maximum, and
          widened to the news spread while news mode is on and to the rollover spread 23:55–00:05 {SERVER_TIME_LABEL}.
        </p>
      </Section>

      <Section title="Pricing by account type">
        <div className="overflow-hidden rounded-lg border">
          <div className="grid grid-cols-3 gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
            <span>Account type</span>
            <span>{tierLabel}</span>
            <span>Commission, USD per lot per side</span>
          </div>
          {ACCOUNT_TYPES.map((t) => (
            <div key={t} className="grid grid-cols-3 items-center gap-3 border-b px-3 py-2 last:border-b-0">
              <span className="text-sm font-medium">{ACCOUNT_TYPE_INFO[t].name}</span>
              <Input
                aria-label={`${ACCOUNT_TYPE_INFO[t].name} spread`}
                inputMode="decimal"
                className="num"
                value={tiers[t].spread}
                onChange={(ev) => setTiers({ ...tiers, [t]: { ...tiers[t], spread: ev.target.value } })}
              />
              <Input
                aria-label={`${ACCOUNT_TYPE_INFO[t].name} commission`}
                inputMode="decimal"
                className="num"
                value={tiers[t].commission}
                onChange={(ev) => setTiers({ ...tiers, [t]: { ...tiers[t], commission: ev.target.value } })}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Commission is charged when a trade opens and again when it closes: 1.00 lot at $3.50 per side = $7.00 round trip.</p>
      </Section>

      <Section title="Lots, leverage and hours">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <NumField label="Minimum lot" value={minLot} onChange={setMinLot} hint={`Default ${row.base.minLot} · step ${row.lotStep}`} />
          <NumField label="Maximum lot" value={maxLot} onChange={setMaxLot} hint={`Default ${row.base.maxLot}`} />
          <NumField label="Max leverage (1:x)" value={leverage} onChange={setLeverage} hint={`Default 1:${row.base.maxLeverage}`} />
        </div>
        <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium">Daily trading hours</span>
            <span className="block text-xs text-muted-foreground">
              {hoursOn ? `Orders only between these times, ${SERVER_TIME_LABEL}.` : "Off: the symbol follows its market session."}
            </span>
          </span>
          <Switch checked={hoursOn} onCheckedChange={setHoursOn} />
        </label>
        {hoursOn && (
          <div className="grid grid-cols-2 gap-3">
            <NumField label="From (HH:MM)" value={from} onChange={setFrom} />
            <NumField label="To (HH:MM)" value={to} onChange={setTo} />
          </div>
        )}
      </Section>

      {problem && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>}

      <div className="space-y-1.5">
        <Label htmlFor="sym-note">Note shown to admins</Label>
        <Input id="sym-note" value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={200} placeholder="e.g. Wider gold spread during NFP" />
      </div>
    </ActionDialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2.5">
      <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</div>
      {children}
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function NumField({ label, value, onChange, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; hint?: string; placeholder?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Input inputMode="decimal" className="num" value={value} placeholder={placeholder} onChange={(ev) => onChange(ev.target.value)} />
    </Field>
  );
}

const NEWS_MINUTES = [15, 30, 60, 120, 240];

/** Starts or ends news mode: spreads at least the news spread for every account type. */
function NewsMode({ row, now, onClose }: { row: SymbolRow; now: number; onClose: () => void }) {
  const setNews = useMutation(api.admin.markets.setNewsMode);
  const spec = specOf(row);
  const active = row.newsUntil !== null && row.newsUntil > now;
  const [minutes, setMinutes] = useState("30");
  const newsSpread = spreadText(spec, row.effective.newsSpreadPoints);
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={active ? `News mode on ${row.symbol}` : `Start news mode on ${row.symbol}`}
      description={active ? `On until ${dateTime(row.newsUntil!)}.` : "For high-impact releases (NFP, CPI, rate decisions)."}
      confirmLabel={active ? "End news mode" : "Start news mode"}
      reasonPlaceholder="e.g. US CPI release at 18:00"
      preview={
        active ? (
          <>Spreads on {row.symbol} return to normal on the next quote.</>
        ) : (
          <>
            Every account type quotes {row.symbol} with a spread of at least {newsSpread} for {Number(minutes) < 60 ? `${minutes} minutes` : `${Number(minutes) / 60} h`} (still
            capped at the maximum spread). Change the news spread in Edit.
          </>
        )
      }
      successMessage={active ? "News mode ended" : "News mode started"}
      onConfirm={(reason) => setNews({ symbol: row.symbol, minutes: active ? null : Number(minutes), reason })}
    >
      {!active && (
        <Field label="Duration">
          <Select value={minutes} onValueChange={setMinutes}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NEWS_MINUTES.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? "" : "s"}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </ActionDialog>
  );
}
