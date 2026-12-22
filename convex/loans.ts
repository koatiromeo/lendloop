import { ConvexError, v } from "convex/values";
import { blocks, rangeError, toDay } from "../lib/domain";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { enqueue } from "./notifications";

const MAX_PENDING_PER_BORROWER = 10;
const PAGE = 100;

/** Single place where a request changes status, so no change can skip its notification. */
export async function changeStatus(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: "approved" | "declined" | "cancelled" | "returned",
) {
  await ctx.db.patch(loan._id, { status });
  const event = {
    approved: ["request_approved", loan.borrowerId],
    declined: ["request_declined", loan.borrowerId],
    cancelled: ["request_cancelled", loan.lenderId],
    returned: ["loan_returned", loan.borrowerId],
  } as const;
  const [type, recipientId] = event[status];
  await enqueue(ctx, { loanId: loan._id, type, recipientId });
}

async function loanAs(ctx: MutationCtx, loanId: Id<"loans">, party: "lenderId" | "borrowerId", from: Doc<"loans">["status"]) {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  // Same answer for "does not exist" and "not yours", so ids cannot be probed.
  if (!loan || loan[party] !== user._id) throw new ConvexError("Request not found.");
  if (loan.status !== from) throw new ConvexError(`This request is already ${loan.status}.`);
  return loan;
}

const loansOfTool = (ctx: QueryCtx, toolId: Id<"tools">, status: "pending" | "approved") =>
  ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", status))
    .collect();

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, ...range }) => {
    const user = await requireUser(ctx);
    const today = toDay(Date.now());
    const invalid = rangeError(range, today);
    if (invalid) throw new ConvexError(invalid);

    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("This tool is no longer listed.");
    if (tool.ownerId === user._id) throw new ConvexError("This is your own tool.");

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_borrower_status", (q) => q.eq("borrowerId", user._id).eq("status", "pending"))
      .collect();
    if (pending.length >= MAX_PENDING_PER_BORROWER) throw new ConvexError("You have too many pending requests.");
    if (pending.some((l) => l.toolId === toolId && blocks(l, range, today))) {
      throw new ConvexError("You already asked for this tool on these dates.");
    }
    if ((await loansOfTool(ctx, toolId, "approved")).some((l) => blocks(l, range, today))) {
      throw new ConvexError("The tool is already booked on these dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      lenderId: tool.ownerId,
      borrowerId: user._id,
      ...range,
      status: "pending",
    });
    await enqueue(ctx, { loanId, type: "request_created", recipientId: tool.ownerId });
    return loanId;
  },
});

/**
 * Convex mutations are serializable transactions: two approvals racing on the same dates cannot
 * both pass the check below.
 */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loanAs(ctx, loanId, "lenderId", "pending");
    const today = toDay(Date.now());
    if (loan.endDate < today) throw new ConvexError("These dates have passed.");
    if ((await loansOfTool(ctx, loan.toolId, "approved")).some((l) => blocks(l, loan, today))) {
      throw new ConvexError("The tool is already booked on these dates.");
    }
    await changeStatus(ctx, loan, "approved");
    // Requests that can no longer be honoured get an answer instead of waiting forever.
    for (const other of await loansOfTool(ctx, loan.toolId, "pending")) {
      if (blocks(loan, other, today)) await changeStatus(ctx, other, "declined");
    }
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => changeStatus(ctx, await loanAs(ctx, loanId, "lenderId", "pending"), "declined"),
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => changeStatus(ctx, await loanAs(ctx, loanId, "borrowerId", "pending"), "cancelled"),
});

/** The lender confirms the return, because the lender is the one who has the tool in hand. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => changeStatus(ctx, await loanAs(ctx, loanId, "lenderId", "approved"), "returned"),
});

async function present(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, lender, borrower, notifications, reminders] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.lenderId),
    ctx.db.get(loan.borrowerId),
    ctx.db.query("notifications").withIndex("by_loan", (q) => q.eq("loanId", loan._id)).order("desc").take(5),
    ctx.db.query("reminders").withIndex("by_loan_day", (q) => q.eq("loanId", loan._id)).order("desc").take(5),
  ]);
  const activity = [
    ...notifications.map((n) => ({ kind: n.type as string, status: n.status as string, at: n.sentAt ?? n._creationTime })),
    ...reminders.map((r) => ({ kind: "reminder", status: r.status as string, at: r.sentAt ?? r._creationTime })),
  ];
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    lenderId: loan.lenderId,
    lender: { firstName: lender?.firstName ?? "Neighbor", trusted: lender?.trustedLender ?? false },
    borrowerName: borrower?.firstName ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity: activity.sort((a, b) => b.at - a.at).slice(0, 3),
  };
}

export type LoanView = Awaited<ReturnType<typeof present>>;

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower_status", (q) => q.eq("borrowerId", user._id))
      .collect();
    loans.sort((a, b) => b._creationTime - a._creationTime);
    return await Promise.all(loans.slice(0, PAGE).map((l) => present(ctx, l)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .take(PAGE);
    return await Promise.all(loans.map((l) => present(ctx, l)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(PAGE);
    return await Promise.all(loans.map((l) => present(ctx, l)));
  },
});
