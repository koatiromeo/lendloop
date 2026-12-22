import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { CATEGORIES, CONDITIONS } from "../lib/domain";

export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));
export const condition = v.union(...CONDITIONS.map((c) => v.literal(c)));

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const eventType = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("request_cancelled"),
  v.literal("loan_returned"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    firstName: v.string(),
    // Used for notifications only. No query returns it to another user.
    email: v.optional(v.string()),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Kept as a tombstone so past loans still have a tool to point to.
    removed: v.boolean(),
  })
    .index("by_removed", ["removed"])
    .index("by_removed_category", ["removed", "category"])
    .index("by_owner", ["ownerId", "removed"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_lender", ["lenderId"])
    .index("by_borrower_status", ["borrowerId", "status"])
    .index("by_status_end", ["status", "endDate"]),

  // Outbox. A row is written in the same transaction as the loan change it announces.
  notifications: defineTable({
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    type: eventType,
    // pending: not accepted by n8n yet. accepted: n8n answered 2xx. sent: n8n confirmed the send.
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    claimedBy: v.optional(v.string()),
    claimedUntil: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  })
    .index("by_loan", ["loanId"])
    .index("by_status_next", ["status", "nextAttemptAt"]),

  // At most one row per loan and per day: that pair is the idempotency key.
  reminders: defineTable({
    loanId: v.id("loans"),
    day: v.string(),
    status: v.union(v.literal("claimed"), v.literal("sent"), v.literal("failed")),
    claimedBy: v.string(),
    claimedUntil: v.number(),
    sentAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  })
    .index("by_loan_day", ["loanId", "day"])
    .index("by_status", ["status"]),

  // One row per overdue run, so an admin can see when the daily job stopped running.
  reminderRuns: defineTable({ runId: v.string(), claimed: v.number() }).index("by_run", ["runId"]),

  // Written by the n8n error workflow.
  automationErrors: defineTable({
    executionId: v.string(),
    workflow: v.string(),
    node: v.string(),
    message: v.string(),
  }).index("by_execution", ["executionId"]),
});
