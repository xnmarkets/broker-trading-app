# Build Prompt — Forex Broker Trading App (React Native, end to end)

You are building a production-grade Forex/CFD broker platform from an empty repository. It consists of:

1. **Client Android app** in React Native (Expo)
2. **Admin panel** (Master account) in React Native (Expo, runs on web and Android)
3. **Backend**: API, WebSocket price stream, trading engine, ledger, and jobs (Node.js + TypeScript)

Build all three, wire them together, and deliver them runnable with one `docker compose up` plus an installable APK/AAB. Work milestone by milestone (section 12). Do not start a milestone until the previous one meets its acceptance criteria.

---

## 0. Project inputs (fill in before starting; use the defaults if left blank)

| Input | Default if blank |
|---|---|
| Broker / app name | `ProTrade` |
| Android package id | `com.protrade.app` |
| Existing broker infrastructure | **None** (confirmed): use the built-in trading engine (section 5). The broker has no liquidity provider and no price feed of its own |
| Market-data provider + API key | **Tiingo** (primary, forex + metals WebSocket), **Twelve Data** (second adapter). Use the **Mock provider** (random walk) until a key is supplied |
| Account base currency | USD |
| Languages | English, Hindi |
| Deposit methods shown to clients | Bank transfer, UPI, USDT (TRC20), all configurable by admin |
| Support email / phone | placeholder values in config |

If "existing broker infrastructure" is MT4/MT5, still build everything here. Implement the `ExecutionAdapter` and `MarketDataProvider` interfaces so that an MT5 bridge can replace the internal engine later without changing the apps (section 5.1).

---

## 1. Tech stack (use these unless there is a hard blocker)

**Monorepo**: pnpm workspaces + Turborepo, TypeScript `strict` everywhere.

```
apps/
  mobile/     Expo (latest SDK), Expo Router, client app (Android target)
  admin/      Expo (latest SDK), Expo Router, admin app (web + Android)
  server/     Fastify + TypeScript: REST API, WebSocket, trading engine, workers
packages/
  shared/     zod schemas, API types, enums, trading math (margin, P&L, pip value)
  ui/         shared RN components + dark theme tokens
  api-client/ typed REST + WebSocket client used by both apps
```

- **Mobile/Admin**: Expo Router, TanStack Query (REST), Zustand (live prices/session), react-hook-form + zod, expo-secure-store (tokens), expo-local-authentication (biometric unlock), expo-notifications (FCM push), i18next, react-native-webview (charts), expo-document-picker / expo-image-picker (KYC uploads). Use a dev client instead of Expo Go.
- **Charts**: TradingView **Lightweight Charts** (Apache-2.0, keep its attribution) rendered inside `react-native-webview`, with a typed `postMessage` bridge. Do not use the TradingView Advanced Charts library, which needs a separate license.
- **Server**: Fastify, `@fastify/websocket`, Prisma + PostgreSQL, Redis (price cache, pub/sub, rate limits), BullMQ (jobs), zod validation, pino logging, argon2 (passwords), `decimal.js` for all money/price math.
- **File storage**: S3-compatible storage (MinIO in docker-compose) with presigned upload URLs.
- **Build**: EAS Build profiles: `preview` → APK, `production` → AAB. Also document a local build (`npx expo prebuild` + Gradle) that doesn't need an EAS account.

---

## 2. Non-negotiable rules

1. **Money and prices are never JS floats.** Use `Decimal` on the server, `NUMERIC` in Postgres, and strings on the wire. Round only for display.
2. **The server is the only source of truth.** Clients send intents (symbol, side, volume, SL/TP). The server fills at *its own* current bid/ask. Never accept a price from the client for market orders.
3. **Every balance change is a ledger entry**, written inside a DB transaction together with the change it records. `balance` is derived from or reconciled with the ledger. Deposits, withdrawals, trade P&L, commissions, and admin adjustments are all ledger entry types.
4. **Idempotency keys** on order placement, deposit requests, and withdrawal requests.
5. **Row-level locking** (`SELECT … FOR UPDATE` on the account) for anything that changes balance or margin, so concurrent orders cannot overspend free margin.
6. **Every admin action is written to an audit log**: who, what, before/after, IP, timestamp.
7. No secrets in the mobile app bundle. All provider keys stay on the server.
8. Test the trading math and engine with unit tests before building UI on top of them.

