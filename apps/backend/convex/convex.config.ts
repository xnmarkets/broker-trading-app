import aggregate from "@convex-dev/aggregate/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    /** AllTick API token. Unset = simulated market data. */
    ALLTICK_TOKEN: v.optional(v.string()),
    /** free | basic | premium | professional */
    ALLTICK_PLAN: v.optional(v.string()),
    /** Comma-separated app symbols the AllTick token is licensed for (e.g. XAUUSD,BTCUSD,USDJPY). Unset = all. */
    ALLTICK_SYMBOLS: v.optional(v.string()),
    ALLTICK_REST_URL: v.optional(v.string()),
    ALLTICK_WS_URL: v.optional(v.string()),
    /** How often the feed writes quotes and runs the engine (ms). */
    FEED_INGEST_MS: v.optional(v.string()),
    DEMO_STARTING_BALANCE: v.optional(v.string()),
    /** Clerk Frontend API URL (e.g. https://verb-noun-00.clerk.accounts.dev); read by auth.config.ts. */
    CLERK_JWT_ISSUER_DOMAIN: v.optional(v.string()),
    /** Merchant UPI ID for direct UPI payments. Unset = the built-in one; "off" = hide UPI. */
    UPI_VPA: v.optional(v.string()),
    /** Payee name shown in the UPI app. Unset = "XN Markets". */
    UPI_PAYEE_NAME: v.optional(v.string()),
    DEMO_DEFAULT_LEVERAGE: v.optional(v.string()),
    /** Clerk Frontend API URL of the separate "XN Markets Admin" Clerk app (admin site sign-in). */
    CLERK_ADMIN_JWT_ISSUER_DOMAIN: v.optional(v.string()),
    /** Secret key of the XN Markets Admin Clerk app: invitations and 2FA status. */
    CLERK_ADMIN_SECRET_KEY: v.optional(v.string()),
    /** Secret key of the mobile app's Clerk app: ban, sign out everywhere, delete on erasure. */
    CLERK_APP_SECRET_KEY: v.optional(v.string()),
    /** Clerk dashboard users page of the mobile app, e.g. https://dashboard.clerk.com/apps/app_…/instances/ins_…/users */
    CLERK_APP_DASHBOARD_URL: v.optional(v.string()),
    /** Where Clerk invitations send new admins (the admin site's /sign-in URL). */
    ADMIN_SITE_URL: v.optional(v.string()),
    // KEEP (Flip side): the test-server switch read by `flippable` in admin/positions.ts.
    /**
     * "true" only on a test deployment with no real depositors (set by hand, never on production):
     * lets admins use Flip side on live-type accounts too, for demonstrating the platform. Unset = Demo
     * accounts only.
     */
    FLIP_SIDE_TEST_SERVER: v.optional(v.string()),
    /** "prod" on the production deployment; admin.seed.demo refuses to run there. */
    APP_ENV: v.optional(v.string()),
    /** Resend API key for deposit / withdrawal emails (emails.ts). Unset = no emails. */
    RESEND_API_KEY: v.optional(v.string()),
    /** Sender, e.g. "XN Markets <noreply@yourdomain.com>", on a domain verified in Resend. */
    EMAIL_FROM: v.optional(v.string()),
  },
});

// Live dashboard totals (no table scans): users, blocked users, Pro active, paying users, revenue.
app.use(aggregate, { name: "usersByCreated" });
app.use(aggregate, { name: "usersByStatus" });
app.use(aggregate, { name: "usersByProUntil" });
app.use(aggregate, { name: "usersByFirstPaid" });
app.use(aggregate, { name: "paidPayments" });
app.use(aggregate, { name: "processedRefunds" });
app.use(rateLimiter);

export default app;
