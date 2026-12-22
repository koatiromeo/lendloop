import { v } from "convex/values";
import { daysBetween, toDay } from "../lib/domain";
import { internalMutation } from "./_generated/server";

const LEASE = 15 * 60_000;
const BATCH = 100;

/**
 * Hands today's reminders to one n8n run. Calling again with the same runId returns the same
 * list (a retried HTTP request loses nothing); another run gets only what is not taken.
 */
export const claimOverdue = internalMutation({
  args: { runId: v.string() },
  handler: async (ctx, { runId }) => {
    const now = Date.now();
    const day = toDay(now);
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day));

    const claimed = [];
    for await (const loan of overdue) {
      if (claimed.length >= BATCH) break;
      const existing = await ctx.db
        .query("reminders")
        .withIndex("by_loan_day", (q) => q.eq("loanId", loan._id).eq("day", day))
        .unique();
      if (existing?.status === "sent") continue;
      if (existing?.status === "claimed" && existing.claimedBy !== runId && existing.claimedUntil > now) continue;

      const lease = { claimedBy: runId, claimedUntil: now + LEASE };
      const borrower = await ctx.db.get(loan.borrowerId);
      if (!borrower?.email) {
        const failed = { ...lease, status: "failed" as const, lastError: "No email address for the borrower" };
        if (existing) await ctx.db.patch(existing._id, failed);
        else await ctx.db.insert("reminders", { loanId: loan._id, day, ...failed });
        continue;
      }
      const reminderId = existing?._id ?? (await ctx.db.insert("reminders", { loanId: loan._id, day, status: "claimed", ...lease }));
      if (existing) await ctx.db.patch(existing._id, { status: "claimed", ...lease });

      const tool = await ctx.db.get(loan.toolId);
      claimed.push({
        reminderId,
        borrower: { firstName: borrower.firstName, email: borrower.email },
        toolName: tool?.name ?? "the tool",
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, day),
      });
    }

    const run = await ctx.db.query("reminderRuns").withIndex("by_run", (q) => q.eq("runId", runId)).unique();
    if (!run) await ctx.db.insert("reminderRuns", { runId, claimed: claimed.length });
    return { reminders: claimed };
  },
});

export const recordResult = internalMutation({
  args: { reminderId: v.string(), status: v.union(v.literal("sent"), v.literal("failed")) },
  handler: async (ctx, { reminderId, status }) => {
    const id = ctx.db.normalizeId("reminders", reminderId);
    const reminder = id && (await ctx.db.get(id));
    if (!reminder) return { recorded: false };
    // "sent" is final: a late or repeated write-back changes nothing.
    if (reminder.status !== "sent") {
      await ctx.db.patch(
        reminder._id,
        status === "sent"
          ? { status, sentAt: Date.now(), lastError: undefined }
          : { status, lastError: "n8n could not send the reminder" },
      );
    }
    return { recorded: true };
  },
});
