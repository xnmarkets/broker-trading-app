# Build Prompt: XN Markets Admin (web)

You are building the admin website for **XN Markets**, a trading-simulator mobile app, inside this
repository, as a **Next.js app styled with shadcn/ui and deployed on Vercel**. The client must be able to run the whole product from this site without asking for
changes: every user, account, payment, market setting, message and legal text is visible and
manageable here, every action is audited, and the site looks and feels like a premium fintech
console.

Read this whole file, then `README.md`, `docs/market-data.md`, `apps/backend/convex/schema.ts` and
the existing Convex functions before writing code. Work milestone by milestone (section 12). Don't
start a milestone until the previous one meets its acceptance criteria.

---

## 1. Product rules you must not break

XN Markets is a **simulator**. Users practise trading with **virtual US dollars that have no monetary
value**. The only real money in the system is **XN Markets Pro**, a feature pass sold through
Razorpay. This is required by the client's development agreement and by Indian law (FEMA, RBI
directions, the Online Gaming Act 2025).

- **Real money stays out of trading.** Never build deposits, withdrawals, payouts, cash-out,
  transfers between users, prizes or paid contests. There is no withdrawal queue, because nothing
  can be withdrawn.
- **Virtual adjustments are virtual only.** Admin adjustments to a balance are virtual, labelled
  "virtual" everywhere in the UI, and never linked to a payment.
- **Real money in the admin is Pro only:** the Razorpay orders, payments and **refunds** for Pro.
- **No tips:** no investment advice, signals or tips sent to users.
- **Notice stays:** the practice-trading notice (`apps/mobile/src/lib/legal.ts`, Schedule C) stays
  on the welcome screen and in Settings. Admins can edit its wording through legal-document
  versioning (section 6.10), but can never remove it.
- **No card or bank data:** never store card, UPI or bank details. Razorpay holds them; link to the
  Razorpay dashboard instead.

If a requested feature conflicts with these rules, leave it out and say why in the PR description.

---

## 2. What exists today

**Monorepo** (pnpm workspaces, TypeScript strict):

```text
apps/mobile       Expo SDK 57 / React Native 0.86 Android app (expo-router, zustand, Convex React client)
apps/backend      Convex backend (functions in apps/backend/convex)
packages/shared   Symbol specs, trading math (decimal.js), shared types
```

**Convex deployments** (project `xn-market`, team `wealth-academy`): dev `effervescent-roadrunner-942`, prod `rugged-canary-552`. Each has its own data and
environment variables. Env vars are declared in `apps/backend/convex/convex.config.ts` (typed
`env`).

**Auth.** Mobile users sign in with their **phone number + SMS code** through Clerk (`@clerk/expo`).
`apps/backend/convex/auth.config.ts` trusts the Clerk issuer in `CLERK_JWT_ISSUER_DOMAIN`. Each
account has `owner = identity.tokenIdentifier`, and every account-scoped function checks ownership
through `lib/auth.ts` (`ownedAccount`, `viewerId`).

**Data model** (`schema.ts`; money and prices are decimal strings handled with decimal.js, never
floats):

| Table | What it holds |
| --- | --- |
| `accounts` | number, leverage, virtual `balance`, `status` ACTIVE / BLOCKED, margin call / stop-out levels, `proUntil`, `owner`, `phone` |
| `positions`, `orders`, `trades` | open positions, pending orders, closed trades (with `reason`: manual, sl, tp, stop_out, reset) |
| `ledger` | every virtual balance change: DEPOSIT (demo funds), TRADE_PNL, COMMISSION, RESET |
| `notifications` | in-app inbox per account (kinds in `schema.ts`, including `pro_activated`) |
| `payments` | one row per Razorpay order for Pro: plan, amount (paise), status created / paid / failed, paymentId, method, paidAt |
| `board` | single document: latest quote per symbol, live slots, feed status |
| `candles`, `historyMeta` | chart history |
| `presence` | app heartbeats (clientId, accountId, focus, seenAt); keeps the market feed running |
| `kv` | AllTick REST rate gate (calls per day) |

**Other existing pieces:**
- **Trading engine:** `lib/engine.ts`. It handles orders, SL/TP, margin, stop-out and the ledger;
  `placeOrder` already rejects BLOCKED accounts with `ACCOUNT_BLOCKED`.
- **Market data:** AllTick free plan. Only XAUUSD, BTCUSD and USDJPY are licensed (`ALLTICK_SYMBOLS`),
  with 5 live symbols, 1 REST call per 10 s and about 950 calls a day. The feed runs only while an
  app is open. Details are in `docs/market-data.md`.
- **Billing:** `billing.ts`, `lib/billing.ts` and `http.ts`. Plans are hardcoded in `PRO_PLANS`
  (₹199 / 30 days, ₹1,499 / 365 days). The redirect callback (`/razorpay/callback`) and the webhook
  (`/razorpay/webhook`) activate Pro idempotently through `internal.billing.markPaid`.
- **Crons:** expire pending orders (1 min); prune presence (24 h).
- **Tests:** `pnpm test` runs 33 shared and 38 backend tests (convex-test). Keep them all passing.

**Brand** (match the app): dark ink surfaces `#06080B` / `#0D1015` / `#13171E`, iris accent
`#8A7BFF` / `#6F5CF6`, mint `#22D39A` for profit, coral `#FF5470` for loss, amber `#F7B955` for
warnings. Inter for UI, JetBrains Mono for numbers. Logo: the rounded iris gradient square with a
white trend arrow (`apps/mobile/src/components/chrome.tsx`).

---

## 3. Tech stack: Next.js + shadcn/ui on Vercel

### 3.1 Next.js app

- **Location:** `apps/admin`, package name `@protrade/admin`, in the pnpm workspace. Create it with
  `pnpm create next-app@latest apps/admin --ts --tailwind --eslint --app --src-dir --import-alias "@/*"`.
- **Router:** Next.js latest stable with the **App Router**, TypeScript strict.
- **Rendering:** data comes from Convex in the browser, so pages are mostly client components that
  use Convex hooks. Server components are used only for layout shells and metadata. There are no
  API routes and no database in Next.js.
