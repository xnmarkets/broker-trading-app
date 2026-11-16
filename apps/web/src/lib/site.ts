/**
 * All copy and data the marketing site renders. This site is informational only: no auth,
 * no Convex, no live prices. Numbers here mirror the specs in `@protrade/shared/symbols`.
 */

export const site = {
  name: "XN Markets",
  tagline: "Trade Global Markets, Anytime, Anywhere",
  description:
    "XN Markets is an all-in-one mobile trading app for forex, metals, energies and crypto — live market prices, tight spreads and fast execution on your phone.",
  url: "https://xnmarkets.app",
  email: "support@xnmarkets.app",
  /** Set NEXT_PUBLIC_APK_URL on Vercel to point at the hosted build from `pnpm get-apk`. */
  apkUrl: process.env.NEXT_PUBLIC_APK_URL ?? "/downloads/xn-markets.apk",
  apkVersion: process.env.NEXT_PUBLIC_APK_VERSION ?? "1.0.0",
  playStoreUrl: process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? "",
  appStoreUrl: process.env.NEXT_PUBLIC_APP_STORE_URL ?? "",
} as const;

export const nav = [
  { href: "/", label: "Home" },
  { href: "/markets", label: "Markets" },
  { href: "/platform", label: "Platform" },
  { href: "/accounts", label: "Accounts" },
  { href: "/about", label: "About Us" },
  { href: "/help", label: "Help" },
] as const;

export type Instrument = {
  symbol: string;
  name: string;
  category: "Forex" | "Metals" | "Energies" | "Crypto";
  leverage: string;
  minLot: string;
};

export const instruments: Instrument[] = [
  { symbol: "EURUSD", name: "Euro vs US Dollar", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "GBPUSD", name: "British Pound vs US Dollar", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "USDJPY", name: "US Dollar vs Japanese Yen", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "AUDUSD", name: "Australian Dollar vs US Dollar", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "USDCAD", name: "US Dollar vs Canadian Dollar", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "USDCHF", name: "US Dollar vs Swiss Franc", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "NZDUSD", name: "New Zealand Dollar vs US Dollar", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "EURJPY", name: "Euro vs Japanese Yen", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "GBPJPY", name: "British Pound vs Japanese Yen", category: "Forex", leverage: "1:500", minLot: "0.01" },
  { symbol: "XAUUSD", name: "Gold vs US Dollar", category: "Metals", leverage: "1:500", minLot: "0.01" },
  { symbol: "XAGUSD", name: "Silver vs US Dollar", category: "Metals", leverage: "1:500", minLot: "0.01" },
  { symbol: "USOIL", name: "US Crude Oil (WTI)", category: "Energies", leverage: "1:200", minLot: "0.01" },
  { symbol: "BTCUSD", name: "Bitcoin vs US Dollar", category: "Crypto", leverage: "1:100", minLot: "0.01" },
  { symbol: "ETHUSD", name: "Ethereum vs US Dollar", category: "Crypto", leverage: "1:100", minLot: "0.01" },
];

export const categories = [
  {
    name: "Forex",
    blurb: "Majors and crosses priced live, with floating spreads and leverage up to 1:500.",
    count: "9 currency pairs",
    icon: "forex" as const,
  },
  {
    name: "Metals",
    blurb: "Trade gold and silver against the US Dollar around the clock on weekdays.",
    count: "Gold & Silver",
    icon: "metals" as const,
  },
  {
    name: "Energies",
    blurb: "Take a position on WTI crude oil with the same order tools as every other market.",
    count: "US Crude (WTI)",
    icon: "energies" as const,
  },
  {
    name: "Crypto",
    blurb: "Bitcoin and Ethereum CFDs, tradable long or short without holding a wallet.",
    count: "BTC & ETH",
    icon: "crypto" as const,
  },
];

