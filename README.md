# XN Markets: demo trading app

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

### XN Markets Pro (Razorpay)

Pro is a paid pass (₹199 for 1 month, ₹1,499 for 12 months) that unlocks the Performance screen:
win rate, profit factor, equity curve and results by market. It never adds virtual funds.

Deposits (Wallet → Deposit) also go through Razorpay: the user pays in rupees and gets virtual demo
funds (`DEPOSIT_PAISE_PER_USD` in `convex/billing.ts`, default ₹1 per $100, $100–$100,000 per deposit).
Nothing is ever paid out: virtual balances have no monetary value, and Withdraw only removes virtual
funds from the balance.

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

Two Convex deployments exist in the `xn-market` project (team `wealth-academy`):

| Deployment | URL | Used by |
| --- | --- | --- |
| dev (`effervescent-roadrunner-942`) | `https://effervescent-roadrunner-942.ap-southeast-2.convex.cloud` | `pnpm mobile` / Expo Go (`apps/mobile/.env`) |
| production (`rugged-canary-552`) | `https://rugged-canary-552.convex.cloud` | Release builds (`apps/mobile/.env.production`) |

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

## Admin console (`apps/admin`)

A Next.js + shadcn/ui site for running XN Markets: users, Pro payments and refunds, plans and
coupons, markets and risk, messages, support, legal documents, app settings, admins and the audit
log. Every admin action is permission-checked on the server and audited.

```bash
cp apps/admin/.env.example apps/admin/.env.local   # fill in the XN Markets Admin Clerk keys
pnpm admin                                         # http://localhost:3100
```

**One-time setup on a Convex deployment** (from `apps/backend`):

```bash
npx convex env set CLERK_ADMIN_JWT_ISSUER_DOMAIN https://<admin-app>.clerk.accounts.dev
npx convex env set CLERK_ADMIN_SECRET_KEY sk_...     # XN Markets Admin Clerk app (invites, 2FA status)
npx convex env set CLERK_APP_SECRET_KEY sk_...       # the mobile Clerk app (ban, sign-out, erase)
npx convex env set CLERK_APP_DASHBOARD_URL https://dashboard.clerk.com/apps/<app>/instances/<instance>
npx convex env set ADMIN_SITE_URL https://<admin-site>
npx convex run admin/migrations:run
npx convex run admin/bootstrap:createOwner '{"email":"you@example.com"}'
npx convex run admin/seed:demo                       # dev only: refuses on prod
```

Sign in at `/sign-in` with that email; the first Owner then invites everyone else from
**Admins & roles**. On production also set `APP_ENV=prod`.

**Vercel:** two projects with root directory `apps/admin`: `protrade-admin-dev` (Convex dev, dev
Clerk keys) and `protrade-admin` (Convex prod, production Clerk keys), each with the variables
from `.env.example`.

**Roles** (the full matrix is on the Admins & roles page and in
`apps/backend/convex/admin/permissions.ts`):

| Role | Can do |
| --- | --- |
| Owner | Everything, including managing admins |
| Admin | Everything except managing admins |
| Support | Users, support inbox, one-to-one messages; virtual adjustments up to $100,000 and Pro grants up to 30 days |
| Finance | Payments, refunds, plans and coupons |
| Viewer | Read-only dashboard, users and payments |

## Tests

```bash
pnpm test        # trading math (33 tests) + backend engine and billing on convex-test (32 tests)
pnpm typecheck
```

## What's in v1

- **Markets**: 14 symbols (9 FX pairs, gold, silver, WTI oil, BTC, ETH) with live bid/ask, spread, day change,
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
- **XN Markets Pro**: a Razorpay-paid pass that unlocks performance analytics (see above). The
  practice-trading notice is shown on the welcome screen and in Settings (`src/lib/legal.ts`).

Not built yet (per the full spec in `BUILD_PROMPT.md`): auth, admin panel, KYC, push notifications, and
Hindi. Real-money withdrawals (payouts) will not be built: the app is a simulator, and Razorpay is used
for the Pro pass and for buying virtual demo funds.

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

### Account types, pricing and the execution log

- **Account types.** Each user picks one on "Choose account type" (shown once for a new account,
  then from Settings or the account chip on Home). Switching needs no open positions or orders;
  positions and orders keep the type they opened under.

  | Type | Spread | Commission (per lot, per side) | Suitable for |
  |---|---|---|---|
  | Standard | market + 1.0 pip on FX (gold +$0.30) | none | beginners |
  | Zero Spread | market spread, from 0.0 pips | $3.50 FX · $5.00 gold · $3.00 oil | scalping / low cost |
  | Raw Spread | market spread, from 0.0 pips | $2.50 FX · $3.50 gold · $2.00 oil | advanced traders |

  Defaults live in `packages/shared/src/symbols.ts`; admins override them per symbol.
- **Quotes.** The feed prices every tick once per account type (`clientQuote` in
  `packages/shared/src/math.ts`): floating = market spread + the type's spread, fixed = the
  type's spread around the market mid; then held between the symbol's min and max spread, and
  widened to at least the news spread while news mode is on and the rollover spread 23:55–00:05
  server time. The board stores Standard as `bid/ask` and the others under `tiers`.
- **Server time** is New York + 7 h (GMT+2 in winter, GMT+3 in summer), so the daily rollover is
  00:00. Trading hours (e.g. gold 00:05–23:59) are in server time; outside them orders are refused
  as "Market closed".
- **Commission** is charged per lot on opening and again on closing, at the rate the position
  opened with. The open side is rounded to cents and the close side takes the rest of the rounded
  round trip: 0.01 lot at $3.50 = $0.04 + $0.03 = $0.07; 1.00 lot = $7.00.
- **Spread** is shown in pips for forex and as a price for everything else ("$0.30" per oz on
  gold). Spread cost = spread × contract size × lots (XAUUSD: 100 oz per lot), recorded at opening;
  it's inside the entry/exit prices, so it isn't subtracted again. Trade history shows gross P/L,
  commission (open + close), swap and net P/L separately.
- **Admin (Markets & risk → Symbols):** per symbol: spread type, min / max / news / rollover
  spread, spread and commission per account type, min / max lot, max leverage, trading hours,
  pause. "News" turns news mode on for 15 min – 4 h.
- **Execution log (Markets & risk → Executions):** every fill and every rejected order, with the
  account type, market Bid/Ask, markup, client Bid/Ask, requested price (what the user saw, the
  pending price, or the SL / TP level), executed price, slippage (positive = worse for the user)
  and commission.
- **Bid/Ask:** buys open at the client Ask and close at the client Bid; sells the other way round.
  SL / TP and P/L use the closing side of the position's own account type.
- **Not built:** swap (overnight financing) is shown but never charged. USOIL uses AllTick code
  `USOIL`; check it against your plan's product list.
- Demo accounts have no login. The account id stored on the device is the only credential.
