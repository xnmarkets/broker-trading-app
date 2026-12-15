import type { BoardQuote } from "@protrade/shared";

// The board is read and written several times a second, and database I/O is billed by document size.
// Field names made up more than half of it, so each quote is stored as one "|"-separated string.
// Only `lib/market.ts` uses this: everything else works with plain `BoardQuote`s.

const SEP = "|";

/** Field order is the storage format: only ever append to it. */
export function packQuote(q: BoardQuote): string {
  const { tiers: t, m1 } = q;
  return [
    q.bid, q.ask,
    t?.zero.bid, t?.zero.ask, t?.raw.bid, t?.raw.ask,
    q.rawBid, q.rawAsk,
    q.ts, q.at, q.streamed ? 1 : 0,
    q.prevClose, q.dayKey, q.dayHigh, q.dayLow,
    m1?.time, m1?.open, m1?.high, m1?.low, m1?.close,
  ]
    .map((x) => x ?? "")
    .join(SEP);
}

export function unpackQuote(s: string): BoardQuote {
  const f = s.split(SEP);
  const [bid, ask, zb, za, rb, ra, rawBid, rawAsk, ts, at, streamed, prevClose, dayKey, dayHigh, dayLow, time, open, high, low, close] = f;
  return {
    bid: bid!,
    ask: ask!,
    ...(zb && za && rb && ra ? { tiers: { zero: { bid: zb, ask: za }, raw: { bid: rb, ask: ra } } } : {}),
    ...(rawBid ? { rawBid } : {}),
    ...(rawAsk ? { rawAsk } : {}),
    ts: Number(ts),
    at: Number(at),
    streamed: streamed === "1",
    ...(prevClose ? { prevClose } : {}),
    ...(dayKey ? { dayKey } : {}),
    ...(dayHigh ? { dayHigh } : {}),
    ...(dayLow ? { dayLow } : {}),
    ...(time && open && high && low && close ? { m1: { time: Number(time), open, high, low, close } } : {}),
  };
}
