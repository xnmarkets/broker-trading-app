import { SYMBOLS } from "@protrade/shared";
import { env } from "../_generated/server";

export type AllTickPlan = "free" | "basic" | "premium" | "professional";

interface PlanLimits {
  restIntervalMs: number;
  restDailyLimit: number;
  maxLiveSymbols: number;
  codesPerRequest: number;
}

// From AllTick's published interface limits, with a safety margin.
const PLANS: Record<AllTickPlan, PlanLimits> = {
  free: { restIntervalMs: 10_500, restDailyLimit: 950, maxLiveSymbols: 5, codesPerRequest: 5 },
  basic: { restIntervalMs: 1_100, restDailyLimit: 85_000, maxLiveSymbols: 100, codesPerRequest: 50 },
  premium: { restIntervalMs: 150, restDailyLimit: 850_000, maxLiveSymbols: 200, codesPerRequest: 50 },
  professional: { restIntervalMs: 80, restDailyLimit: 1_700_000, maxLiveSymbols: 3000, codesPerRequest: 50 },
};

const ALL_SYMBOLS = SYMBOLS.map((s) => s.symbol);

/**
 * Symbols the data plan covers. AllTick rejects a whole request ("code unauthorized") if it names a
 * symbol the token isn't licensed for, so with a token, ALLTICK_SYMBOLS lists the ones to use.
 */
function planSymbols(token: string): string[] {
  const raw = env.ALLTICK_SYMBOLS?.trim();
  if (!token || !raw) return ALL_SYMBOLS;
  const wanted = new Set(raw.split(",").map((s) => s.trim().toUpperCase()));
  const list = ALL_SYMBOLS.filter((s) => wanted.has(s));
  return list.length ? list : ALL_SYMBOLS;
}

export function marketConfig() {
  const token = env.ALLTICK_TOKEN?.trim() ?? "";
  const planName = (env.ALLTICK_PLAN?.trim() || "free") as AllTickPlan;
  const plan = PLANS[planName] ?? PLANS.free;
  return {
    provider: token ? ("alltick" as const) : ("mock" as const),
    token,
    plan: token ? (planName in PLANS ? planName : "free") : "simulated",
    restBase: env.ALLTICK_REST_URL?.trim() || "https://quote.alltick.co/quote-b-api",
    wsUrl: env.ALLTICK_WS_URL?.trim() || "wss://quote.alltick.co/quote-b-ws-api",
    ...plan,
    /** Symbols with market data; the rest are hidden and can't be traded. */
    symbols: planSymbols(token),
    /** null = unlimited (simulated feed streams everything). */
    maxLive: token ? plan.maxLiveSymbols : null,
    /**
     * How often fresh ticks are pushed to the apps. Prices should move in small steps several times
     * a second, like a broker terminal, not jump once a second. FEED_INGEST_MS overrides (min 200).
     */
    ingestMs: Math.max(200, Number(env.FEED_INGEST_MS) || 300),
  };
}

export function demoConfig() {
  return {
    startingBalance: env.DEMO_STARTING_BALANCE?.trim() || "10000",
    defaultLeverage: Number(env.DEMO_DEFAULT_LEVERAGE) || 100,
    maxBalance: "10000000",
    marginCallLevel: "100",
    stopOutLevel: "50",
  };
}

/** A client counts as active (keeps the feed running) for this long after its last heartbeat. */
export const PRESENCE_TTL_MS = 45_000;
/** The feed runner is considered dead if it hasn't written for this long. */
export const RUNNER_TTL_MS = 12_000;

/** The production Convex deployment. */
export const PROD_DEPLOYMENT = "rugged-canary-552";

/**
 * True on the production deployment. Guards anything that must never touch real users'
 * money or prices: the demo data seeder and the simulated price feed.
 */
export function isProdDeployment(): boolean {
  return env.APP_ENV?.trim() === "prod" || (env.CONVEX_CLOUD_URL ?? "").includes(PROD_DEPLOYMENT);
}

/** "effervescent-roadrunner-942" from the deployment URL ("local" in tests). */
export function deploymentName(): string {
  try {
    return new URL(process.env.CONVEX_CLOUD_URL ?? "").hostname.split(".")[0] || "local";
  } catch {
    return "local";
  }
}