export const features = [
  {
    title: "Live market pricing",
    body: "Streaming bid and ask on every instrument, with spreads that widen and tighten with the real market rather than a fixed markup.",
  },
  {
    title: "Full order toolkit",
    body: "Market and pending orders, stop loss, take profit and partial closes — with margin and P&L recalculated as the price moves.",
  },
  {
    title: "Professional charts",
    body: "Candlestick charts across multiple timeframes, built for a phone screen and readable in a glance.",
  },
  {
    title: "Positions and history",
    body: "Open positions, pending orders and a complete closed-trade history with per-trade P&L, swap and commission.",
  },
  {
    title: "Wallet and transfers",
    body: "Deposit, withdraw and track every balance movement in one ledger you can audit line by line.",
  },
  {
    title: "Guided verification",
    body: "Upload your ID and proof of address from the app's camera and follow your KYC status without leaving it.",
  },
  {
    title: "In-app support",
    body: "Open a ticket, attach a screenshot and keep the whole conversation in a thread inside the app.",
  },
  {
    title: "Built for dark rooms",
    body: "An all-dark interface with green for profit and red for loss, so the numbers that matter read instantly.",
  },
];

export const accountTypes = [
  {
    name: "Standard",
    tagline: "Spread-only pricing",
    points: [
      "No commission per trade",
      "Floating spread built into the price",
      "Leverage up to 1:500",
      "Minimum trade size 0.01 lots",
      "Best for occasional and swing traders",
    ],
  },
  {
    name: "Raw",
    tagline: "Raw spread plus commission",
    highlight: true,
    points: [
      "Raw interbank spread, no markup",
      "Fixed commission per side",
      "Leverage up to 1:500",
      "Minimum trade size 0.01 lots",
      "Best for scalpers and high-volume traders",
    ],
  },
];

export const stats = [
  { value: "14", label: "Tradable instruments" },
  { value: "1:500", label: "Maximum leverage" },
  { value: "0.01", label: "Minimum lot size" },
  { value: "24/5", label: "Market coverage" },
];

export const steps = [
  { step: "01", title: "Download the app", body: "Install the Android APK from this site, or get XN Markets from your app store." },
  { step: "02", title: "Create your account", body: "Sign up with your email and pick the account type that matches how you trade." },
  { step: "03", title: "Verify your identity", body: "Photograph your ID and proof of address in the app and track the review status." },
  { step: "04", title: "Fund and trade", body: "Deposit into your wallet, then open your first position on any of the 14 markets." },
];

export const faqs = [
  {
    q: "What is XN Markets?",
    a: "XN Markets is a mobile trading app for forex, metals, energies and crypto. You trade from a single account on live market prices, with charts, orders, positions and your wallet all in one place.",
  },
  {
    q: "Which devices are supported?",
    a: "XN Markets runs on Android and iOS. The Android build can be installed directly from the APK on this site; store builds are listed on the download page when they are live.",
  },
  {
    q: "How do I install the APK?",
    a: "Download the file on your Android phone, open it, and allow installs from your browser if Android asks. The app updates in place when you install a newer build.",
  },
  {
    q: "What does it cost to trade?",
    a: "A Standard account pays no commission and the cost sits in the floating spread. A Raw account trades the raw spread and pays a fixed commission per side. Swap may apply on positions held overnight.",
  },
  {
    q: "Do I need to verify my identity?",
    a: "Yes. Verification is a regulatory requirement before you can fund an account and trade. You can complete it inside the app in a few minutes.",
  },
  {
    q: "Is my money held separately?",
    a: "Client funds are held separately from operating funds, and every deposit, withdrawal and trade is recorded in a wallet ledger you can review at any time.",
  },
  {
    q: "How do I get help?",
    a: `Open a support ticket inside the app, or email ${site.email}. Tickets keep the whole conversation in one thread, attachments included.`,
  },
];

export const legalPages = [
  { slug: "terms", title: "Terms & Conditions" },
  { slug: "privacy", title: "Privacy Policy" },
  { slug: "risk", title: "Risk Disclosure" },
] as const;

export const riskWarning =
  "Trading leveraged products carries a high level of risk and can result in the loss of all of your invested capital. These products are not suitable for every investor. Make sure you fully understand the risks involved and seek independent advice if necessary. Nothing on this site is investment advice.";
