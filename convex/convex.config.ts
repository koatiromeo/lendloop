import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared here so a deploy fails early when a variable is missing.
export default defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    N8N_WEBHOOK_URL: v.string(),
    CONVEX_TO_N8N_SECRET: v.string(),
    N8N_TO_CONVEX_SECRET: v.string(),
  },
});
