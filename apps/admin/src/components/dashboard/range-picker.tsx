"use client";

import { parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo } from "react";
import { DateRangeFilter } from "@/components/data-table/filters";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { rangeFor, type RangeKey } from "@/lib/ranges";

const KEYS = ["today", "7d", "30d", "month", "custom"] as const;

/** The period in the URL (?range=7d or ?range=custom&from=…&to=…), with the previous period for deltas. */
export function useRange() {
  const [q, setQ] = useQueryStates({ range: parseAsStringLiteral(KEYS).withDefault("30d"), from: parseAsInteger, to: parseAsInteger });
  // Recompute at most once a minute so queries stay cached between renders.
  const minute = Math.floor(Date.now() / 60_000);
  const range = useMemo(
    () => rangeFor(q.range as RangeKey, minute * 60_000 + 59_999, q.from && q.to ? { from: q.from, to: q.to } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q.range, q.from, q.to, minute],
  );
  return { range, set: setQ, key: q.range };
}

export function RangePicker() {
  const { range, set, key } = useRange();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={key === "custom" ? "" : key}
        onValueChange={(v) => v && void set({ range: v as RangeKey, from: null, to: null })}
      >
        <ToggleGroupItem value="today" className="px-3">Today</ToggleGroupItem>
        <ToggleGroupItem value="7d" className="px-3">7 d</ToggleGroupItem>
        <ToggleGroupItem value="30d" className="px-3">30 d</ToggleGroupItem>
        <ToggleGroupItem value="month" className="px-3">Month</ToggleGroupItem>
      </ToggleGroup>
      <DateRangeFilter
        label="Custom"
        from={key === "custom" ? range.from : null}
        to={key === "custom" ? range.to : null}
        onChange={(from, to) => void set(from && to ? { range: "custom", from, to } : { range: "30d", from: null, to: null })}
      />
    </div>
  );
}
