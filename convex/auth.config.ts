import type { AuthConfig } from "convex/server";

// Clerk issues the JWTs that Convex verifies (JWT template named "convex").
// Set CLERK_JWT_ISSUER_DOMAIN in the Convex deployment to point production at a
// production Clerk instance; the development instance is the fallback.
export default {
  providers: [
    {
      domain:
        process.env.CLERK_JWT_ISSUER_DOMAIN ??
        "https://brave-tortoise-43.clerk.accounts.dev",
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
