import {
  describeRule,
  getSpec,
  pointsPerPip,
  dec,
  type AccountType,
  type SpreadHeld,
  type SpreadLevel,
  type SpreadRule,
  type SpreadUnit,
  type SymbolSpec,
} from "@protrade/shared";
import { api, type FunctionReturnType } from "@/lib/convex";

export type SymbolRow = FunctionReturnType<typeof api.admin.markets.symbols>[number];
export type GlobalSpread = FunctionReturnType<typeof api.admin.spreads.global>;
export type Group = FunctionReturnType<typeof api.admin.spreads.groups>[number];
export type Change = FunctionReturnType<typeof api.admin.spreads.history>["page"][number];
export type State = NonNullable<Change["before"]>;
export type Levels = Partial<Record<SpreadLevel, readonly SpreadRule[]>>;

/** How the page shows spreads: for which account type and in which unit. */
export type View = { type: AccountType; unit: SpreadUnit };

/** A symbol's spec with its base spread and limits, before any spread rule. */
export const baseSpecOf = (r: SymbolRow): SymbolSpec => ({ ...getSpec(r.symbol)!, ...r.effective, newsUntil: r.newsUntil });

/** The global rules in force: the all-symbols default counts only while it's switched on. */
export const globalRulesOf = (g: { enabled: boolean; rule: SpreadRule | null; symbolRules: readonly SpreadRule[] }): SpreadRule[] => [
  ...g.symbolRules,
  ...(g.enabled && g.rule ? [g.rule] : []),
];

/** Points as a number in the chosen unit, e.g. 15 points → "1.5" pips on EURUSD. */
export function inUnit(points: number, spec: SymbolSpec, unit: SpreadUnit): string {
  return unit === "points" ? String(points) : dec(points).div(pointsPerPip(spec)).toString();
}

export const signed = (points: number, spec: SymbolSpec, unit: SpreadUnit) => `${points > 0 ? "+" : points < 0 ? "−" : ""}${inUnit(Math.abs(points), spec, unit)}`;

/** Whole points from a spread typed in points or pips (never negative), or null when it isn't one. */
export function parsePoints(input: string, spec: SymbolSpec, unit: SpreadUnit): number | null {
  const t = input.trim();
  if (!/^\d{1,7}(\.\d{1,4})?$/.test(t)) return null;
  const pts = unit === "pips" ? dec(t).mul(pointsPerPip(spec)) : dec(t);
  return pts.isInteger() && pts.lte(1_000_000) ? pts.toNumber() : null;
}

export const SOURCE_LABEL: Record<SpreadLevel | "base", string> = { client: "Client", group: "Group", global: "Global", base: "Base" };

export const HELD_LABEL: Record<SpreadHeld, string> = {
  min: "Held at the minimum spread",
  max: "Held at the maximum spread",
  news: "Held at the news spread",
  rollover: "Held at the rollover spread",
};

export const ruleLine = (r: SpreadRule) => `${r.symbol ?? "All symbols"}: ${describeRule(r)}`;
export const rulesText = (rules: readonly SpreadRule[]) => (rules.length ? rules.map(ruleLine).join(", ") : "no spreads");

/** A history entry's settings as labelled values; the history shows the ones that differ. */
export function describeState(s: State | null): Record<string, string> {
  if (!s) return {};
  switch (s.scope) {
    case "global":
      return { "Global spread": s.enabled ? "On" : "Off", "All symbols": describeRule(s.rule) };
    case "symbol": {
      const x = s.spread;
      const p = (n: number) => `${n} points`;
      return {
        "Spread type": x.spreadType === "fixed" ? "Fixed" : "Floating",
        "Base, Standard": p(x.standard),
        "Base, Zero": p(x.zero),
        "Base, Raw": p(x.raw),
        Minimum: p(x.minSpreadPoints),
        Maximum: x.maxSpreadPoints === null ? "No maximum" : p(x.maxSpreadPoints),
        "News (at least)": p(x.newsSpreadPoints),
        "Rollover (at least)": p(x.rolloverSpreadPoints),
        Additional: describeRule(x.rule),
      };
    }
    case "group":
      return { Name: s.name, ...Object.fromEntries(s.rules.map((r) => [r.symbol ?? "All symbols", describeRule(r)])) };
    case "client":
      return { Group: s.groupName ?? "None", ...Object.fromEntries(s.rules.map((r) => [r.symbol ?? "All symbols", describeRule(r)])) };
  }
}

export function changedFields(before: State | null, after: State | null): Array<{ field: string; from: string; to: string }> {
  const a = describeState(before);
  const b = describeState(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => ({ field: k, from: a[k] ?? "Not set", to: b[k] ?? "Not set" }));
}

