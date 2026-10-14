import type { AuthConfig } from "convex/server";

// Two Clerk apps issue tokens, and each has the Convex integration activated (tokens carry the
// "convex" audience):
// - the mobile app (phone number + SMS code): CLERK_JWT_ISSUER_DOMAIN
// - XN Markets Admin (email + password + TOTP, invitation only): CLERK_ADMIN_JWT_ISSUER_DOMAIN
// lib/auth.ts tells them apart by issuer, so a user token can never act as an admin and an admin
// token can never own a trading account.
const issuers = [process.env.CLERK_JWT_ISSUER_DOMAIN, process.env.CLERK_ADMIN_JWT_ISSUER_DOMAIN].filter(
  (d): d is string => !!d && d.trim() !== "",
);

export default {
  providers: issuers.map((domain) => ({ domain: domain.trim(), applicationID: "convex" })),
} satisfies AuthConfig;
