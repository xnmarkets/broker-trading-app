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
    /** Razorpay API keys (Dashboard → Account & Settings → API keys). rzp_test_… keys = test mode. */
    RAZORPAY_KEY_ID: v.optional(v.string()),
    RAZORPAY_KEY_SECRET: v.optional(v.string()),
    /** Secret set on the Razorpay webhook pointing at <site URL>/razorpay/webhook. Unset = webhook off. */
    RAZORPAY_WEBHOOK_SECRET: v.optional(v.string()),
    DEMO_DEFAULT_LEVERAGE: v.optional(v.string()),
  },
});

export default app;
