import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { currentUser, requireAdmin } from "./lib/auth";

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user && { firstName: user.firstName, role: user.role, trustedLender: user.trustedLender };
  },
});

/** Called once after sign-in. Everything comes from the verified token, nothing from the client. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in first.");
    const profile = {
      firstName: (identity.givenName ?? identity.name?.split(" ")[0] ?? "Neighbor").slice(0, 40),
      email: identity.email,
    };
    const existing = await currentUser(ctx);
    if (!existing) {
      await ctx.db.insert("users", {
        tokenIdentifier: identity.tokenIdentifier,
        ...profile,
        role: "user",
        trustedLender: false,
      });
    } else if (existing.firstName !== profile.firstName || existing.email !== profile.email) {
      await ctx.db.patch(existing._id, profile);
    }
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Internal on purpose: no client can call it, so nobody can promote themselves.
 * npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: v.union(v.literal("user"), v.literal("admin")) },
  handler: async (ctx, { email, role }) => {
    const matches = (await ctx.db.query("users").collect()).filter((u) => u.email === email);
    if (matches.length !== 1) throw new ConvexError(`Expected one user with this email, found ${matches.length}.`);
    await ctx.db.patch(matches[0]._id, { role });
  },
});
