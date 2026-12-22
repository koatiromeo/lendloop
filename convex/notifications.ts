import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { sign } from "./lib/hmac";
import type { eventType } from "./schema";

export const MAX_ATTEMPTS = 5;
const MINUTE = 60_000;
/** How long n8n has to confirm the send before Convex tries again. */
const CONFIRM_WITHIN = 15 * MINUTE;
const CLAIM_LEASE = 5 * MINUTE;
const backoff = (attempt: number) => 30_000 * 2 ** (attempt - 1);

export async function enqueue(
  ctx: MutationCtx,
  event: { loanId: Id<"loans">; recipientId: Id<"users">; type: Infer<typeof eventType> },
) {
  const eventId = await ctx.db.insert("notifications", {
    ...event,
    status: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}

/** Counts the attempt and builds the payload. Returns null when there is nothing left to do. */
export const beginAttempt = internalMutation({
  args: { eventId: v.id("notifications") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status === "sent" || event.status === "failed") return null;
    if (event.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(eventId, { status: "failed", lastError: event.lastError ?? "n8n never confirmed the send" });
      return null;
    }
    const loan = await ctx.db.get(event.loanId);
    const tool = loan && (await ctx.db.get(loan.toolId));
    const recipient = await ctx.db.get(event.recipientId);
    if (!loan || !tool || !recipient?.email) {
      await ctx.db.patch(eventId, { status: "failed", lastError: "No email address for the recipient" });
      return null;
    }
    const attempts = event.attempts + 1;
    await ctx.db.patch(eventId, { attempts, nextAttemptAt: Date.now() + backoff(attempts) });
    // Only what the message needs. The other neighbor's name and all internal ids stay here.
    return {
      eventId,
      type: event.type,
      recipient: { firstName: recipient.firstName, email: recipient.email },
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const recordAttempt = internalMutation({
  args: { eventId: v.id("notifications"), error: v.union(v.string(), v.null()) },
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get(eventId);
    // n8n may confirm the send before this runs: never move back from a final state.
    if (!event || event.status === "sent" || event.status === "failed") return;
    if (error === null) {
      await ctx.db.patch(eventId, {
        status: "accepted",
        nextAttemptAt: Date.now() + CONFIRM_WITHIN,
        lastError: undefined,
      });
    } else if (event.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(eventId, { status: "failed", lastError: error });
    } else {
      await ctx.db.patch(eventId, { lastError: error });
      await ctx.scheduler.runAt(event.nextAttemptAt, internal.notifications.deliver, { eventId });
    }
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("notifications") },
  handler: async (ctx, { eventId }) => {
    const payload = await ctx.runMutation(internal.notifications.beginAttempt, { eventId });
    if (!payload) return;
    // sentAt is inside the signed body, so an old request cannot be replayed with a new date.
    const body = JSON.stringify({ sentAt: Date.now(), ...payload });
    let error: string | null = null;
    try {
      const response = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Signature": await sign(env.CONVEX_TO_N8N_SECRET, body),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) error = `n8n answered ${response.status}`;
    } catch (e) {
      error = `n8n unreachable (${e instanceof Error ? e.name : "unknown"})`;
    }
    await ctx.runMutation(internal.notifications.recordAttempt, { eventId, error });
  },
});

/** Cron. Picks up events whose retry was lost, or that n8n accepted and never confirmed. */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const status of ["pending", "accepted"] as const) {
      const stuck = await ctx.db
        .query("notifications")
        .withIndex("by_status_next", (q) => q.eq("status", status).lt("nextAttemptAt", Date.now() - MINUTE))
        .take(100);
      for (const { _id } of stuck) await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId: _id });
    }
  },
});

/** n8n asks before sending. A second execution for the same event gets false and stops there. */
export const claim = internalMutation({
  args: { eventId: v.string(), executionId: v.string() },
  handler: async (ctx, { eventId, executionId }) => {
    const id = ctx.db.normalizeId("notifications", eventId);
    const event = id && (await ctx.db.get(id));
    if (!event || event.status === "sent" || event.status === "failed") return { claimed: false };
    const heldByOther = event.claimedBy !== executionId && (event.claimedUntil ?? 0) > Date.now();
    if (heldByOther) return { claimed: false };
    await ctx.db.patch(event._id, { claimedBy: executionId, claimedUntil: Date.now() + CLAIM_LEASE });
    return { claimed: true };
  },
});

export const confirmSent = internalMutation({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const id = ctx.db.normalizeId("notifications", eventId);
    const event = id && (await ctx.db.get(id));
    if (!event) return { recorded: false };
    if (event.status !== "sent") {
      await ctx.db.patch(event._id, { status: "sent", sentAt: Date.now(), lastError: undefined });
    }
    return { recorded: true };
  },
});

export const adminRetry = mutation({
  args: { eventId: v.id("notifications") },
  handler: async (ctx, { eventId }) => {
    await requireAdmin(ctx);
    const event = await ctx.db.get(eventId);
    if (event?.status !== "failed") throw new ConvexError("Only a failed notification can be retried.");
    await ctx.db.patch(eventId, { status: "pending", attempts: 0, nextAttemptAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
  },
});