- **Workspace packages:** in `next.config.ts`, set
  `transpilePackages: ["@protrade/shared", "@protrade/backend"]` so the app can import Convex's
  generated `api` types and the shared trading code.
- **Supporting libraries:**
  - `next-themes` for dark/light mode, with dark as the default;
  - `nuqs` to keep filters, sorting and pages in the URL;
  - `date-fns` + `date-fns-tz` for IST dates;
  - `zod` + `react-hook-form` for forms.
- **Scripts:** `dev`, `build`, `start`, `lint` and `typecheck` in `apps/admin/package.json`, plus
  `"admin": "pnpm --filter @protrade/admin dev"` in the root `package.json`.

### 3.2 shadcn/ui is the only component library

- **Setup:** run `npx shadcn@latest init` in `apps/admin` (style **new-york**, CSS variables on).
  Add components with `npx shadcn@latest add …`. They live in `src/components/ui/` and are owned by
  the repo.
- **No other UI kits:** no MUI, Ant, Chakra or Mantine. Feature components go in
  `src/components/<feature>/`, built only from shadcn primitives and Tailwind. Extend shadcn through
  variants (`cva`) and props, not by rewriting its internals.
- **Theme:** map the XN Markets brand onto shadcn's CSS variables in `src/app/globals.css`, in
  `:root` for light and `.dark` for dark:

  | shadcn variable | XN Markets value (dark) |
  | --- | --- |
  | `background` / `card` / `popover` | `#06080B` / `#0D1015` / `#13171E` |
  | `foreground` / `muted-foreground` | `#EDF0F5` / `#A2ABB9` |
  | `primary` / `ring` | `#6F5CF6` / `#8A7BFF` |
  | `border` / `input` | `#1E242E` / `#2A313D` |
  | `destructive` | `#FF5470` |
  | `chart-1` … `chart-5` | `#8A7BFF`, `#22D39A`, `#5FB0FF`, `#F7B955`, `#FF5470` |

  Also add `success` (`#22D39A`) and `warning` (`#F7B955`) tokens for badges. Derive a calm light
  theme from the same hues. Load Inter as the UI font and JetBrains Mono for numbers with
  `next/font`.
