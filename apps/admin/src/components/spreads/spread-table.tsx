"use client";

import { ACCOUNT_TYPE_INFO, resolveRule, spreadBreakdown, type AccountType, type SpreadHeld, type SpreadLevel, type SymbolSpec } from "@protrade/shared";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Board } from "@/hooks/use-board";
import { cn } from "@/lib/utils";
import { HELD_LABEL, SOURCE_LABEL, inUnit, signed, type Levels, type View } from "./lib";

export function SourceBadge({ source }: { source: SpreadLevel | "base" }) {
  return <Badge variant={source === "client" ? "success" : source === "group" ? "warning" : source === "global" ? "default" : "muted"}>{SOURCE_LABEL[source]}</Badge>;
}

/** Says why a final spread isn't base + additional: a limit, or the default quotes' rounding. */
export function Held({ held, points }: { held: SpreadHeld | null; points: { basePoints: number; adjustPoints: number; finalPoints: number } }) {
  const rounded = !held && points.finalPoints !== points.basePoints + points.adjustPoints;
  if (!held && !rounded) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className="ml-1.5 cursor-help">
          {held ?? "rounded"}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{held ? `${HELD_LABEL[held]}, so base + additional doesn’t add up to the final spread.` : "Without a spread rule, bid and ask each round outwards to a whole point."}</TooltipContent>
    </Tooltip>
  );
}

/**
 * What a change will do, before it's saved: base + additional = final for each symbol at its latest
 * market quote, next to the spread in force now. Uses the function the engine prices with.
 */
export function SpreadPreview({
  before,
  after,
  specs,
  specsAfter = specs,
  board,
  unit,
  types,
  symbols,
}: {
  before: Levels;
  after: Levels;
  /** Base specs (without any spread rule) now, and as they will be. */
  specs: SymbolSpec[];
  specsAfter?: SymbolSpec[];
  board: Board | undefined;
  unit: View["unit"];
  types: readonly AccountType[];
  symbols?: readonly string[];
}) {
  const rows = specs
    .filter((s) => !symbols || symbols.includes(s.symbol))
    .flatMap((spec) => types.map((type) => ({ spec, type, next: specsAfter.find((s) => s.symbol === spec.symbol) ?? spec })));
  return (
    <div className="max-h-80 overflow-auto rounded-md border bg-background" data-testid="spread-preview">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow>
            <TableHead>Symbol</TableHead>
            <TableHead className="text-right">Market</TableHead>
            <TableHead className="text-right">Base</TableHead>
            <TableHead className="text-right">Additional</TableHead>
            <TableHead className="text-right">Final</TableHead>
            <TableHead className="text-right">Now</TableHead>
            <TableHead>Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ spec, next, type }) => {
            const q = board?.quotes[spec.symbol];
            const applied = resolveRule(after, spec.symbol);
            const raw = q?.rawBid !== undefined && q.rawAsk !== undefined ? { bid: q.rawBid, ask: q.rawAsk } : null;
            const a = raw && spreadBreakdown(raw, next, type, q!.at, applied?.rule ?? null);
            const b = raw && spreadBreakdown(raw, spec, type, q!.at, resolveRule(before, spec.symbol)?.rule ?? null);
            const changed = a && b && a.finalPoints !== b.finalPoints;
            return (
              <TableRow key={`${spec.symbol}-${type}`} data-symbol={spec.symbol} data-type={type}>
                <TableCell className="font-medium">
                  {spec.symbol}
                  {types.length > 1 && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{ACCOUNT_TYPE_INFO[type].name}</span>}
                </TableCell>
                {a && b ? (
                  <>
                    <TableCell className="num text-right text-muted-foreground">{inUnit(a.marketPoints, spec, unit)}</TableCell>
                    <TableCell className="num text-right">{inUnit(a.basePoints, spec, unit)}</TableCell>
                    <TableCell className="num text-right">{signed(a.adjustPoints, spec, unit)}</TableCell>
                    <TableCell className={cn("num text-right font-semibold", changed && "text-primary")}>
                      {inUnit(a.finalPoints, spec, unit)}
                      <Held held={a.held} points={a} />
                    </TableCell>
                    <TableCell className="num text-right text-muted-foreground">{inUnit(b.finalPoints, spec, unit)}</TableCell>
                  </>
                ) : (
                  <TableCell colSpan={5} className="text-right text-xs text-muted-foreground">
                    No market quote yet
                  </TableCell>
                )}
                <TableCell>
                  <SourceBadge source={applied?.level ?? "base"} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** What saving does to trades that are already open. Shown in every spread dialog. */
export function OpenPositionsNote({ count }: { count?: number }) {
  return (
    <p className="text-xs text-muted-foreground">
      {count !== undefined && (
        <span className="font-medium text-foreground">
          {count === 0 ? "No open positions are affected now. " : `Up to ${count} open position${count === 1 ? " is" : "s are"} affected. `}
        </span>
      )}
      Applies as soon as you save. Open prices, margin and closed trades never change. Open positions are valued, checked against SL / TP and margin, and closed at the new spread, so a wider one can trigger a
      stop loss or stop-out.
    </p>
  );
}
