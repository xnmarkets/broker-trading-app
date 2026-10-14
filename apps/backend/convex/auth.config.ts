import type { AuthConfig } from "convex/server";

// Clerk issues the session tokens (phone number + SMS code sign-in). Set CLERK_JWT_ISSUER_DOMAIN on
// each deployment to the Clerk app's Frontend API URL, and activate the Convex integration in the
// Clerk dashboard (it issues tokens with the "convex" audience).
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
