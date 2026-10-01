import { TIMEFRAMES, TF_SECONDS, bucketStart, dec, type Candle, type Timeframe } from "@protrade/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

const maxS = (a: string, b: string) => (dec(a).gte(b) ? a : b);
const minS = (a: string, b: string) => (dec(a).lte(b) ? a : b);

export async function getMeta(ctx: QueryCtx, symbol: string, tf: Timeframe): Promise<Doc<"historyMeta"> | null> {
  return await ctx.db
    .query("historyMeta")
    .withIndex("by_symbol_tf", (q) => q.eq("symbol", symbol).eq("tf", tf))
    .unique();
}

export async function patchMeta(
  ctx: MutationCtx,
  symbol: string,
  tf: Timeframe,
  patch: Partial<Omit<Doc<"historyMeta">, "_id" | "_creationTime" | "symbol" | "tf">>,
): Promise<void> {
  const meta = await getMeta(ctx, symbol, tf);
  if (meta) {
    await ctx.db.patch(meta._id, patch);
  } else {
    await ctx.db.insert("historyMeta", {
      symbol,
      tf,
      syncedAt: 0,
      offset: 0,
      exhausted: false,
      pendingSince: null,
      failedAt: null,
      ...patch,
    });
  }
}

/** Inserts or replaces a candle; with `merge`, folds it into an existing bar instead. */
export async function upsertCandle(
  ctx: MutationCtx,
  symbol: string,
  tf: Timeframe,
  c: Candle,
  merge = false,
): Promise<void> {
  const existing = await ctx.db
    .query("candles")
    .withIndex("by_symbol_tf_time", (q) => q.eq("symbol", symbol).eq("tf", tf).eq("time", c.time))
    .unique();
  if (!existing) {
    await ctx.db.insert("candles", { symbol, tf, time: c.time, open: c.open, high: c.high, low: c.low, close: c.close });
  } else if (merge) {
    await ctx.db.patch(existing._id, {
      high: maxS(existing.high, c.high),
      low: minS(existing.low, c.low),
      close: c.close,
    });
  } else {
    await ctx.db.patch(existing._id, { open: c.open, high: c.high, low: c.low, close: c.close });
  }
}

/**
 * A 1-minute candle just closed on the live stream: store it and fold it into the forming bar of
 * every higher timeframe (aligned to the provider's bucket offset).
 */
export async function rollMinute(ctx: MutationCtx, symbol: string, m1: Candle): Promise<void> {
  await upsertCandle(ctx, symbol, "1m", m1);
  for (const tf of TIMEFRAMES) {
    if (tf === "1m") continue;
    const offset = (await getMeta(ctx, symbol, tf))?.offset ?? 0;
    const time = bucketStart(m1.time, tf, offset);
    await upsertCandle(ctx, symbol, tf, { ...m1, time }, true);
  }
}

/** Provider bucket alignment (e.g. daily bars starting 22:00 UTC) so live bars land in the same buckets. */
export function detectOffset(bars: Candle[], tf: Timeframe): number {
  const size = TF_SECONDS[tf];
  if (size < 3600 || bars.length === 0) return 0;
  const counts = new Map<number, number>();
  for (const b of bars.slice(-50)) {
    const off = ((b.time % size) + size) % size;
    counts.set(off, (counts.get(off) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}
