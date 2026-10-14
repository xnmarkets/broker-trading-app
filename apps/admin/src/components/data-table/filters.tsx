"use client";

import { CalendarRange, ChevronDown } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { date, istDay, istDayStart, DAY_MS } from "@/lib/format";
import { useNow } from "@/hooks/use-now";
import { rangeFor, type RangeKey } from "@/lib/ranges";
import { cn } from "@/lib/utils";

const ALL = "__all";

/** A filter dropdown bound to a URL parameter; "All" clears it. */
export function FilterSelect<V extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: V | null;
  onChange: (v: V | null) => void;
  options: Array<{ value: V; label: string }>;
  className?: string;
}) {
  return (
    <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : (v as V))}>
      <SelectTrigger size="sm" className={cn("h-9 min-w-32", value && "border-primary/50 bg-primary/5", className)} aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All {label.toLowerCase()}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const PRESETS: Array<{ key: Exclude<RangeKey, "custom">; label: string }> = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
];

/** Date range (IST days) with presets. `from`/`to` are UTC ms; `to` is exclusive. */
export function DateRangeFilter({
  label = "Date",
  from,
  to,
  onChange,
  className,
}: {
  label?: string;
  from: number | null;
  to: number | null;
  onChange: (from: number | null, to: number | null) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const now = useNow(3_600_000);
  const selected: DateRange | undefined = from ? { from: new Date(from), to: to ? new Date(to - 1) : undefined } : undefined;
  const text = from ? `${date(from)} – ${to ? date(to - 1) : "now"}` : label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-9 justify-start font-normal", from && "border-primary/50 bg-primary/5", className)}>
          <CalendarRange className="text-muted-foreground" />
          <span className="truncate">{text}</span>
          <ChevronDown className="ml-auto opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-col gap-0 p-0 sm:flex-row">
        <div className="flex flex-row flex-wrap gap-1 border-b p-2 sm:flex-col sm:border-r sm:border-b-0">
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              variant="ghost"
              size="sm"
              className="justify-start"
              onClick={() => {
                const r = rangeFor(p.key);
                onChange(r.from, r.to);
                setOpen(false);
              }}
            >
              {p.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="justify-start text-muted-foreground"
            onClick={() => {
              onChange(null, null);
              setOpen(false);
            }}
          >
            Any time
          </Button>
        </div>
        <Calendar
          mode="range"
          numberOfMonths={2}
          selected={selected}
          defaultMonth={selected?.from ?? new Date(now - 30 * DAY_MS)}
          onSelect={(r) => {
            if (!r?.from) return onChange(null, null);
            const start = istDayStart(istDay(r.from.getTime() + 12 * 3600_000));
            const end = istDayStart(istDay((r.to ?? r.from).getTime() + 12 * 3600_000)) + DAY_MS;
            onChange(start, end);
          }}
          disabled={{ after: new Date() }}
        />
      </PopoverContent>
    </Popover>
  );
}
