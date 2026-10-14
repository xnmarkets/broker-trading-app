"use client";

import { useMutation } from "convex/react";
import { toast } from "sonner";
import { useMe } from "@/components/shell/me";
import { api } from "@/lib/convex";
import { downloadCsv } from "@/lib/csv";
import { errorMessage } from "@/lib/errors";
import { istDay } from "@/lib/format";

/**
 * CSV export of the rows on screen. Writes an audit row first; returns undefined when the role
 * can't export, so tables hide the button.
 */
export function useTableExport<T>(table: string, header: string[], toRow: (r: T) => Array<string | number | null | undefined>) {
  const me = useMe();
  const log = useMutation(api.admin.exports.logClientExport);
  if (!me.can("exports")) return undefined;
  return async (rows: T[]) => {
    try {
      await log({ table, rows: rows.length, filters: window.location.search.slice(1) || undefined });
      downloadCsv(`xn-markets-${table}-${istDay(Date.now())}.csv`, header, rows.map(toRow));
      toast.success(`Exported ${rows.length.toLocaleString("en-IN")} rows`, { description: "Recorded in the audit log." });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
}
