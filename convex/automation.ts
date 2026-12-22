import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

export const recordError = internalMutation({
  args: { executionId: v.string(), workflow: v.string(), node: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const known = await ctx.db
      .query("automationErrors")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .first();
    if (!known) {
      await ctx.db.insert("automationErrors", {
        executionId: args.executionId.slice(0, 50),
        workflow: args.workflow.slice(0, 100),
        node: args.node.slice(0, 100),
        message: args.message.slice(0, 300),
      });
    }
    return { recorded: true };
  },
});

export const health = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [lastRun, failedNotifications, failedReminders, errors] = await Promise.all([
      ctx.db.query("reminderRuns").order("desc").first(),
      ctx.db.query("notifications").withIndex("by_status_next", (q) => q.eq("status", "failed")).order("desc").take(20),
      ctx.db.query("reminders").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(20),
      ctx.db.query("automationErrors").order("desc").take(20),
    ]);
    return {
      lastRun: lastRun && { at: lastRun._creationTime, claimed: lastRun.claimed },
      failedNotifications: failedNotifications.map((n) => ({
        _id: n._id, type: n.type, attempts: n.attempts, lastError: n.lastError ?? "Unknown error",
      })),
      failedReminders: failedReminders.map((r) => ({ _id: r._id, day: r.day, lastError: r.lastError ?? "Unknown error" })),
      errors: errors.map((e) => ({
        _id: e._id, at: e._creationTime, workflow: e.workflow, node: e.node, message: e.message,
      })),
    };
  },
});
