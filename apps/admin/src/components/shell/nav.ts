import {
  Activity,
  ArrowLeftRight,
  Banknote,
  BadgePercent,
  Crosshair,
  BarChart3,
  CandlestickChart,
  ChartNoAxesCombined,
  CreditCard,
  FileText,
  Gauge,
  IdCard,
  LifeBuoy,
  Megaphone,
  Plug,
  Radio,
  ScrollText,
  Settings2,
  ShieldCheck,
  Users,
  type LucideIcon,
  Smartphone,
} from "lucide-react";
import type { Permission } from "@protrade/backend/convex/admin/permissions";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  permission: Permission;
  keywords?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: "Overview", items: [{ title: "Dashboard", href: "/", icon: Gauge, permission: "dashboard.view", keywords: "home kpi overview" }] },
  {
    label: "Users",
    items: [
      { title: "Users", href: "/users", icon: Users, permission: "dashboard.view", keywords: "accounts customers" },
      { title: "Live now", href: "/live", icon: Radio, permission: "dashboard.view", keywords: "online active presence realtime who" },
      { title: "KYC verification", href: "/kyc", icon: IdCard, permission: "kyc.review", keywords: "identity documents aadhaar pan passport verify approve reject" },
    ],
  },
  {
    label: "Payments",
    items: [
      { title: "Payments", href: "/payments", icon: CreditCard, permission: "payments.view", keywords: "upi orders refunds pro deposits" },
      { title: "UPI review", href: "/payments/upi", icon: Smartphone, permission: "payments.view", keywords: "utr upi paytm approve reject manual" },
      { title: "Withdrawals", href: "/payments/withdrawals", icon: Banknote, permission: "payments.view", keywords: "withdraw payout bank approve reject pending" },
      { title: "Plans & coupons", href: "/plans", icon: BadgePercent, permission: "payments.view", keywords: "pricing discount" },
    ],
  },
  { label: "Revenue", items: [{ title: "Revenue & reports", href: "/revenue", icon: BarChart3, permission: "payments.view", keywords: "mrr exports csv gst fees" }] },
  {
    label: "Markets",
    items: [
      { title: "Markets & risk", href: "/markets", icon: CandlestickChart, permission: "dashboard.view", keywords: "symbols spread pause exposure feed outage" },
      { title: "Positions & orders", href: "/markets/positions", icon: Activity, permission: "dashboard.view", keywords: "open trades force close" },
      { title: "Spread control", href: "/spreads", icon: ArrowLeftRight, permission: "dashboard.view", keywords: "spread global symbol group client fixed floating points pips rollback history" },
    ],
  },
  {
    label: "Position Management",
    items: [
      { title: "Place order", href: "/trade", icon: ChartNoAxesCombined, permission: "trading.execute", keywords: "trade execution buy sell market pending limit stop order client" },
      { title: "Full control", href: "/positions", icon: Crosshair, permission: "dashboard.view", keywords: "master admin positions edit correction partial close reverse sl tp exposure approve" },
    ],
  },
  { label: "Messages", items: [{ title: "Notifications", href: "/messages", icon: Megaphone, permission: "messages.send", keywords: "broadcast announcement banner" }] },
  { label: "Support", items: [{ title: "Support inbox", href: "/support", icon: LifeBuoy, permission: "support.inbox", keywords: "tickets help" }] },
  {
    label: "Content",
    items: [
      { title: "Legal documents", href: "/content/legal", icon: FileText, permission: "settings.manage", keywords: "terms privacy refund notice" },
      { title: "App settings", href: "/content/settings", icon: Settings2, permission: "settings.manage", keywords: "maintenance version leverage support contacts" },
      { title: "Integrations", href: "/content/integrations", icon: Plug, permission: "settings.manage", keywords: "upi clerk alltick" },
    ],
  },
  {
    label: "Admin",
    items: [
      { title: "Admins & roles", href: "/admins", icon: ShieldCheck, permission: "admins.manage", keywords: "invite team" },
      { title: "Audit log", href: "/audit", icon: ScrollText, permission: "audit.viewOwn", keywords: "history actions" },
    ],
  },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);

/** The nav item a path belongs to (longest matching prefix). */
export function navFor(pathname: string): NavItem | undefined {
  return [...ALL_NAV].sort((a, b) => b.href.length - a.href.length).find((i) => (i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`)));
}