---

## 3. Trading math (implement in `packages/shared`, test thoroughly)

Per-symbol spec (admin-editable): `symbol, type (forex|metal|crypto), baseCcy, quoteCcy, digits, pipSize, contractSize (forex 100000, XAUUSD 100, crypto 1), minLot, maxLot, lotStep, spreadMarkupPoints, commissionPerLot, tradingSessions, enabled`.

- Buy opens at **ask** and closes at **bid**. Sell opens at **bid** and closes at **ask**.
- Client price = provider price ± `spreadMarkupPoints` (applied symmetrically).
- `notional = lots × contractSize × openPrice` (in quote currency). Convert to USD with the current conversion rate (e.g. USDJPY: divide by the USDJPY rate; EURUSD: already USD).
- `requiredMargin = notionalUSD / accountLeverage` (symbol-level max leverage caps the account leverage).
- `floatingPnL = (closePrice − openPrice) × lots × contractSize × (buy ? 1 : −1)`, converted to USD.
- `equity = balance + Σ floatingPnL`
- `usedMargin = Σ position margins`
- `freeMargin = equity − usedMargin`
- `marginLevel = usedMargin > 0 ? equity / usedMargin × 100 : null` (display "—" when null)
- **Margin call** at `marginCallLevel` % (per account type, default 100): notify the client.
- **Stop-out** at `stopOutLevel` % (default 50): close the most-losing position first, recompute, repeat until above the level. Notify the client.
- Reject an order if `requiredMargin > freeMargin`, the market is closed, the symbol is disabled, the account is blocked, or the volume is outside min/max/step.
- Commission: `commissionPerLot × lots`, charged on open. Swaps are out of scope for v1, but leave a `swap` field on positions, set to 0.

Unit tests must cover EURUSD, USDJPY, XAUUSD, and BTCUSD for margin, P&L, and conversion, plus the edge cases of zero positions, stop-out cascade, and lot-step validation.

---

## 4. Market data

