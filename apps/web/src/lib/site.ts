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
  tagline: "Practice trading on real market prices",
  description:
    "XN Markets is a trading simulator for Android. Practise forex, gold, oil and crypto on live market prices with a virtual $10,000 — real charts, real order types, and Live and Demo accounts you can switch between.",
  url: "https://xnmarkets.app",
  email: "support@xnmarkets.app",
  startingBalance: "$10,000",
  /** Set NEXT_PUBLIC_APK_URL on Vercel to point at the hosted build from `pnpm get-apk`. */
  apkUrl: process.env.NEXT_PUBLIC_APK_URL ?? "/downloads/xn-markets.apk",
  apkVersion: process.env.NEXT_PUBLIC_APK_VERSION ?? "1.0.0",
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
  "XN Markets is a trading simulator for learning. All balances are virtual and have no monetary value. They cannot be withdrawn, transferred, or exchanged for money, prizes or anything else of value. Prices and charts come from a third-party data provider and may be delayed or inaccurate. Nothing in the app or on this site is investment advice or an offer to trade real financial instruments.";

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
  { symbol: "XAUUSD", name: "Gold vs US Dollar", category: "Metals", leverage: "1:200" },
  { symbol: "XAGUSD", name: "Silver vs US Dollar", category: "Metals", leverage: "1:100" },
  { symbol: "USOIL", name: "US Crude Oil (WTI)", category: "Energies", leverage: "1:100" },
  { symbol: "BTCUSD", name: "Bitcoin vs US Dollar", category: "Crypto", leverage: "1:20" },
  { symbol: "ETHUSD", name: "Ethereum vs US Dollar", category: "Crypto", leverage: "1:20" },
];

export const categories: { name: Category; blurb: string; detail: string }[] = [
  { name: "Forex", detail: "9 pairs · up to 1:2000", blurb: "Majors and yen crosses, from EURUSD to GBPJPY." },
  { name: "Metals", detail: "Gold & silver · up to 1:200", blurb: "XAUUSD and XAGUSD, the two most-watched metals." },
  { name: "Energies", detail: "WTI crude · up to 1:100", blurb: "US crude oil, with the same tools as every other market." },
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
  { name: "Zero Spread", spread: "0.0 pips", commission: "$3.50 / lot per side", forWho: "Scalping / low cost", note: "Virtual $1,000 minimum per top-up" },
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
  { value: "$10,000", label: "Virtual starting balance" },
  { value: "14", label: "Markets to practise on" },
  { value: "1:2000", label: "Maximum leverage" },
  { value: "Tight", label: "Spreads on every market" },
];

export const steps = [
  { title: "Install the app", body: "Download the Android APK from this site and open it." },
  { title: "Sign in with your phone", body: "Enter your number and the one-time code. No password to remember." },
  { title: "Get $10,000 virtual", body: "Your account is funded the moment you sign in. Switch to a free Demo account any time in Settings." },
  { title: "Place your first trade", body: "Pick a market, set your stops, and learn from every result." },
];

export const faqs = [
  {
    q: "Is this real money?",
    a: `No. XN Markets is a trading simulator. You start with ${site.startingBalance} of virtual funds that have no monetary value and can't be withdrawn or exchanged for anything. It's for learning how trading works without risking your own money.`,
  },
  {
    q: "What's the difference between Live and Demo?",
    a: "Every user has two accounts and can switch between them in Settings. Your Live account is your main account: you can add funds by deposit, move money between wallets, verify your identity and buy Pro. Your Demo account is a separate free sandbox with its own virtual balance for trying ideas, kept apart from Live. Deposits, withdrawals and transfers are turned off in Demo. Both accounts are part of the simulator: balances are virtual on both and can't be cashed out.",
  },
  {
    q: "Are the prices real?",
    a: "Prices and charts come from a third-party market data provider, so they follow the real market. They can occasionally be delayed or inaccurate, and the app tells you when quotes are delayed.",
  },
  {
    q: "What does it cost?",
    a: "Downloading the app and trading with your virtual balance is free. XN Markets Pro is an optional pass (₹199 for a month or ₹1,499 for a year) that unlocks performance analytics. Pro never adds virtual funds.",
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
    a: "If something went wrong with a purchase, contact us within 7 days and we'll review it. Approved refunds go back to the original payment method through Razorpay, usually within 5–7 working days.",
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
  { slug: "practice-trading", title: "Practice trading only" },
] as const;
