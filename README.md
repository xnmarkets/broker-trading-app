# ProTrade: demo trading app

A forex / metals / crypto trading app with **virtual money** and **real market data from AllTick**.
There is no sign-up and no admin panel yet. Each device gets its own $10,000 demo account.

```text
apps/mobile       Expo SDK 57 (React Native 0.86) client app, Android first
apps/backend      Convex backend: market feed, candles, trading engine, database
packages/shared   Symbol specs, trading math (decimal.js), shared types
archive/          The earlier Fastify + SQLite server, kept for reference (safe to delete)
```

The backend is hosted free on [Convex](https://convex.dev). There is no server to run: the app
talks to the Convex deployment directly and gets live updates over Convex's own WebSocket.

## Run it

Requirements: Node 22+, pnpm 9, and an Android phone with **Expo Go (SDK 57)** or an emulator.

```bash
pnpm install
pnpm mobile          # scan the QR code with Expo Go
```

The app is already pointed at the dev deployment through `apps/mobile/.env`
(`EXPO_PUBLIC_CONVEX_URL`). It works from any network; the phone doesn't need to be on your Wi-Fi.

To change backend code, run `pnpm backend` (`convex dev`). It pushes `apps/backend/convex/` to the
dev deployment on every save.

### Real AllTick data

Without a token, the backend runs a simulated feed. To switch to real prices:

```bash
cd apps/backend
npx convex env set ALLTICK_TOKEN <your token>     # from alltick.co → Dashboard → API keys
npx convex env set ALLTICK_PLAN free              # free | basic | premium | professional
```

The next time the app is opened, the backend notices the change, clears cached simulated candles,
and starts streaming from AllTick. See [docs/market-data.md](docs/market-data.md) for the plan
limits and the Convex free-tier budget.

### Production deployment and APK

Two Convex deployments exist in the `protrade` project:

| Deployment | URL | Used by |
| --- | --- | --- |
| dev (`peaceful-emu-963`) | `https://peaceful-emu-963.convex.cloud` | `pnpm mobile` / Expo Go (`apps/mobile/.env`) |
| production (`watchful-ibis-329`) | `https://watchful-ibis-329.convex.cloud` | Release builds (`apps/mobile/.env.production`) |

They have separate data and separate environment variables.

```bash
pnpm deploy:backend                                             # typecheck, then push to production
cd apps/backend && npx convex env set ALLTICK_TOKEN <token> --prod

# Release APK, built locally (JDK 17 + Android SDK):
cd apps/mobile
npx expo prebuild -p android --clean --no-install
cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
# → android/app/build/outputs/apk/release/app-release.apk
```

The APK is signed with the default debug keystore. That is fine for installing it directly on
phones ("install from unknown sources"), but not for the Play Store: generate a release keystore
before publishing there.

## Tests

```bash
pnpm test        # trading math (33 tests) + backend engine on convex-test (15 tests)
pnpm typecheck
```

## What's in v1

- **Markets**: 13 symbols (9 FX pairs, gold, silver, BTC, ETH) with live bid/ask, spread, day change,
  search, filters and favorites.
- **Charts**: TradingView Lightweight Charts in a WebView. 1M to 1D timeframes, live forming candle,
  bid/ask lines, position entry / SL / TP lines and markers, SMA / EMA / Bollinger / RSI, and
  lazy-loading of older history.
- **Trading**: market and pending orders (limit / stop, optional expiry), SL / TP, modify, close,
  and cancel. Every order goes through a confirmation step and is idempotent.
- **Account**: live equity, margin, free margin and margin level. Margin call at 100 %; stop-out at
  50 % closes the most-losing position first.
- **Wallet**: add demo funds, reset the account, and a full transaction ledger.
- **Safety**: a stale-feed guard. With no fresh tick for 20–45 s, trading pauses with "Prices
  delayed" and P/L freezes at the last valid price.
- **Inbox**: notifications for fills, SL / TP hits, margin calls and stop-outs.

Not built yet (per the full spec in `BUILD_PROMPT.md`): auth, admin panel, KYC, real deposits and
withdrawals, push notifications, and Hindi.

## How the backend works

- **One `board` document** holds every symbol's latest quote and the feed status. The app subscribes
  to it and derives feed states, day change and live P/L on the device.
- **The feed runs only while the app is open.** The app sends a presence heartbeat every 15 s. The
  first heartbeat starts the feed; it stops about 45 s after the last one. With AllTick, the feed is a
  Node action holding the WebSocket, handing off to a fresh action every 8.5 minutes. The simulated
  feed is a self-rescheduling mutation.
- **Once a second** the feed writes fresh quotes and, in the same transaction, runs pending-order
  triggers, SL / TP and stop-out checks.
- **While the app is closed, nothing is processed.** SL / TP and pending orders are checked against
  the current price when the feed next starts, not against prices in between.
- Money and prices are decimal strings handled with `decimal.js`, never JS floats. Every balance
  change is a ledger row written in the same transaction as the change.
- Demo accounts have no login. The account id stored on the device is the only credential.
