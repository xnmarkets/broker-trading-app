/**
 * All copy and data the marketing site renders. Informational only: no auth, no Convex, no live
 * prices. Facts here mirror the app — keep them in sync with:
 *   - instruments / leverage / account types → packages/shared/src/symbols.ts
 *   - Pro pricing                             → apps/backend/convex/lib/billing.ts
 *   - starting balance                        → DEMO_STARTING_BALANCE (default 10000)
 *
 * XN Markets is a trading SIMULATOR (Schedule C of the development agreement): balances are
 * virtual and have no monetary value. Never write copy that implies real-money trading,
 * withdrawals, client funds or regulation.
 */

export const site = {
  name: "XN Markets",
  tagline: "Trade forex, gold, oil and crypto from your phone",
  description:
    "XN Markets is a forex trading app for Android. Trade forex, gold, oil and crypto on live market prices with real charts and order types, or practise first on a free Demo account.",
  url: "https://xnmarkets.app",
  email: "support@xnmarkets.app",
  startingBalance: "$10,000",
  /** The latest APK on the public GitHub release. NEXT_PUBLIC_APK_URL on Vercel overrides it. */
  apkUrl: process.env.NEXT_PUBLIC_APK_URL ?? "https://github.com/xnmarkets/xn-markets-releases/releases/download/v1.0.4/xn-markets-1.0.4-20261222-0917.apk",
  apkVersion: process.env.NEXT_PUBLIC_APK_VERSION ?? "1.0.4",
  playStoreUrl: process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? "",
} as const;

export const nav = [
  { href: "/markets", label: "Markets" },
  { href: "/platform", label: "Platform" },
  { href: "/accounts", label: "Accounts" },
  { href: "/pro", label: "Pro" },
  { href: "/help", label: "Help" },
] as const;

/** Real screenshots from the app, captured on a Pixel 9 Pro emulator. */
export const screens = {
  home: { src: "/screens/home.webp", alt: "XN Markets home screen with equity, quick actions and watchlist" },
  markets: { src: "/screens/markets.webp", alt: "Markets list with bid, ask and daily change for every instrument" },
  wallet: { src: "/screens/wallet.webp", alt: "Wallet screen showing the account balance and actions" },
  accounts: { src: "/screens/accounts.webp", alt: "Choosing between Standard, Zero Spread and Raw Spread accounts" },
  chart: { src: "/screens/chart.webp", alt: "BTCUSD one-hour candlestick chart in the app" },
  pro: { src: "/screens/pro.webp", alt: "XN Markets Pro: performance analytics, equity curve and results by market" },
} as const;

export const SIMULATOR_NOTICE =
  "Risk warning: trading forex, commodities and crypto on margin carries a high level of risk and may not be suitable for everyone. Leverage can work against you as well as for you, and you can lose more than you expect. Practise on the Demo account before trading Live. Prices and charts come from a third-party data provider and may be delayed or inaccurate. Nothing in the app or on this site is investment advice.";

export type Category = "Forex" | "Metals" | "Energies" | "Crypto";

export type Instrument = { symbol: string; name: string; category: Category; leverage: string };

export const instruments: Instrument[] = [
  { symbol: "EURUSD", name: "Euro vs US Dollar", category: "Forex", leverage: "1:2000" },
  { symbol: "GBPUSD", name: "British Pound vs US Dollar", category: "Forex", leverage: "1:2000" },
  { symbol: "USDJPY", name: "US Dollar vs Japanese Yen", category: "Forex", leverage: "1:2000" },
  { symbol: "AUDUSD", name: "Australian Dollar vs US Dollar", category: "Forex", leverage: "1:2000" },
  { symbol: "USDCAD", name: "US Dollar vs Canadian Dollar", category: "Forex", leverage: "1:2000" },
  { symbol: "USDCHF", name: "US Dollar vs Swiss Franc", category: "Forex", leverage: "1:2000" },
  { symbol: "NZDUSD", name: "New Zealand Dollar vs US Dollar", category: "Forex", leverage: "1:2000" },
  { symbol: "EURJPY", name: "Euro vs Japanese Yen", category: "Forex", leverage: "1:2000" },
  { symbol: "GBPJPY", name: "British Pound vs Japanese Yen", category: "Forex", leverage: "1:2000" },
  { symbol: "XAUUSD", name: "Gold vs US Dollar", category: "Metals", leverage: "1:2000" },
  { symbol: "XAGUSD", name: "Silver vs US Dollar", category: "Metals", leverage: "1:2000" },
  { symbol: "USOIL", name: "US Crude Oil (WTI)", category: "Energies", leverage: "1:2000" },
  { symbol: "BTCUSD", name: "Bitcoin vs US Dollar", category: "Crypto", leverage: "1:20" },
  { symbol: "ETHUSD", name: "Ethereum vs US Dollar", category: "Crypto", leverage: "1:20" },
];

