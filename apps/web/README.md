# @protrade/web — XN Markets marketing site

The public, informational website for the XN Markets app. **No auth, no Convex, no live prices,
no trading.** Every page is statically prerendered at build time.

## Pages

| Route | What it is |
| --- | --- |
| `/` | Landing page: hero, asset classes, stats, features, how it works |
| `/markets` | The 14 instruments, with asset class, max leverage and min lot |
| `/platform` | What the app does, screen by screen |
| `/accounts` | Standard vs Raw pricing |
| `/download` | APK download plus install instructions |
| `/about` | Company and values |
| `/help` | FAQ and contact |
| `/legal/[slug]` | `terms`, `privacy`, `risk` |

## Content

All copy and data live in [`src/lib/site.ts`](src/lib/site.ts) and
[`src/lib/legal.ts`](src/lib/legal.ts) — edit those, not the page components. The instrument
table mirrors `packages/shared/src/symbols.ts`; update it when symbols change there.

The legal pages are **placeholder drafts**. Have them reviewed and replaced by counsel, and fill
in your entity details, before launch.

## The APK

`site.apkUrl` defaults to `/downloads/xn-markets.apk`. Either drop a build produced by
`pnpm get-apk` (from the repo root) into `public/downloads/`, or host it elsewhere and set
`NEXT_PUBLIC_APK_URL`. Build artifacts are not committed.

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
| `NEXT_PUBLIC_APP_STORE_URL` | Shows an App Store button when set |

Also update `site.url` and `site.email` in `src/lib/site.ts` to the real domain and inbox.
