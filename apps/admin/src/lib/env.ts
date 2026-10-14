/** "dev" or "prod" (NEXT_PUBLIC_APP_ENV); shown as a badge and in the tab title. */
export const APP_ENV: "dev" | "prod" = process.env.NEXT_PUBLIC_APP_ENV === "prod" ? "prod" : "dev";
export const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";
export const CLERK_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