- **Which shadcn component does what** (use these; don't hand-roll equivalents):

  | Need | shadcn |
  | --- | --- |
  | App shell, collapsible navigation | **Sidebar** (start from the `sidebar-07` block), `Breadcrumb`, `Separator` |
  | Overview page | the `dashboard-01` block as a starting layout; `Card` for KPIs |
  | Charts | **Chart** (shadcn's Recharts wrapper, `ChartContainer` + `ChartTooltip`) |
  | Data tables | **Data Table** pattern (`Table` + TanStack Table) with `DropdownMenu` column toggles, `Pagination`, `Checkbox` row select |
  | ⌘K search and quick actions | **Command** (`CommandDialog`) |
  | Confirmations with a reason | **AlertDialog** for destructive actions, **Dialog** + **Form** for the rest |
  | Detail side panels | **Sheet**; **Drawer** on small screens |
  | Tabs on detail pages | **Tabs** |
  | Status and role labels | **Badge** (add `success` and `warning` variants) |
  | Toasts | **Sonner** |
  | Forms | **Form**, `Input`, `Textarea`, `Select`, `Switch`, `RadioGroup`, `Slider` |
  | Search-select (users, symbols) | **Combobox** (`Popover` + `Command`) |
  | Date and range pickers | **Calendar** + `Popover` (date-range presets: today, 7 d, 30 d, this month) |
  | Hints and previews | `Tooltip`, `HoverCard` (hover an account # to preview the user) |
  | Loading | **Skeleton** |
  | Avatars and menus | `Avatar`, `DropdownMenu` |
  | Progress (broadcasts, exports) | `Progress` |
  | Markdown editor layout | `Resizable` (editor beside preview), `ScrollArea` |

- **Clerk screens:** theme Clerk's sign-in and user menu to match, using its `appearance` prop with
  the same CSS variables.

### 3.3 Data and auth wiring

- **Providers:** `src/app/providers.tsx` (client component) wraps the app as `ClerkProvider` (from
  `@clerk/nextjs`) → `ConvexProviderWithClerk` (from `convex/react-clerk`, with `useAuth` from
  `@clerk/nextjs`) → `ThemeProvider` → `Toaster`.
- **Route protection:** `src/middleware.ts` uses `clerkMiddleware` to protect every route except
  `/sign-in`. The real permission checks stay in Convex (section 4).
- **Admin UI:** gate on `useConvexAuth()`, then on a `admin.me` query that returns the admin's role
  and permissions. Non-admins see a "No access" page with a sign-out button.
- **Live data:** all reads are reactive Convex queries, so numbers update in place without a
  refresh button. Paginated tables use `usePaginatedQuery`.

### 3.4 Deploying on Vercel

- **Two Vercel projects** from the same GitHub repo:
  - `protrade-admin-dev` points at Convex **dev** (`effervescent-roadrunner-942`) with the dev Clerk keys.
  - `protrade-admin` points at Convex **prod** (`rugged-canary-552`) with the production Clerk keys.
  Show the environment as a coloured badge in the top bar (DEV amber, PROD red) and in the browser
  tab title.
- **Monorepo settings** (both projects):
  - Root Directory `apps/admin`; framework preset Next.js.
  - "Include files outside the root directory" **on**, because the app imports
    `packages/shared` and `apps/backend/convex/_generated`.
  - Install: pnpm (detected from `pnpm-lock.yaml`). Build command: the default `next build`.
- **Environment variables:**
  - `NEXT_PUBLIC_CONVEX_URL`
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` (the **XN Markets Admin** Clerk app)
  - `NEXT_PUBLIC_APP_ENV` (`dev` or `prod`)

  Document them in `apps/admin/.env.example`; never commit real values.
- **Deploys:** pushing to `master` deploys both projects. Pull requests get preview deployments
  against **dev**.
- **Stay within the free limits:**
  - Avoid Vercel-only services (KV, Blob, Edge Config, Cron); Convex already does those jobs.
  - Use `next/image` only for local assets, or set `images.unoptimized`.
  - Keep Next.js server work to the Clerk middleware.

  That keeps usage far inside Vercel's free included limits.
- **Time:** dates display in IST (`Asia/Kolkata`) and are stored as UTC milliseconds.

---

## 4. Admin sign-in, roles and audit

**Clerk "XN Markets Admin" application:**
- Email + password sign-in, with **TOTP two-factor required**.
- Sign-ups disabled; admins join by invitation only. Session lifetime 12 h, inactivity timeout 30 min.
- Add it as a second provider in `auth.config.ts`, issuer `CLERK_ADMIN_JWT_ISSUER_DOMAIN`, with
  application ID `convex` and the Clerk Convex integration activated.

**`admins` table:** `tokenIdentifier`, `email`, `name`, `role`, `active`, `invitedBy`, `createdAt`,
`lastSeenAt`.

**`requireAdmin(ctx, permission)`** in `convex/admin/lib.ts`. It checks, in this order:
1. The identity exists.
2. `identity.issuer` equals the **admin** issuer, so a mobile user's token can never act as an admin.
3. The admin row is active.
4. The role grants the permission.

It throws `ConvexError({ code: "FORBIDDEN" })` otherwise. Every admin function calls it first.

**Bootstrapping:** an internal mutation `admin.bootstrap.createOwner({ email })` that works only
when no admin exists, run with `npx convex run`.

**Permission matrix:**

| Permission | Owner | Admin | Support | Finance | Viewer |
| --- | :-: | :-: | :-: | :-: | :-: |
| View dashboard, users, accounts, trades | ✓ | ✓ | ✓ | ✓ | ✓ |
| Reveal full phone numbers (audited) | ✓ | ✓ | ✓ | ✓ | — |
| Notes and tags on users | ✓ | ✓ | ✓ | ✓ | — |
| Block / unblock, sign a user out everywhere | ✓ | ✓ | ✓ | — | — |
| Change leverage, force-close positions, cancel orders | ✓ | ✓ | ✓ | — | — |
| Virtual balance adjust / reset (Support: up to $100,000 per action) | ✓ | ✓ | ✓ | — | — |
| Grant / extend / revoke Pro as a courtesy (Support: up to 30 days) | ✓ | ✓ | ✓ | — | — |
| View payments, revenue, reconciliation | ✓ | ✓ | read | ✓ | read |
| Refund payments | ✓ | ✓ | — | ✓ | — |
| Edit plans, prices, coupons | ✓ | ✓ | — | ✓ | — |
| Send notifications and announcements (Support: single user only) | ✓ | ✓ | ✓ | — | — |
| Support inbox | ✓ | ✓ | ✓ | — | — |
| Symbol settings, pause trading, feed tools, outage close-all | ✓ | ✓ | — | — | — |
| App settings, legal documents | ✓ | ✓ | — | — | — |
| Exports (CSV) | ✓ | ✓ | ✓ | ✓ | — |
| Manage admins and roles | ✓ | — | — | — | — |
| Audit log | ✓ | ✓ | own actions | own actions | — |

Encode the matrix once (`admin/permissions.ts`), use it on the server for enforcement and on the
client to hide what a role can't do. The client check is cosmetic; the server check is the real
one.

**Audit log.** Every admin mutation writes an `adminAudit` row **in the same transaction** as the
change. The row holds: admin id, email and role; `action` (e.g. `account.block`); target type and
id; `before` and `after` (only the changed fields); a **required reason** for anything that changes
a user's money, state or Pro; and a timestamp. Rows can never be edited or deleted. Revealing a
phone number and exporting data are audited too. Convex functions don't see client IPs; store the
Clerk session id instead (Clerk keeps IP and device per session).

---

## 5. Backend work (Convex)

All admin functions live in `apps/backend/convex/admin/*.ts`. Don't widen the existing user-facing
functions; admins get their own queries and mutations. Use `returns` validators everywhere. Every
list must use an index and `.paginate()`; no `.collect()` on growing tables.

**New tables:**

| Table | Purpose |
| --- | --- |
| `admins`, `adminAudit` | section 4 |
| `adminNotes` | accountId, adminId, body, tags[], pinned, createdAt |
| `plans` | Pro plans: code, name, durationDays, priceInr (paise), active, sortOrder, badge, featureBullets[]; replaces the hardcoded `PRO_PLANS` (seed from it) |
| `coupons` | code, percentOff or amountOff, validFrom/To, maxRedemptions, perUserLimit, planCodes[], active |
| `couponRedemptions` | couponId, accountId, paymentId |
| `refunds` | paymentId, razorpayRefundId, amount, status, reason, proAction (revoke / keep), adminId, createdAt |
| `webhookEvents` | received at, event type, Razorpay ids, signature valid?, processed result, raw payload (no card data) |
| `symbolSettings` | per-symbol overrides: tradingPaused, spreadMarkupPoints, commissionPerLot, maxLeverage, note |
| `appConfig` | single document: maintenance {on, message}, minAppVersion, demoStartingBalance, defaultLeverage, leverageOptions[], maxVirtualBalance, proEnabled, supportEmail, supportPhone, supportWhatsApp |
| `legalDocs` | type (terms, privacy, refund, simulator_notice), version, title, bodyMarkdown, publishedAt, publishedBy |
| `termsAcceptances` | accountId, docType, version, acceptedAt |
| `announcements` | title, body, ctaLabel, ctaRoute, audience (all, pro, non_pro), startsAt, endsAt, active, createdBy |
| `broadcasts` | a notification sent to a segment: title, body, segment, scheduledAt, status, targetCount, sentCount |
| `supportTickets` | accountId, category, subject, status (open, pending, resolved), assigneeId, priority, createdAt, updatedAt |
| `ticketMessages` | ticketId, from (user or admin), body, createdAt |
| `dailyStats` | one row per IST day: signups, DAU, ordersPlaced, tradesClosed, volumeLots, notionalUsd, proPurchases, revenue, refunds, proActive, marginCalls, stopOuts |

**Changes to existing tables:**
- **`accounts`:** add `lastSeenAt`, updated by `presence.heartbeat` at most every 10 minutes; plus
  `createdAt` (use `_creationTime`) and `tags[]`. Add indexes: by_status, by_proUntil, by_lastSeenAt.
- **`payments`:** add `refunded` and `partially_refunded` statuses, `couponId`, `amountRefunded`,
  `fee`, `tax`. Add indexes: by_status, by_paidAt.
- **`ledger`:** add an `ADMIN_ADJUSTMENT` type (virtual; the note carries the reason and the admin).
- **`notifications`:** add kinds `admin_message`, `announcement`, `support_reply` and `pro_granted`.

**Counters and sums.** Dashboard numbers must not scan tables. Use the
[`@convex-dev/aggregate`](https://www.convex.dev/components/aggregate) component for live totals:
users, blocked users, Pro active, paid payments and revenue. Roll everything else into `dailyStats`
with a cron at 00:05 IST, and backfill history once.

**Enforcement the admin depends on (engine and app):**
- **Blocked accounts** can't trade (already true), can't buy Pro and see a "your account is
  blocked, contact support" screen. Blocking also bans the user in Clerk (Clerk Backend API, from a
  Convex action with `CLERK_SECRET_KEY`); unblocking lifts the ban.
- **Symbol overrides.** Wrap `getSpec` in a `specFor(ctx, symbol)` that merges `symbolSettings`; the
  engine and the quote markup use it. A paused symbol rejects new orders with a new
  `TRADING_PAUSED` code. Closing existing positions stays allowed.
- **App config.** `appConfig` replaces `demoConfig()` and the hardcoded leverage options.
- **Plans.** `billing.plans` and `createOrder` read `plans` (and coupons). A price change applies to
  new orders only.
- **Refunds.** A Convex action calls Razorpay `POST /payments/{id}/refund` with an idempotency key
  and records the refund. It applies `proAction`: **revoke** subtracts that payment's days from
  `proUntil`, never going below now; **keep** leaves Pro alone. Webhooks for `refund.processed` and
  `refund.failed` update the refund.
- **Webhooks.** Every webhook (valid or not) is written to `webhookEvents` before processing.
- **"Close all at last valid price".** Used in a feed outage. It closes every open position (all
  symbols or one) at the last valid quote, cancels pending orders, notifies affected users, and is
  idempotent and audited. Before it runs, show a confirmation with the position count, total
  virtual P/L and the quote time.
- **Broadcasts.** Fan out in batches with scheduled internal mutations (e.g. 200 accounts per run)
  so no transaction hits limits. Show progress live.

---

## 6. Pages (every detail)

**Shared conventions:**
- **Tables:** every table has search, filters, sort, column visibility, density toggle, pagination,
  saved views and CSV export (permission-gated).
- **URLs:** filters live in the URL, so any view can be shared.
- **Detail pages:** every row opens a detail page.
- **IDs:** every id has a copy button.
- **External links:** every Razorpay entity links to the Razorpay dashboard, and every user links
  to the Clerk dashboard.

### 6.1 Overview (dashboard)
- **KPI cards**, each with a sparkline and a delta against the previous period (Today / 7 d / 30 d /
  custom):
  - **Users:** total users, new sign-ups, daily active users, monthly active users.
  - **Pro:** Pro subscribers active.
  - **Revenue:** today, month to date and all time, in ₹, gross / refunds / net, plus conversion to
    Pro (%) and average revenue per paying user.
  - **Trading:** orders placed, trades closed, open positions, trading volume (lots and virtual
    notional).
  - **Risk:** margin calls and stop-outs.
- **Charts:** sign-ups per day; DAU; revenue per day (stacked by plan); orders per day; most-traded
  symbols; Pro purchases by plan; payment methods (UPI / card / netbanking / wallet).
- **Live activity feed** (reactive) with masked phones, for example "+91 98•••••210 bought Pro ·
  12 months · ₹1,499 · 2 min ago". Entries cover sign-ups, purchases, refunds, blocks and support
  tickets.
- **Alerts panel**, each alert linking to the fix:
  - a payment paid at Razorpay but not activated;
  - a webhook with an invalid signature;
  - the feed down or stale while users are online;
  - AllTick REST calls above 80% of the daily limit;
  - open support tickets older than 24 h;
  - a refund that failed.
- **System strip:**
  - **Feed:** provider and plan, connected yes/no, live symbols (e.g. 3 of 5), last tick age.
  - **Usage and money mode:** AllTick calls today against the limit, and Razorpay mode (TEST / LIVE).
  - **Deployment:** Convex deployment name and app minimum version.

### 6.2 Users
- **List columns:** account #, masked phone, signed up, last active, Pro status (active until /
  expired / never), virtual balance and equity, open positions, trades, virtual P/L all time, status,
  tags.
- **Filters:** status, Pro state, sign-up range, last active (e.g. inactive > 7 d), has open
  positions, has a support ticket, tag. Search by phone, account number or Clerk id.
- **Bulk actions** (with "type CONFIRM" for more than 10 rows): add tag, send notification, export.

### 6.3 User detail
- **Header:**
  - **Identity:** account #, masked phone with **Reveal** (audited), status badge, Pro badge with
    expiry, tags.
  - **Dates:** created, last active, last sign-in (from Clerk).
  - **Live account card:** balance, equity, used and free margin, margin level, leverage, all
    updating live.
- **Tabs:**
  - **Positions:** live P/L; force-close one or all, with a reason.
  - **Pending orders:** cancel.
  - **Trade history:** filters by date and symbol; per-trade detail (open/close price, SL/TP,
    commission, reason).
  - **Ledger:** every virtual entry with the running balance.
  - **Pro & payments:** every order attempt with its status, receipts, refunds; grant / extend /
    revoke Pro with a reason.
  - **Notifications:** what the user received.
  - **Support:** the user's tickets.
  - **Activity timeline:** sign-ins, orders, payments, admin actions, merged and in time order.
  - **Notes:** pinned internal notes with author and time.
  - **Audit:** admin actions on this user.
- **Actions** (each with a dialog, a required reason and a preview of the effect):
  - **Account state:** block / unblock, sign out of all devices (Clerk), change leverage.
  - **Virtual balance:** reset; adjust, credit or debit (virtual; the amount is shown with a
    "virtual USD" label).
  - **Messaging:** send an in-app message.
  - **Personal data:** export the user's data (JSON, for a data-access request under India's DPDP
    Act); **erase** the user, which anonymises the phone, deletes the Clerk user and keeps
    financial records with the account number only. Erasing needs Owner or Admin and "type the
    account number to confirm".

### 6.4 Payments
- **List columns:** time, account #, masked phone, plan, amount ₹, coupon, method, status, Razorpay
  order and payment ids.
- **Filters and search:** status, plan, method, date, amount range, refunded yes/no; search by any
  id or phone.
- **Detail page:**
  - **Timeline:** order created, checkout result, capture, webhook(s), activation, refunds.
  - **Live Razorpay record:** fetched through an action and shown as readable fields plus raw
    JSON (card details masked by Razorpay).
  - **Effect:** how many Pro days this payment added.
- **Actions:**
  - **Refund**, full or partial, with a reason and a revoke/keep-Pro choice. Before confirming,
    show the user's resulting Pro expiry.
  - **Re-sync from Razorpay.**
  - **Mark an alert resolved.**
- **Reconciliation page:** compare Convex with Razorpay for a date range (orders, payments,
  settlements). It lists mismatches: paid but not activated, activated but not captured, amount
  differences, refunds missing on either side. Each mismatch has a fix button where one is safe.
- **Webhook log:** every event with signature valid?, processing result and payload; replay one
  event.

### 6.5 Revenue & reports
- **Totals:** daily and monthly revenue, gross / refunds / net in ₹, by plan, method and coupon;
  Razorpay fees and GST where Razorpay provides them.
- **Charts:** MRR-style trend and cohort retention of Pro buyers (renewal rate).
- **CSV exports:** users, trades, ledger, payments, refunds, revenue by day/month and the audit
  log. Large exports run as an action that writes a file to Convex storage and returns a download
  link.

### 6.6 Plans & coupons
- **Plan editor:** name, duration, price in ₹, badge (e.g. "Save 37%"), feature bullets, order,
  active. A live preview shows exactly how the plan card looks in the app.
- **Coupons:** create, deactivate, see redemptions and revenue impact.

### 6.7 Markets & risk
- **Symbols table:**
  - **Spec:** each symbol's spec from `@protrade/shared` merged with its overrides.
  - **Plan coverage:** whether AllTick covers it on the current plan.
  - **Live quote:** bid/ask, spread, feed state (live / connecting / stale / idle / closed), last
    tick age.
- **Symbol actions:** edit the markup, commission, max leverage and pause/resume trading, each with
  a reason. A banner warns that changes affect new orders immediately.
- **Exposure:** open positions grouped by symbol, with net lots long and short, virtual notional,
  and the count of users.
- **Global positions and orders:** every open position and pending order across users, filterable,
  with force-close and cancel.
- **Risk events:** margin calls and stop-outs over time, with the users involved.
- **Feed tools:**
  - **Status:** runner status, live slots used (e.g. 3 of 5), and AllTick calls today against the
    daily limit.
  - **Data:** purge cached candles for a symbol.
  - **Outage:** "close all at last valid price" (section 5).

### 6.8 Notifications & announcements
- **Compose:** title, body and optional deep link (screen in the app), with an in-app inbox
  preview.
- **Audience:** one user, a segment (all; Pro; non-Pro; inactive N days; has open positions;
  signed up in a range) or a CSV of account numbers. Send now or schedule.
- **History:** a broadcast list showing target count, sent count and progress.
- **Announcements:** a banner on the app's Home screen, with schedule, audience, CTA and live
  preview; enable/disable.

### 6.9 Support inbox
- **Tickets:** submitted from the app's new "Help & feedback" screen (section 7). Each shows status,
  priority, assignee and SLA timers.
- **Ticket thread:** messages plus a side panel with the user's account summary, recent trades,
  payments and notes.
- **Replying:** each admin reply reaches the user as an in-app notification and appears in the
  app's ticket thread. Saved replies (canned responses) are available.

### 6.10 Content & app settings
- **Legal documents:** terms, privacy policy, refund policy and the simulator notice. Each has a
  markdown editor with preview and version history; publishing creates a new version.
  - When the terms version changes, the app asks users to accept it again.
  - The acceptance report shows who accepted which version and when.
- **App config:**
  - **Maintenance mode:** on/off plus a message. The app shows a maintenance screen; admins are
    unaffected.
  - **Minimum app version:** older apps show an "Update required" screen.
  - **Demo defaults:** starting balance, default leverage, leverage options and max virtual
    balance.
  - **Pro on/off.**
  - **Support contacts:** email, phone, WhatsApp, shown in the app.
- **Integrations (read-only status):**
  - **Razorpay:** test/live mode, key id (masked), webhook URL, last webhook received.
  - **Clerk:** instance and SMS allowlist reminder.
  - **AllTick:** plan, licensed symbols, token set yes/no. Never show any secret.

### 6.11 Admins & audit
- **Admins:** invite by email (Clerk invitation) with a role; change role; deactivate; see last
  active and 2FA status. Owners can't remove the last owner.
- **Audit log:** filter by admin, action, target and date; view the before/after diff; CSV export.

### 6.12 Global UX
- **Command palette** (⌘K / Ctrl K): jump to any user (phone or account #), payment (order or
  payment id), ticket or page; run quick actions such as "block user…".
- **Keyboard shortcuts:** `g u` users, `g p` payments, `/` focus search, `?` shortcut help.
- **Notifications bell:** alerts from 6.1 and tickets assigned to me.

---

## 7. Mobile app changes the admin needs

Make these in `apps/mobile`, keeping the existing design system (`src/theme`, `src/components/ui.tsx`):

- **Blocked screen:** "Your account is blocked", with support contacts.
- **App config screens:** maintenance and "Update required" screens, driven by a public
  `config.public` query.
- **Home banner:** announcements, dismissible per announcement.
- **Inbox:** support for the new notification kinds (`admin_message`, `announcement`,
  `support_reply`, `pro_granted`), with deep links.
- **Help & feedback** (Settings): create a ticket (category, subject, message), see tickets and
  replies.
- **Terms acceptance:** on first sign-in and on new terms versions. Settings links to the current
  terms, privacy and refund policies (rendered markdown).
- **Pro screen:** plans read from the `plans` table (with coupon entry if coupons are on), instead
  of the hardcoded list.
- **Version reporting:** `presence.heartbeat` also sends the app version (for the minimum-version
  check and the dashboard).

Test every change on the USB-connected phone with `pnpm phone` (see README), not in Expo Go.

---

## 8. Design: make it impress

- **Overall feel:** a premium dark console with an optional light theme. Match the app's colours,
  fonts and logo (section 2) so the client sees one product. Everything is styled through the
  shadcn theme variables (section 3.2); no hard-coded colours in components.
- **Layout:** a collapsible left sidebar grouped into Overview, Users, Payments, Revenue, Markets,
  Messages, Support, Content and Admin. Top bar: environment badge, ⌘K search, alerts bell, admin
  menu.
- **Page structure:** every page has a title, a one-line description and primary actions on the
  right.
- **Numbers:**
  - **Tabular figures** (JetBrains Mono) in every table and KPI.
  - **Up / down colour:** profit mint, loss coral.
  - **Virtual vs real money:** virtual USD always has a small grey "virtual" tag. Real ₹ uses
    normal ink colour and is never added to a USD figure.
- **Live feel:** KPIs and tables update in place, with a subtle highlight on change. A pulsing dot
  marks live data (feed, activity).
- **States:** skeleton loaders shaped like the content, designed empty states that say what will
  appear and how, and errors that say what happened and what to do. No raw stack traces.
- **Dialogs:** every destructive or money-affecting action uses a dialog that previews the result
  (e.g. "Pro will end on 12 Nov 2026 instead of 12 Dec 2026") and requires a reason.
- **Responsive:** desktop first (1280px+), works on a tablet, readable on a phone for checking
  numbers.
- **Accessibility:** keyboard reachable, visible focus, WCAG AA contrast in both themes, and
  `prefers-reduced-motion` respected.
- **Formatting:**
  - **₹ amounts:** Indian digit grouping (₹1,49,900).
  - **Dates:** "14 Oct 2026, 17:46 IST", with relative times ("2 min ago") whose tooltips show the
    exact time.
  - **Phones:** masked as +91 98•••••210.

---

## 9. Security and privacy

- **Server-side enforcement:** every admin function enforces the role on the server (section 4).
  Tests prove that a mobile user's token and every insufficient role are rejected.
- **No shortcuts:** no admin-only data reaches the mobile app's public functions. Don't relax
  `ownedAccount` or any existing check.
- **Secrets:** no secret ever reaches the browser. The Next.js server on Vercel holds only the
  XN Markets Admin `CLERK_SECRET_KEY`, which `clerkMiddleware` needs. Every other secret lives in
  Convex env only: the mobile Clerk app's `CLERK_SECRET_KEY` (stored in Convex as
  `CLERK_APP_SECRET_KEY` to avoid confusion), `CLERK_ADMIN_SECRET_KEY`, `RAZORPAY_KEY_SECRET`,
  `RAZORPAY_WEBHOOK_SECRET` and `ALLTICK_TOKEN`.
- **Personal data:** phone numbers are personal data under the DPDP Act 2023. Mask them by
  default, audit every reveal, provide data export and erasure (6.3), and never write full numbers
  to logs.
- **Rate limits:** use the [`@convex-dev/rate-limiter`](https://www.convex.dev/components/rate-limiter)
  component on sensitive admin actions (refunds, broadcasts, balance adjustments, exports) and on
  the app's ticket creation.
- **Refund safety:** refunds and other money-changing actions are idempotent, and double clicks
  can't double-refund.

---

## 10. Testing

- **Backend** (convex-test, alongside the existing suites):
  - **Permissions:** for every admin function, the role matrix with allowed and denied cases,
    including a mobile-user identity.
  - **Audit rows:** written with before/after and the reason.
  - **Limits:** validation and caps (Support limits, max virtual balance).
  - **Refunds:** against a mocked Razorpay; full, partial, revoke and keep Pro.
  - **Webhooks:** logging and replay.
  - **Engine:** symbol pause and overrides.
  - **Outage:** "close all at last valid price" (right price per side, idempotent, ledger correct).
  - **Broadcasts:** batching.
  - **Stats:** the `dailyStats` roll-up.
- **Admin site:** Playwright end-to-end tests against the dev deployment, using a seeded admin (use
  Clerk test-mode emails `…+clerk_test@…` with code 424242). Cover: sign in → find a user with ⌘K →
  block and unblock; adjust a virtual balance; refund a test payment; publish a legal document;
  send a broadcast.
- **Mobile:** manual checklist on the phone for every item in section 7.
- **Always green:** `pnpm test`, `pnpm typecheck` and lint before every commit.

---

## 11. Seed data (dev only)

An internal action `admin.seed.demo` that refuses to run on prod creates:
- 200 users with realistic Indian phone numbers in the Clerk test range or marked fake;
- 60 days of trades, ledger and presence;
- 40 Pro payments across both plans and methods, 3 refunds, 5 support tickets, 2 announcements and
  a full audit history.

It also backfills `dailyStats`, so every chart has data on first open.

---

## 12. Milestones

Each milestone ends with its acceptance criteria met, tests green and a commit.

1. **Foundations.**
   - **App:** `apps/admin` Next.js scaffold, shadcn init with the XN Markets theme, providers,
     Clerk middleware.
   - **Auth and audit:** XN Markets Admin Clerk app, second auth provider, `admins` +
     `requireAdmin` + `adminAudit`, owner bootstrap.
   - **Shell:** layout with the shadcn Sidebar, environment badge and ⌘K skeleton.
   - **Deploy:** the `protrade-admin-dev` Vercel project, deploying from GitHub.
   *Accept:* a mobile user's token is rejected; an invited Support admin can sign in with 2FA and
   sees only allowed navigation.
2. **Users & accounts.** Sections 6.2–6.3 with every action, `lastSeenAt`, notes and tags, and
   Clerk ban / sign-out.
   *Accept:* a block from the admin stops trading on the phone within seconds; every action leaves
   an audit row.
3. **Payments, refunds & plans.** Sections 6.4–6.6, `plans` table (the app reads it), coupons,
   refunds, reconciliation, webhook log.
   *Accept:* a test-mode payment made on the phone appears live; a refund updates Razorpay, the
   payment, Pro expiry and the audit log.
4. **Dashboard & stats.** Section 6.1, aggregates, `dailyStats` cron and backfill, activity feed,
   alerts.
   *Accept:* no dashboard query scans a table; the numbers match a manual count on seed data.
5. **Markets & risk.** Section 6.7, `symbolSettings` in the engine, pause, exposure, global
   positions, outage close-all.
   *Accept:* pausing XAUUSD blocks new gold orders in the app with a clear message; closing still
   works.
6. **Messages, support & content.** Sections 6.8–6.10 and every mobile change in section 7.
   *Accept:* a broadcast reaches the phone's inbox; a ticket round-trips; maintenance mode and the
   minimum version gate the app; new terms prompt acceptance.
7. **Admins, exports & polish.** Section 6.11, all CSV exports, keyboard shortcuts, empty states,
   both themes, accessibility pass, README section "Admin", and the production Vercel project
   (`protrade-admin`) on prod Convex.
   *Accept:* the client can run a full day of operations without developer help.

---

## 13. Definition of done

- **Coverage:** every page and action in section 6 works against the dev deployment, with seeded
  data that looks real.
- **Phone check:** every mobile change in section 7 has been checked on the USB-connected phone.
- **Rules:** none of the product rules in section 1 is broken. There is no withdrawal, deposit or
  cash-out feature anywhere.
- **Quality bar:** all tests, typecheck and lint pass. Every admin mutation is permission-checked
  and audited.
- **Deployed:** both Vercel projects are live. `next build` passes with no type or lint errors.
  The only UI library is shadcn/ui.
- **Docs:** the README explains setup, running the site (`pnpm admin`), inviting the first admin,
  environment variables, the Vercel setup, and the role matrix.

## 14. Out of scope

- **Excluded by design:** real-money deposits or withdrawals, payouts, KYC (not needed because no
  real money is held), copy trading, investment advice, and a native admin app.
- **Push notifications** (FCM / expo-notifications): design the notification model so push can be
  added later.

---

## 15. Progress so far (handoff for the next session)

Everything is on **`master`** (the `admin-site` branch was merged and deleted). Read this section first, then
continue from "What's left". Don't redo finished work.

### Done

**Backend (commit `20934d9`) — all of section 4, 5 and 9 is implemented and tested.**
- `apps/backend/convex/admin/*.ts`: `permissions` (role matrix, shared with the site), `lib`
  (`requireAdmin`, `requireAdminAction`, `audit`, `diff`, reason/limit checks), `me` (`me`, `touch`
  links invites by verified email), `bootstrap.createOwner`, `users`, `clerk` (ban, revoke
  sessions, delete, user info, 2FA), `payments` (list/get, idempotent `refund`, `resync`,
  `razorpayRecord`, alerts, webhook log + `replayWebhook`, `reconcile` + `reconcileFix`, refunds
  list), `plans` (plans + coupons), `markets` (symbols, `updateSymbol`, exposure, global
  positions/orders, risk events, feed status, purge candles, `outagePreview`,
  `closeAllAtLastPrice`), `messages` (batched broadcasts, announcements), `support`, `content`
  (legal versioning, acceptance report, app config, integrations), `admins`, `audit`,
  `dashboard` (kpis/series/activity/alerts/system), `stats` (dailyStats roll-up + backfill),
  `exports` (CSV to storage + `logClientExport`), `search` (⌘K), `migrations.run`, `seed.demo`.
- App-facing: `config.public`, `config.announcements`, `legal.doc/pending/accept`,
  `support.create/mine/thread/reply`, `billing.plans/previewCoupon` (plans table + coupons),
  `presence.heartbeat` takes `appVersion` and writes `lastSeenAt` + `activeDays`.
- Engine: `market.spec()` merges `symbolSettings`; `TRADING_PAUSED`; appConfig replaces
  `demoConfig`; trade counters; `riskEvents`; close reasons `admin` / `outage`.
- Explicit time fields so seeded history charts correctly: `accounts.createdAt` (index
  `by_createdAt`), `payments.createdAt`, `ledger.at`, `activity.at`.
- Components: 6 `@convex-dev/aggregate` instances + `@convex-dev/rate-limiter` (convex.config.ts).
- Tests: **76 backend tests pass** (`pnpm --filter @protrade/backend test`): role matrix incl.
  mobile token, audit, limits, refunds (mock Razorpay), webhooks + replay, pause/overrides,
  outage, broadcasts, stats, coupons, ticket round trip, legal, config, exports, seed.
  Helpers: `apps/backend/test/setup.ts` (`setupTest` registers components), `test/admin.ts`.

**Admin site (commit `9be9bd2`) — `apps/admin`, Next.js 16.4 + shadcn (new-york), builds.**
- Next 16 uses `src/proxy.ts` (not middleware.ts). `cacheComponents` is off (all client data).
  React pinned to 19.2.3 to match the mobile app (hoisted node_modules).
- Foundations: `app/providers.tsx`, `app/layout.tsx`, theme in `globals.css` (brand tokens,
  success/warning/profit/loss, light chart-2/4 darkened to pass the dataviz validator), sign-in /
  sign-up (invitations) pages, `components/shell/*` (admin gate + `useMe().can()`, sidebar, top
  bar with env badge, ⌘K palette with quick actions → `/users/[id]?action=block`, shortcuts
  `g u / g p / g s / g m / / / ?`, alerts bell, user menu).
- Shared: `components/data-table/*` (DataTable over `usePaginatedQuery` with search, filters,
  sort, column visibility, density, pagination, saved views, bulk select, `onRowClick`, audited
  CSV via `hooks/use-export.ts`), `components/common/*` (PageHeader, Inr / VirtualUsd + "virtual"
  tag, CopyId, RelativeTime, MaskedPhone with audited reveal, badges, Empty/Error states, LiveDot,
  ActionDialog with preview + required reason + type-to-confirm), `components/charts/*`
  (DayBars, DayArea, RankBars, Donut, Sparkline, KpiCard), `hooks/use-board.ts` (live P/L and
  equity computed in the browser from `api.market.board`), `lib/format.ts` (₹ Indian grouping,
  IST dates), `lib/ranges.ts`.
- Pages done: `/` overview (6.1), `/users` + `/users/[id]` (6.2–6.3, all actions and tabs),
  `/payments`, `/payments/[id]` (refund dialog with Pro-expiry preview, re-sync, live Razorpay
  record, resolve alert), `/payments/reconciliation`, `/payments/webhooks`.

**Admin site, remaining pages (session 2) — every page in section 6 now exists; `next build`,
`tsc` and lint (0 errors) pass.**
- `/plans` (`components/plans/*`: plan editor with the app's plan card rendered live, coupon
  dialog, redemptions sheet), `/revenue` (period totals, monthly net stacked by plan, renewal
  rate, plan/method/coupon breakdowns, daily/monthly table, `components/revenue/export-jobs.tsx`
  for server CSV exports), `/markets` tabs (`components/markets/*`: symbols with live quote/feed
  state + edit dialog, exposure, risk events, feed tools with purge and outage close-all preview),
  `/markets/positions` (global positions/orders, force-close/cancel), `/messages`
  (`components/messages/*`: compose with inbox preview, one user / segment / CSV, schedule;
  history with live progress; announcements with Home-banner preview), `/support` +
  `/support/[id]` (`components/support/*`: SLA timers 4 h / 24 h, thread, saved replies,
  status/priority/assignee, account side panel), `/content/legal` (resizable markdown editor +
  preview, versions sheet, acceptance report), `/content/settings` (react-hook-form + zod, change
  preview before save), `/content/integrations`, `/admins` (invite, role change with gained/lost
  permissions, deactivate, 2FA refresh, role matrix), `/audit` (filters, diff sheet).
- Shared additions: `components/charts/chart-card.tsx`, `components/common/markdown.tsx`,
  `hooks/use-local-storage.ts` (useSyncExternalStore; replaces effect-based storage reads),
  `DayBars` takes `xFormat`. React Compiler lint rules fixed across the earlier pages
  (`useNow` instead of render-time `Date.now()`, no setState in effects).
- The mobile previews (plan card, inbox row, Home banner) define what section 7 should build:
  keep `apps/mobile` in sync with `components/plans/plan-preview.tsx` and
  `components/messages/previews.tsx`.

### What's left (in order)

1. ~~**Admin pages**~~ — done (see above). Original notes kept for reference:
   `/plans` (plan editor with live app-card preview, coupons + redemptions), `/revenue` (totals by
   plan/method/coupon, fees/GST, MRR trend, Pro renewal cohort from `dailyStats.renewals`, export
   jobs via `api.admin.exports.start/mine` with Progress), `/markets` (tabs: symbols with live
   quote/feed state + edit dialog + "affects new orders immediately" banner, exposure, risk events,
   feed tools incl. purge and outage close-all with preview), `/markets/positions` (global
   positions/orders with force-close/cancel), `/messages` (compose with inbox preview, audience:
   one user via `users.sendMessage` / segment via `segmentSize` + `createBroadcast` / CSV of
   account numbers, schedule; history with live progress; announcements with preview),
   `/support` + `/support/[id]` (inbox with SLA timers, thread + side panel, saved replies,
   assign/priority/status), `/content/legal` (Resizable markdown editor + preview with
   `react-markdown`, versions, acceptance report), `/content/settings` (react-hook-form + zod),
   `/content/integrations`, `/admins` (invite action, role change, deactivate, 2FA), `/audit`
   (filters + diff view; `DiffView` is exported from `components/users/user-tabs.tsx`).
2. **Mobile (section 7)** — code done and typechecked (`components/AppGate.tsx`,
   `AnnouncementBanner.tsx`, `Markdown.tsx`, `app/support/*`, `app/legal/[type].tsx`, Pro, Settings,
   inbox deep links, heartbeat version). **Not yet checked on the phone.** Original notes: blocked screen (`accounts.get` now returns `status`),
   maintenance + "Update required" from `config.public`, Home announcements banner
   (`config.announcements`, dismiss per id), new notification kinds + `route` deep links (types
   already added), Help & feedback screens (`support.*`, route `/support` and `/support/[id]`),
   terms acceptance (`legal.pending/accept`) + legal docs in Settings, Pro screen from
   `billing.plans` with coupon entry (`previewCoupon`, `createOrder({couponCode})`), send
   `appVersion` in the heartbeat (`lib/live.tsx`). Test on the USB phone with `pnpm phone`.
3. **Ops / docs**: `admin` script, `apps/admin/.env.example` and the README "Admin" section are
   done. Left: `apps/admin/.env.example`;
   Playwright e2e (`apps/admin/e2e`, Clerk test emails `+clerk_test`, code 424242); README "Admin"
   section (setup, `pnpm admin`, first admin, env vars, Vercel, role matrix); lint pass
   (`pnpm --filter @protrade/admin lint`).

### Things to know

- **The main Convex project is `xn-market` (team `wealth-academy`)**: dev
  `effervescent-roadrunner-942`, prod `rugged-canary-552`. The old `peaceful-emu-963` /
  `watchful-ibis-329` deployments are retired. The new dev deployment started empty: the first
  `npx convex dev --once` stops until `CLERK_JWT_ISSUER_DOMAIN` (and the other env vars) are set.
- Until real codegen runs, `_generated/api.d.ts` and `server.d.ts` (Env) were written by an
  offline script that lists every module + components; regenerate the same way after adding
  modules, or run `npx convex dev --once` once logged in to the right team.
- After the first push to dev: `npx convex run admin/migrations:run`, then
  `npx convex run admin/bootstrap:createOwner '{"email":"…"}'`, then
  `npx convex run admin/seed:demo` (refuses on prod), env vars per section 3.4 / 9
  (`CLERK_ADMIN_JWT_ISSUER_DOMAIN`, `CLERK_ADMIN_SECRET_KEY`, `CLERK_APP_SECRET_KEY`,
  `CLERK_APP_DASHBOARD_URL`, `ADMIN_SITE_URL`, `APP_ENV=prod` on prod).
- Needs the user: the XN Markets Admin Clerk app (email+password, TOTP required, invitations only,
  Convex integration), the two Vercel projects, and phone testing.
- Lint hook in this repo rejects `.filter()` on DB queries and unbounded `.collect()`; use indexes.