export const categories: { name: Category; blurb: string; detail: string }[] = [
  { name: "Forex", detail: "9 pairs · up to 1:2000", blurb: "Majors and yen crosses, from EURUSD to GBPJPY." },
  { name: "Metals", detail: "Gold & silver · up to 1:2000", blurb: "XAUUSD and XAGUSD, the two most-watched metals." },
  { name: "Energies", detail: "WTI crude · up to 1:2000", blurb: "US crude oil, with the same tools as every other market." },
  { name: "Crypto", detail: "BTC & ETH · up to 1:20", blurb: "Bitcoin and Ethereum, long or short, around the clock." },
];

export const features = [
  { icon: "pulse" as const, title: "Live market prices", body: "Streaming bid and ask from a market data provider, with floating spreads that move like a broker's." },
  { icon: "candles" as const, title: "Real candlestick charts", body: "Seven timeframes from 1 minute to 1 day, built for a phone and readable at a glance." },
  { icon: "orders" as const, title: "Every order type", body: "Market and pending orders with stop loss, take profit and partial closes." },
  { icon: "gauge" as const, title: "Margin & leverage", body: "Pick your leverage and watch equity, free margin and margin level update with every tick." },
  { icon: "layers" as const, title: "Positions & history", body: "Live floating P/L on open trades, and a full closed-trade log with swap and commission." },
  { icon: "chat" as const, title: "Help in the app", body: "Open a support ticket, attach a screenshot and keep the thread in one place." },
];

export const accountTypes = [
  { name: "Standard", spread: "1.0 pips", commission: "No commission", forWho: "Beginners", note: "" },
  { name: "Zero Spread", spread: "0.0 pips", commission: "$3.50 / lot per side", forWho: "Scalping / low cost", note: "$1,000 minimum per top-up" },
  { name: "Raw Spread", spread: "0.0 pips", commission: "$2.50 / lot per side", forWho: "Advanced traders", note: "" },
];

export const pro = {
  plans: [
    { name: "1 month", price: "₹199", note: "Billed once, no auto-renewal" },
    { name: "12 months", price: "₹1,499", note: "≈ ₹125 a month · save 37%", best: true },
  ],
  features: [
    { title: "Performance analytics", body: "Win rate, profit factor, average win and loss, best and worst trades." },
    { title: "Equity curve", body: "Your closed-trade results over time, for any period you choose." },
    { title: "Results by market", body: "Net P/L and win rate per symbol and per direction, so you see where your edge is." },
  ],
};

export const stats = [
  { value: "Live + Demo", label: "Switch accounts any time" },
  { value: "14", label: "Markets to trade" },
  { value: "1:2000", label: "Maximum leverage" },
  { value: "Tight", label: "Spreads on every market" },
];

export const steps = [
  { title: "Install the app", body: "Download the Android APK from this site and open it." },
  { title: "Sign in with your phone", body: "Enter your number and the one-time code. No password to remember." },
  { title: "Fund or practise", body: "Deposit into your Live account, or switch to a free Demo account in Settings to practise first." },
  { title: "Place your first trade", body: "Pick a market, set your stops, and learn from every result." },
];

export const faqs = [
  {
    q: "Can I practise before trading live?",
    a: `Yes. Switch to the Demo account in Settings and you get ${site.startingBalance} of practice funds to try strategies without touching your Live balance. Switch back to Live whenever you're ready.`,
  },
  {
    q: "What's the difference between Live and Demo?",
    a: "Every user has two accounts and can switch between them in Settings. Your Live account is your main account: you can add funds by deposit, move money between wallets, verify your identity and buy Pro. Your Demo account is a separate free sandbox with its own virtual balance for trying ideas, kept apart from Live. Deposits, withdrawals and transfers are turned off in Demo. Switch back to Live when you want to fund or move money.",
  },
  {
    q: "Are the prices real?",
    a: "Prices and charts come from a third-party market data provider, so they follow the real market. They can occasionally be delayed or inaccurate, and the app tells you when quotes are delayed.",
  },
  {
    q: "What does it cost?",
    a: "Downloading the app and the Demo account are free. XN Markets Pro is an optional pass (₹199 for a month or ₹1,499 for a year) that unlocks performance analytics.",
  },
  {
    q: "How do I install the APK?",
    a: "Download the file on your Android phone, open it, and allow installs from your browser if Android asks. A newer build installs over the old one and keeps you signed in.",
  },
  {
    q: "Which account type should I pick?",
    a: "Standard has no commission and a wider spread, which is simplest when you're starting out. Zero Spread and Raw Spread trade from 0.0 pips and charge commission per lot instead, the way many professional accounts work. You can switch in the app.",
  },
  {
    q: "Can I get a refund on Pro?",
    a: "If something went wrong with a purchase, contact us within 7 days and we'll review it. Approved refunds are sent back over UPI to the account you paid from, usually within 5–7 working days.",
  },
  {
    q: "How do I get help?",
    a: `Open a ticket from Help & feedback inside the app, or email ${site.email}.`,
  },
];

export const legalPages = [
  { slug: "terms", title: "Terms of use" },
  { slug: "privacy", title: "Privacy policy" },
  { slug: "refund", title: "Refund policy" },
  { slug: "practice-trading", title: "Risk warning" },
] as const;