### 4.1 Provider abstraction
```ts
interface MarketDataProvider {
  connect(symbols: string[]): Promise<void>;
  onTick(cb: (t: { symbol: string; bid: string; ask: string; ts: number }) => void): void;
  getHistory(symbol: string, tf: Timeframe, from: number, to: number): Promise<Candle[]>;
}
```
Implement:
- `MockProvider`: random-walk ticks with realistic spreads and prices for every seeded symbol. It is the default and must make the whole app demo-able without keys.
- `TiingoProvider` (primary): real-time top-of-book bid/ask from Tiingo's forex WebSocket (includes XAUUSD/XAGUSD), plus intraday/daily history from Tiingo's forex REST API. Read Tiingo's current docs before implementing it. Map Tiingo symbol names (e.g. `eurusd`, `xauusd`) to our symbols.
- `TwelveDataProvider` (second adapter): same interface, using Twelve Data's WebSocket + `time_series`. It exists so the provider can be switched by config if Tiingo's license terms don't work out.
- Select the provider with env (`MARKET_DATA_PROVIDER=mock|tiingo|twelvedata`). The server makes **one** upstream connection and fans prices out to all clients. Clients never call the provider directly.
- **Attribution**: when `tiingo` is active, show "Data sourced by Tiingo" (linked to tiingo.com) on the market-watch screen, the chart screen, and the About section in Settings. Tiingo's terms require this when redistribution is licensed.
- Write `docs/market-data.md`: the active provider, the plan/license needed (Tiingo's redistribution license must be obtained from Tiingo sales before launch; the Free/Power/Commercial plans are internal-use only), rate limits, cost, and how to switch providers. This file is required, because the client asked for data source, cost, and licensing to be disclosed.

### 4.2 Price pipeline (server)
Provider → tick normalizer → apply spread markup → Redis (latest quote per symbol + pub/sub) → WebSocket fan-out to subscribed clients → tick processor (pending orders, SL/TP, stop-out) → candle aggregator.

- **Candles**: aggregate ticks into 1M, 5M, 15M, 30M, 1H, 4H, and 1D candles on **bid** price, and persist them. On startup, backfill history from the provider (or generate it for the mock).
- **WebSocket protocol** (JSON, versioned): `subscribe/unsubscribe {symbols}`, server pushes `quote`, `candle` (current forming candle per subscribed symbol+tf), `account` (balance/equity/margin snapshot), `position` (opened/updated/closed), `order`, `notification`. Heartbeat/ping every 15 s. The client auto-reconnects with backoff and resubscribes.
- Throttle quote pushes per client (max ~4/s per symbol) to protect mobile battery and bandwidth.

---

## 5. Trading engine (server)

### 5.1 Execution abstraction
```ts
interface ExecutionAdapter {
  placeOrder(accountId, req: PlaceOrderRequest): Promise<OrderResult>;
  modifyPosition(accountId, positionId, { sl, tp }): Promise<Position>;
  closePosition(accountId, positionId, volume?: string): Promise<ClosedTrade>;
  cancelOrder(accountId, orderId): Promise<void>;
}
```
Implement `InternalExecutionAdapter` fully. Add `Mt5ExecutionAdapter` as a documented stub that throws `NotImplemented`, with a note in `docs/mt5-integration.md` explaining that it would need the broker's MT5 Manager/Gateway API or a third-party bridge.

### 5.2 Internal engine features
- **Market orders**: Buy/Sell with volume, optional SL/TP, filled at the current server quote.
- **Pending orders**: Buy Limit, Sell Limit, Buy Stop, Sell Stop, with price, SL/TP, and optional expiry. Validate that the trigger price is on the correct side of the market.
- **SL/TP validation**: SL/TP must be on the correct side and at least `stopsLevel` points away.
- **Tick processor**: on every tick, trigger pending orders and SL/TP hits and run stop-out checks. It must be idempotent and must not double-close. Use a per-account lock or a single-threaded queue per account.
- **Modify SL/TP**, **close position** (full; partial close optional), **cancel pending order**.
- **Market hours**: per-symbol sessions (forex Mon 00:00 – Fri 23:59 server time; crypto 24/7). Reject orders when the market is closed and show "Market closed" in the app.
- **Net exposure** per symbol, visible to admin.

### 5.3 Price outage handling (market disruption)
- **Stale detection**: a symbol is **stale** when no tick has arrived for `staleAfterSeconds` (default 15, per symbol, admin-editable; ignore scheduled market closures). Keep the **last valid quote** (bid, ask, timestamp) for every symbol.
- **While a symbol is stale**:
  - reject new orders, closes, and modifications for it with the reason `PRICES_UNAVAILABLE`
  - do **not** trigger pending orders, SL/TP, or stop-out from stale or missing prices
  - freeze floating P/L at the last valid quote
  - push a `feed_status` WebSocket event so the apps show "Prices delayed, trading paused" (per symbol, or app-wide when every symbol is stale)
- **Admin action "Close all at last valid price"**: closes every open position (all symbols, or one selected symbol) at the last valid quote from before the outage. Buys close at the last valid bid, sells at the last valid ask. It also cancels pending orders. Before running, show a confirmation screen with the number of positions, the total P/L, and the quote timestamp. The action runs through the ledger like normal closes, is idempotent, and is written to the audit log. Each affected client gets a notification: "Your trade was closed at the last valid price (time) due to a price-feed outage, per the Terms & Conditions."
- **Resume**: when fresh ticks arrive, the symbol resumes automatically. Admin can instead keep trading paused manually (a "Trading paused" switch per symbol and globally) until they choose to resume.
- The rule must be the same for every client: no per-client or per-position choice of which trades to close.

---

## 6. Data model (Prisma, minimum)

`User` (client), `AdminUser` (separate table, role: SUPER_ADMIN | FINANCE | SUPPORT), `TradingAccount` (accountNumber, accountType, leverage, currency, balance, status ACTIVE|BLOCKED), `AccountType` (name, defaultLeverage, maxLeverage, marginCallLevel, stopOutLevel, commissionPerLot), `Symbol`, `Quote` (Redis only), `Candle`, `Order` (pending), `Position` (open), `Trade` (closed history), `LedgerEntry`, `Deposit`, `Withdrawal`, `PaymentMethod` (admin-configured bank/UPI/crypto details and instructions), `PayoutDetail` (client's saved bank/UPI/crypto address), `KycSubmission` + `KycDocument`, `Notification`, `NotificationPreference`, `PushToken`, `Announcement`, `RefreshToken`, `AuditLog`, `LegalDocument` (type, version, content, publishedAt), `TermsAcceptance` (userId, documentVersion, acceptedAt, ip), `FeedIncident` (start, end, affected symbols, action taken, admin). Symbols also get `staleAfterSeconds` and `tradingPaused`.

Deposit/Withdrawal status: `PENDING | APPROVED | REJECTED` (+ `rejectionReason`, `referenceId`, `proofFileKey`, `reviewedBy`, `reviewedAt`).

**Withdrawal hold**: on request, place the amount on hold (ledger `WITHDRAWAL_HOLD`) so it can't be traded away. On reject, release the hold. On approve, finalize it. A withdrawal cannot exceed `freeMargin` at request time.

---

## 7. Client app (`apps/mobile`)

**Design**: modern broker-style, **dark theme by default**, green = buy/profit, red = sell/loss, monospaced tabular digits for prices, and a price flash animation on tick change. Must look right on small (360dp) through large Android phones. Handle loading, empty, error, and offline states on every screen, and show a connection-status indicator for the live stream.

**Bottom tabs**: **Home | Trade | Positions | Wallet | Profile**. Settings and Notifications are stack screens.

### 7.1 Auth
Register (name, email, mobile, password, and a required checkbox to accept the Terms & Conditions and Risk Disclosure, storing the accepted version + timestamp), login, forgot password (email OTP), optional biometric unlock after first login. When admin publishes a new Terms version, existing clients must accept it on next login before trading. JWT access token (15 min) + rotating refresh token in secure-store. Blocked accounts see a clear message.

### 7.2 Home / Dashboard
Balance, Equity, Used Margin, Free Margin, Margin Level, Floating P/L (live), Account Number, Account Status, KYC badge, Quick **Deposit** / **Withdraw** buttons, watchlist preview (top pairs with live bid/ask), latest announcement banner, notification bell with unread count.

### 7.3 Trade
- **Market watch**: all enabled symbols grouped Forex / Metals / Crypto, with search and filter. Each row shows live Bid, Ask, Spread (points), and daily change %. Users can favorite symbols.
- **Symbol screen**: chart (7.4) + live bid/ask + Buy/Sell buttons.
- **Order ticket**: Market / Pending toggle, pending type, price (pending only), lot size stepper (respects min/step/max), SL, TP (optional, also entered as price), live **required margin** and **free margin after trade**, and a **confirmation sheet** before sending. Show the fill result or the server's rejection reason.

### 7.4 Charts (Lightweight Charts in WebView)
Candlestick chart for any symbol. Timeframes 1M, 5M, 15M, 30M, 1H, 4H, 1D. Loads historical OHLC via REST, then applies live candle updates from WebSocket. Includes pinch zoom/pan, crosshair with OHLC legend, bid and ask price lines, and markers for the user's open positions and SL/TP lines. **Indicators**: SMA, EMA, Bollinger Bands (overlay), RSI (separate pane), each toggleable with editable period. Compute indicators in the WebView from candle data. Lazy-load older history when the user scrolls left.

### 7.5 Positions
Tabs: **Open** (live P/L), **Pending**, **History**. Each row shows pair, side, lots, entry price, current/exit price, SL/TP, P/L, commission, open/close date-time. Actions: close position (with confirmation), modify SL/TP, cancel pending order. History filters by date range and symbol and shows a total P/L summary.

### 7.6 Wallet
- **Deposit**: amount, method picker (admin-configured methods with their instructions: bank details / UPI ID + QR / crypto address + network), transaction/reference ID field, payment proof upload. Status becomes Pending → Approved/Rejected.
- **Withdraw**: amount (≤ withdrawable), payout method (Bank: holder, account no., IFSC / UPI ID / crypto address + network), saved payout details. Status becomes Pending → Approved/Rejected (with reason).
- **History**: deposits and withdrawals as separate or combined lists with status chips, filters, and details view.
- Block withdrawals if KYC is not approved (configurable by admin).

### 7.7 Profile
Name, email, mobile, trading account details (number, type, leverage, currency), KYC status + submission flow (ID front/back, address proof, selfie; resubmit on rejection with reason shown), personal info edit, change password, link to Settings.

### 7.8 Settings
Notification preferences (per category), Security (change password, biometric toggle, active sessions / log out other devices), Language (EN/HI), **Legal** (Terms & Conditions, Risk Disclosure, Privacy Policy, all admin-editable), About (market-data attribution), Logout, App version + build number, support contact.

### 7.8.1 Price outage in the app
When the server reports a stale symbol (section 5.3), show a clear banner: **"Prices delayed, trading paused"** on the affected symbol screens (app-wide if every symbol is stale). Grey out the Buy/Sell, Close, and Modify buttons with the reason, and show the time of the last valid price. Never let the client submit an order against a stale price.

### 7.9 Notifications
Inbox screen (read/unread, mark all read) + push. Events: deposit approved/rejected, withdrawal approved/rejected, KYC approved/rejected, order filled, SL hit, TP hit, pending order triggered, margin call, stop-out, broker announcements. Tapping a notification deep-links to the relevant screen.

---

## 8. Admin panel (`apps/admin`): Master account

Separate app with separate login and a separate `AdminUser` table. **Mandatory TOTP 2FA**, short sessions, IP + user-agent in the audit log. Role-based access: FINANCE handles deposits/withdrawals, SUPPORT handles clients/KYC read + announcements, SUPER_ADMIN has everything. Primary target is web (desktop layout with data tables). It must also work on Android.

- **Dashboard**: total/active/blocked clients, new signups, today's deposits/withdrawals, pending queues (deposits, withdrawals, KYC), total client balance & equity, open positions count, net exposure per symbol, broker P/L (sum of client losses − profits) by period, simple charts.
- **Clients**: list with search/filter, create, edit, **block/unblock**, reset password, change account type/leverage, **manual balance adjustment** (credit/debit with mandatory reason → ledger + audit). The client detail page shows live balance/equity/margin/P&L, open positions, pending orders, trade history, transactions, KYC, and notifications sent. Admin can force-close a position.
- **Deposits**: queue with proof preview → Approve (credits balance via ledger) / Reject (reason). History with filters.
- **Withdrawals**: queue with payout details → Approve (after the admin pays manually; record payout reference) / Reject (reason; releases the hold). History with filters.
- **Symbols**: enable/disable, spread markup, digits, contract size, min/max/step lot, commission, max leverage, trading sessions.
- **Account types & leverage**: CRUD for account types with leverage, margin-call and stop-out levels.
- **Payment methods**: CRUD for deposit methods and their instructions/QR/addresses shown in the client app.
- **KYC**: queue, document viewer (presigned URLs), approve/reject with reason.
- **Trades**: all open positions and closed trades across clients, with filters.
- **Transactions**: full ledger view with filters.
- **Reports**: date-range reports for deposits, withdrawals, trades, client P/L summary, and ledger, with CSV export.
- **Announcements**: create/schedule, target all or selected clients, send as in-app + push.
- **Market status / price feed**: live status per symbol (live / stale / closed, seconds since last tick, last valid quote), a global and per-symbol **"Trading paused"** switch, and the **"Close all at last valid price"** action (section 5.3) with a confirmation screen showing the number of positions, total P/L, and quote timestamp. SUPER_ADMIN only.
- **Legal pages**: edit Terms & Conditions, Risk Disclosure, and Privacy Policy with versioning. Publishing a new Terms version forces clients to re-accept it. The default Terms template must include a **market-disruption clause**: if live prices are unavailable, trading is paused, and the broker may close open positions at the last valid price from before the outage. This applies the same way to all clients.
- **Admin users** (SUPER_ADMIN): CRUD, roles, reset 2FA. **Audit log** viewer.

---

## 9. Security & reliability

- Rate limiting on auth, order placement, and OTP endpoints. Account lockout after repeated failed logins.
- Server-side validation (zod) on every endpoint. Ownership checks on every client resource: a client may only read or modify their own accounts, positions, and transactions.
- Presigned upload URLs with content-type and size limits. KYC files are never publicly readable.
- CORS locked to the admin origin. Helmet-equivalent headers. HTTPS assumed in production.
- Graceful handling of provider disconnects as defined in section 5.3: auto-reconnect to the provider with backoff, and alert admins (push + admin dashboard) when the feed has been down for more than 60 s.
- Structured logs, `/health` and `/ready` endpoints, and a DB backup note in the deploy docs.

---

## 10. Seed data & demo

Seed script creates: symbols (XAUUSD, XAGUSD, EURUSD, GBPUSD, USDJPY, AUDUSD, USDCAD, USDCHF, NZDUSD, EURJPY, GBPJPY, BTCUSD, ETHUSD), account types (Standard 1:100, Pro 1:500), payment methods (sample bank/UPI/USDT), one SUPER_ADMIN (credentials printed + 2FA setup), and two demo clients with balance, open positions, and history. With the mock provider, the whole system must be fully usable offline from any real data vendor.

---

## 11. Testing

- **Unit**: trading math (section 3), order validation, SL/TP/pending triggers, stop-out cascade, ledger invariants (sum of entries = balance), stale detection (no triggers or orders on stale symbols), and "close all at last valid price" (right prices per side, idempotent, correct ledger entries).
- **Integration** (server, real Postgres/Redis in docker): auth flows, place/modify/close order, deposit approve → balance, withdrawal hold/approve/reject, concurrent orders cannot exceed free margin, ownership checks (client A cannot read client B).
- **Mobile E2E**: Maestro flows for login → place market order → see position → close → see history; deposit request; withdrawal request.
- CI (GitHub Actions): typecheck, lint, unit + integration tests on every push.

---

## 12. Milestones (each ends with its acceptance criteria met and committed)

1. **Foundation**: monorepo, docker-compose (Postgres, Redis, MinIO, server), Prisma schema + migrations, seed, shared trading math with passing unit tests.
2. **Market data**: provider abstraction, MockProvider, TiingoProvider, TwelveDataProvider, price pipeline, candle aggregation + history API, WebSocket stream, stale detection. *Accept:* a WS client receives live quotes and candles for all seeded symbols. Killing the provider connection marks symbols stale within `staleAfterSeconds`, and they recover automatically. The mock provider has a "simulate outage" switch for testing.
3. **Auth & accounts**: client + admin auth (admin 2FA), refresh rotation, account/profile APIs.
4. **Trading engine**: market/pending orders, SL/TP, modify/close/cancel, tick processor, margin call/stop-out, ledger. *Accept:* all engine unit + integration tests pass, including concurrency.
5. **Wallet & KYC APIs**: deposits, withdrawals with hold, payment methods, KYC uploads, notifications + push.
6. **Mobile app**: all screens in section 7, live data, charts with indicators, i18n (EN/HI), dark theme.
7. **Admin app**: all screens in section 8, with audit log.
8. **Hardening**: rate limits, stale-price handling, error/empty/offline states, Maestro E2E, CI green.
9. **Delivery**: EAS `preview` APK + `production` AAB, signing keystore instructions, `README.md` (setup, env vars, run, build), `docs/deploy.md` (VPS + docker compose + HTTPS via Caddy/Nginx + backups), `docs/market-data.md`, `docs/mt5-integration.md`, `docs/api.md` (or OpenAPI spec generated from Fastify schemas).

---

## 13. Out of scope (do not build unless asked)

Liquidity provider/bridge connectivity, broker licensing, automated payment-gateway collection (deposits are manual + admin-verified), automated payouts, swaps/rollover, copy trading, iOS release (the Expo codebase should stay iOS-compatible, but don't test or ship it), MT4/MT5 integration beyond the adapter stub.

---

## 14. Definition of done

- `docker compose up` + seed starts the full backend. The admin web app runs locally. The APK installs on a physical Android device and connects to the backend via a configurable API URL.
- A demo client can register (accepting the Terms), submit KYC, request a deposit, have it approved in admin, see live prices and charts, place/modify/close market and pending orders, see live P/L/equity/margin update, get SL/TP/margin-call notifications, and request a withdrawal that admin approves or rejects.
- With the mock provider's outage switch on, the app shows "Prices delayed, trading paused" and blocks trading. Admin's "Close all at last valid price" closes every position at the pre-outage price and notifies each client.
- All tests pass in CI. No TypeScript errors. No floats in money paths.
