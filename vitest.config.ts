import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["tests/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
    env: {
      CLERK_JWT_ISSUER_DOMAIN: "https://test.clerk.accounts.dev",
      N8N_WEBHOOK_URL: "https://n8n.test/webhook",
      CONVEX_TO_N8N_SECRET: "test-outgoing",
      N8N_TO_CONVEX_SECRET: "test-incoming",
    },
  },
});
