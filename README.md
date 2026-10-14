# ProTrade: demo trading app

A forex / metals / crypto trading app with **virtual money** and **real market data from AllTick**.
Users sign in with their phone number (Clerk, SMS code) and get a $10,000 demo account that follows
them to any device. There is no admin panel yet.

```text
apps/mobile       Expo SDK 57 (React Native 0.86) client app, Android first
apps/backend      Convex backend: market feed, candles, trading engine, database
packages/shared   Symbol specs, trading math (decimal.js), shared types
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
npx convex env set ALLTICK_SYMBOLS XAUUSD,BTCUSD,USDJPY   # symbols your token is licensed for
```

AllTick rejects a whole request ("code unauthorized") if it names a symbol the token isn't licensed
for. `ALLTICK_SYMBOLS` lists the app symbols to use; the app shows only those. The current free token
covers XAUUSD, BTCUSD and USDJPY. Leave it unset to use all 13 symbols.

The next time the app is opened, the backend notices the change, clears cached simulated candles,
and starts streaming from AllTick. See [docs/market-data.md](docs/market-data.md) for the plan
limits and the Convex free-tier budget.

### ProTrade Pro (Razorpay)

Pro is a paid pass (₹199 for 1 month, ₹1,499 for 12 months) that unlocks the Performance screen:
win rate, profit factor, equity curve and results by market. It never adds virtual funds, and nothing
is ever paid out: virtual balances have no monetary value. Real-money deposits and withdrawals are
out of scope by design.

```bash
cd apps/backend
npx convex env set RAZORPAY_KEY_ID rzp_test_…          # Razorpay Dashboard → API keys
npx convex env set RAZORPAY_KEY_SECRET …
npx convex env set RAZORPAY_WEBHOOK_SECRET …           # optional, see below
```

- `rzp_test_` keys run in test mode. Pay with test netbanking ("Success" on the demo bank page), UPI
  `success@razorpay`, or card 4111 1111 1111 1111.
- Checkout runs in a WebView in redirect mode. Razorpay posts the result to
  `<CONVEX_SITE_URL>/razorpay/callback`. The backend checks the signature and asks Razorpay for the
  payment before activating Pro.
- The Pro screen also reconciles payments the app never confirmed. For an extra safety net, add a
  Razorpay webhook to `<CONVEX_SITE_URL>/razorpay/webhook` (events `payment.captured`, `order.paid`)
  and set `RAZORPAY_WEBHOOK_SECRET` to its secret.

### Phone sign-in (Clerk)

1. In the Clerk Dashboard, enable sign-up and sign-in with **Phone number** (SMS code) and turn off
   required email and password. Under **SMS → Settings**, enable India (+91); only US and Canada are
   on by default. Under **Integrations → Convex**, click **Activate**.
2. Put the publishable key in `apps/mobile/.env`:
   `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…`
3. Give Convex the Frontend API URL, then push so `auth.config.ts` picks it up:

```bash
cd apps/backend
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npx convex dev --once
```

With a development key (`pk_test_`), the welcome screen also shows **Continue as dev**. It signs in
with Clerk's test number +1 201 555 0100 and code 424242; no SMS is sent. SMS codes aren't included in
Clerk's free plan in production.

### On a phone over USB

Expo Go isn't used for testing. With the phone plugged in (USB debugging on):

```bash
pnpm phone            # build against the dev backend, install, and open on the phone
CLEAN=1 pnpm phone    # regenerate android/ first, after adding native packages
```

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
pnpm test        # trading math (33 tests) + backend engine and billing on convex-test (32 tests)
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
- **ProTrade Pro**: a Razorpay-paid pass that unlocks performance analytics (see above). The
  practice-trading notice is shown on the welcome screen and in Settings (`src/lib/legal.ts`).

Not built yet (per the full spec in `BUILD_PROMPT.md`): auth, admin panel, KYC, push notifications, and
Hindi. Real-money deposits and withdrawals will not be built: the app is a simulator, and Razorpay is
used only for the Pro pass.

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
