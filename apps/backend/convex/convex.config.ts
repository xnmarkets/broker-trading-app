import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    /** AllTick API token. Unset = simulated market data. */
    ALLTICK_TOKEN: v.optional(v.string()),
    /** free | basic | premium | professional */
    ALLTICK_PLAN: v.optional(v.string()),
    ALLTICK_REST_URL: v.optional(v.string()),
    ALLTICK_WS_URL: v.optional(v.string()),
    /** How often the feed writes quotes and runs the engine (ms). */
    FEED_INGEST_MS: v.optional(v.string()),
    DEMO_STARTING_BALANCE: v.optional(v.string()),
    DEMO_DEFAULT_LEVERAGE: v.optional(v.string()),
  },
});

export default app;
