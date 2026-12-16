# @protrade/web — XN Markets marketing site

The public, informational website for the XN Markets app. **No auth, no Convex, no live prices,
no trading.** Every page is statically prerendered at build time.

## Pages

| Route | What it is |
| --- | --- |
| `/` | Landing page: hero, asset classes, stats, features, how it works |
| `/markets` | The 14 instruments, with asset class, max leverage and min lot |
| `/platform` | What the app does, screen by screen |
| `/accounts` | Standard, Zero Spread and Raw Spread |
| `/pro` | XN Markets Pro and its pricing |
| `/download` | APK download plus install instructions |
| `/about` | Company and values |
| `/help` | FAQ and contact |
| `/legal/[slug]` | `terms`, `privacy`, `refund`, `practice-trading` |

## Content

All copy and data live in [`src/lib/site.ts`](src/lib/site.ts) and
[`src/lib/legal.ts`](src/lib/legal.ts) — edit those, not the page components. The instrument
table mirrors `packages/shared/src/symbols.ts`; update it when symbols change there.

**XN Markets is a trading simulator.** Balances are virtual (Schedule C of the development
agreement). Never add copy implying real-money trading, withdrawals, client funds or regulation.

The legal pages copy the app's version-0 defaults from `apps/backend/convex/lib/legal.ts`. If an
admin publishes newer versions, update `src/lib/legal.ts` to match.

## Screenshots

`public/screens/*.webp` are real captures of the release build on the `Pixel_9_Pro` emulator
(Android demo mode for a clean status bar), resized to 640px wide. `chart.webp` and `pro.webp` are
crops. Retake them whenever the UI changes, ideally while the price feed is live so the home and
markets screens show streaming prices instead of "Prices delayed".

## The APK

`site.apkUrl` and `site.apkVersion` point at the latest APK on the public GitHub release
(github.com/xnmarkets/xn-markets-releases). After a new release (`pnpm release` in `apps/mobile`,
then upload the APK there), update both in `src/lib/site.ts`. `NEXT_PUBLIC_APK_URL` and
`NEXT_PUBLIC_APK_VERSION` on Vercel override them. Build artifacts are not committed.

## Local

```bash
pnpm --filter @protrade/web dev     # http://localhost:3200
pnpm --filter @protrade/web build
```

## Deploying to Vercel

1. Import the repo; set **Root Directory** to `apps/web`.
2. Framework preset: Next.js. Install command `pnpm install`, build `pnpm build` (the defaults work).
3. Environment variables (all optional):

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APK_URL` | Where the Download button points |
| `NEXT_PUBLIC_APK_VERSION` | Version shown on the download button |
| `NEXT_PUBLIC_PLAY_STORE_URL` | Shows a Google Play button when set |

Also update `site.url` and `site.email` in `src/lib/site.ts` to the real domain and inbox.
