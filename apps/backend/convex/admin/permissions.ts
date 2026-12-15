// The admin role matrix, encoded once. The server enforces it in `requireAdmin`; the admin site
// imports the same table to hide what a role can't do (cosmetic only). Keep this file free of
// server imports so the browser bundle can use it.

export const ROLES = ["owner", "admin", "support", "finance", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  support: "Support",
  finance: "Finance",
  viewer: "Viewer",
};

export const PERMISSIONS = {
  "dashboard.view": "View dashboard, users, accounts, trades",
  "users.revealPhone": "Reveal full phone numbers (audited)",
  "users.notes": "Notes and tags on users",
  "users.block": "Block / unblock, sign a user out everywhere",
  "users.trading": "Change leverage, force-close positions, cancel orders",
  "users.balance": "Virtual balance adjust / reset",
  "users.pro": "Grant / extend / revoke Pro as a courtesy",
  "users.erase": "Erase a user (DPDP request)",
  "users.limits": "Edit a client's deposit and withdrawal limits",
  "payments.view": "View payments, revenue, reconciliation",
  "payments.refund": "Refund payments, re-sync, resolve payment alerts",
  "plans.edit": "Edit plans, prices, coupons",
  "messages.send": "Send an in-app message to one user",
  "messages.broadcast": "Send broadcasts and announcements to segments",
  "support.inbox": "Support inbox",
  "kyc.review": "View KYC documents, approve / reject verification",
  "trading.execute": "Place market and pending orders on a client's trading account",
  "positions.manage": "Position control: edit SL/TP, partial close, reverse, bulk SL/TP, account trading on/off",
  "positions.correct": "Request entry-price, volume and accounting (swap / commission / P&L) corrections",
  "positions.approve": "Approve or reject position corrections (second approval)",
  "markets.manage": "Symbol settings, pause trading, feed tools, outage close-all",
  "spreads.manage": "Spread control: global, symbol, group and client spreads, restore earlier settings",
  "settings.manage": "App settings, legal documents",
  exports: "Exports (CSV)",
  "admins.manage": "Manage admins and roles",
  "audit.view": "Audit log (everyone's actions)",
  "audit.viewOwn": "Audit log (own actions)",
} as const;
export type Permission = keyof typeof PERMISSIONS;

const ALL = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== "admins.manage"),
  support: [
    "dashboard.view",
    "users.revealPhone",
    "users.notes",
    "users.block",
    "users.trading",
    "users.balance",
    "users.pro",
    "payments.view",
    "messages.send",
    "support.inbox",
    "kyc.review",
    "exports",
    "audit.viewOwn",
  ],
  finance: [
    "dashboard.view",
    "users.revealPhone",
    "users.notes",
    "payments.view",
    "payments.refund",
    "plans.edit",
    "exports",
    "audit.viewOwn",
  ],
  viewer: ["dashboard.view", "payments.view"],
};

export const can = (role: Role, permission: Permission): boolean => ROLE_PERMISSIONS[role].includes(permission);

/** Per-action caps for roles below Admin. `null` = no cap. */
export const LIMITS: Record<Role, { maxAdjustUsd: number | null; maxProGrantDays: number | null }> = {
  owner: { maxAdjustUsd: null, maxProGrantDays: null },
  admin: { maxAdjustUsd: null, maxProGrantDays: null },
  support: { maxAdjustUsd: 100_000, maxProGrantDays: 30 },
  finance: { maxAdjustUsd: 0, maxProGrantDays: 0 },
  viewer: { maxAdjustUsd: 0, maxProGrantDays: 0 },
};
