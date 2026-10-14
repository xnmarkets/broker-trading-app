# Market data: AllTick on Convex

**Provider:** [AllTick](https://alltick.co), used when `ALLTICK_TOKEN` is set on the Convex
deployment. Without a token the backend runs a built-in simulated feed.

| Data | AllTick interface | Used for |
| --- | --- | --- |
| Live bid/ask | WebSocket `wss://quote.alltick.co/quote-b-ws-api`, depth subscribe (cmd 22002 → push 22999) | Quotes, live candles, order fills, SL/TP, stop-out |
| Candles | REST `/quote-b-api/kline` (≤ 500 bars per call) | Chart history, previous daily close |
| Snapshot quotes | REST `/quote-b-api/depth-tick` | Prices of symbols that aren't streaming |

Symbol codes: FX pairs as-is, `GOLD` → XAUUSD, `Silver` → XAGUSD, `BTCUSDT` → BTCUSD,
`ETHUSDT` → ETHUSD (`packages/shared/src/symbols.ts`).

## Where each piece runs

| Piece | Convex function | Notes |
| --- | --- | --- |
| WebSocket to AllTick | `feedRunner.run` (Node action) | Runs only while the app is open. Hands off to a fresh action every 8.5 min (Node actions are capped at 10 min). |
| Quote ingest + trading engine | `feed.ingest` (mutation) | Once a second: stores quotes on the `board` document, rolls 1-minute candles, runs pending triggers, SL/TP and stop-out in one transaction. |
| REST rate gate | `alltick.claim` (mutation) | One shared gate for every REST call, so the plan's interval and daily cap hold across functions. |
| Chart history | `market.ensureHistory` → `alltick.fetchHistory` (action) | The chart's query is reactive, so bars appear when the fetch lands. |
| Background REST work | `alltick.maintain` (action) | At most one call every 30 s: seed missing quotes, load daily bars for the change %, refresh idle symbols every 20 min. |
| Simulated feed | `feed.mockTickLoop` (mutation) | Used when no token is set. No actions and no WebSocket. |

## AllTick plan limits

Set `ALLTICK_PLAN` to match your subscription. Limits come from AllTick's published interface docs.

| Plan | Live symbols (1 WS connection) | REST | Daily REST cap |
| --- | --- | --- | --- |
| free | 5 | 1 call / 10 s | 1,000 |
| basic | 100 | 1 call / s | 86,400 |
| premium | 200 | 10 / s | 864,000 |
| professional | 3,000 | 20 / s | 1,728,000 |

On the **free** plan:

- **Live slots.** Only 5 symbols stream at a time. Slots go first to symbols with open positions or
  pending orders, then to whatever is on screen, then to recent views and defaults. The other
  symbols show their last snapshot, marked "Tap to stream", and can't be traded until they stream.
- **REST.** Calls are spaced 10.5 s apart and stop at 950 a day (counted in UTC+8, AllTick's reset).
  After that, charts serve cached candles only.
- **Candles are fetched once.** Each symbol/timeframe is fetched once (500 bars) and stored. From
  then on the feed builds candles from live ticks while the symbol streams. It refetches only to
  fill a gap after the symbol stopped streaming.
- A failed fetch waits 60 s before retrying.

### Licensed symbols

AllTick answers `ret 604 "code unauthorized"` for any symbol the token isn't licensed for, and one
such symbol fails the whole batch (REST or WebSocket subscribe). Set `ALLTICK_SYMBOLS` to the app
symbols your token covers (currently `XAUUSD,BTCUSD,USDJPY`). The feed then streams, snapshots and
fetches history only for those, and the app lists only those (`market.status` returns them as
`symbols`).

## Convex free-tier budget

The feed runs only while at least one app is open and in the foreground, so an idle deployment uses
almost nothing. While the app is open, these are the limits that matter. The hours are estimates
from the function design, not measurements. Check **Usage** in the Convex dashboard for real numbers.

| Convex free limit (per month) | What uses it | Rough capacity |
| --- | --- | --- |
| Action compute: 20 GB-hours | The AllTick WebSocket action (512 MB Node runtime) | ~40 hours of live AllTick streaming |
| Database I/O: 1 GB | The once-a-second board write plus each open app's board subscription | ~30 hours with one app open |
| Function calls: 1,000,000 | One ingest per second, plus one board update per open app | ~130 hours with one app open |

The simulated feed uses no action compute, so only the last two rows apply to it.

To stretch the budget, slow the feed down:

```bash
npx convex env set FEED_INGEST_MS 2000    # quotes update every 2 s; roughly doubles the DB I/O hours
```

## Data-source switch

When the configured provider changes (for example, a token is added), the running feed stops, the
next heartbeat restarts it on the new source, and cached quotes and candles are purged so simulated
and real prices never mix. Open positions are not touched; they are simply valued at the new prices.
Reset the demo account after switching if you had positions open.

## Cost and licensing

- The free and paid personal AllTick plans are for your own use. Redistributing AllTick data to
  other users (a public app) needs a commercial agreement with AllTick. Confirm the licence before
  launching publicly.
- Attribution: the app shows the data source on the Welcome screen, on Home, and in Settings.

## Switching providers

AllTick specifics live in `convex/lib/alltick.ts` (protocol and REST), `convex/feedRunner.ts`
(WebSocket) and `convex/alltick.ts` (rate gate and history). The rest of the backend only sees raw
ticks `{ symbol, bid, ask, ts }` and candle bars, so another provider replaces those three files.
