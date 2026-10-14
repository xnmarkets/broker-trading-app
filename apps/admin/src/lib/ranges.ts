import { DAY_MS, istDay, istDayStart } from "./format";

// Date-range presets in IST, with the matching previous period for deltas.

export type RangeKey = "today" | "7d" | "30d" | "month" | "custom";

export interface Range {
  key: RangeKey;
  from: number;
  to: number;
  prevFrom: number;
  prevTo: number;
  label: string;
}

export function rangeFor(key: RangeKey, now = Date.now(), custom?: { from: number; to: number }): Range {
  const todayStart = istDayStart(istDay(now));
  const end = now + 1;
  switch (key) {
    case "today":
      return { key, from: todayStart, to: end, prevFrom: todayStart - DAY_MS, prevTo: todayStart, label: "Today" };
    case "7d":
      return { key, from: todayStart - 6 * DAY_MS, to: end, prevFrom: todayStart - 13 * DAY_MS, prevTo: todayStart - 6 * DAY_MS, label: "Last 7 days" };
    case "month": {
      const day = istDay(now);
      const from = istDayStart(`${day.slice(0, 8)}01`);
      const len = end - from;
      return { key, from, to: end, prevFrom: from - len, prevTo: from, label: "This month" };
    }
    case "custom":
      if (custom) {
        const len = custom.to - custom.from;
        return { key, from: custom.from, to: custom.to, prevFrom: custom.from - len, prevTo: custom.from, label: "Custom" };
      }
      return rangeFor("30d", now);
    default:
      return { key: "30d", from: todayStart - 29 * DAY_MS, to: end, prevFrom: todayStart - 59 * DAY_MS, prevTo: todayStart - 29 * DAY_MS, label: "Last 30 days" };
  }
}

/** Every IST day in [from, to) as "yyyy-MM-dd". */
export function daysIn(from: number, to: number): string[] {
  const out: string[] = [];
  for (let t = istDayStart(istDay(from)); t < to; t += DAY_MS) out.push(istDay(t));
  return out;
}
