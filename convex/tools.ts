import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { changeStatus } from "./loans";
import { category, condition } from "./schema";

const MAX_TOOLS_PER_USER = 50;
const PAGE = 200;

const fields = { name: v.string(), category, condition, description: v.string() };

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) throw new ConvexError("The name needs 2 to 80 characters.");
  if (description.length > 500) throw new ConvexError("The description is limited to 500 characters.");
  return { ...input, name, description };
}

const openLoans = (ctx: QueryCtx, toolId: Id<"tools">, status: "pending" | "approved") =>
  ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", status))
    .collect();

async function activeTool(ctx: QueryCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removed) throw new ConvexError("This tool is no longer listed.");
  return tool;
}

async function ownTool(ctx: MutationCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const user = await requireUser(ctx);
  const tool = await activeTool(ctx, toolId);
  if (tool.ownerId !== user._id) throw new ConvexError("You can only change your own listings.");
  return tool;
}

/** Public page. The projection is the privacy rule: name and category, no id and no owner. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed", (q) => q.eq("removed", false))
      .order("desc")
      .take(PAGE);
    const free = await Promise.all(tools.map(async (t) => (await openLoans(ctx, t._id, "approved")).length === 0));
    return tools.filter((_, i) => free[i]).map(({ name, category }) => ({ name, category }));
  },
});

async function present(ctx: QueryCtx, tool: Doc<"tools">, viewer: Doc<"users">) {
  const owner = await ctx.db.get(tool.ownerId);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    mine: tool.ownerId === viewer._id,
    lender: { firstName: owner?.firstName ?? "Neighbor", trusted: owner?.trustedLender ?? false },
    // Dates only: who borrowed the tool is between the lender and the borrower.
    booked: (await openLoans(ctx, tool._id, "approved")).map(({ startDate, endDate }) => ({ startDate, endDate })),
  };
}

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const wanted = args.category;
    const tools = wanted
      ? await ctx.db
          .query("tools")
          .withIndex("by_removed_category", (q) => q.eq("removed", false).eq("category", wanted))
          .order("desc")
          .take(PAGE)
      : await ctx.db
          .query("tools")
          .withIndex("by_removed", (q) => q.eq("removed", false))
          .order("desc")
          .take(PAGE);
    return await Promise.all(tools.map((t) => present(ctx, t, user)));
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id).eq("removed", false))
      .order("desc")
      .collect();
    return await Promise.all(tools.map((t) => present(ctx, t, user)));
  },
});

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const owned = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id).eq("removed", false))
      .collect();
    if (owned.length >= MAX_TOOLS_PER_USER) throw new ConvexError(`You can list ${MAX_TOOLS_PER_USER} tools at most.`);
    return await ctx.db.insert("tools", { ...clean(args), ownerId: user._id, removed: false });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  handler: async (ctx, { toolId, ...args }) => {
    await ownTool(ctx, toolId);
    await ctx.db.patch(toolId, clean(args));
  },
});

async function takeDown(ctx: MutationCtx, toolId: Id<"tools">) {
  for (const loan of await openLoans(ctx, toolId, "pending")) await changeStatus(ctx, loan, "declined");
  await ctx.db.patch(toolId, { removed: true });
}

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await ownTool(ctx, toolId);
    if ((await openLoans(ctx, toolId, "approved")).length > 0) {
      throw new ConvexError("This tool has an approved loan. Mark it as returned first.");
    }
    await takeDown(ctx, toolId);
  },
});

/** Moderation. A running loan survives, so the lender can still record the return. */
export const adminRemove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    await activeTool(ctx, toolId);
    await takeDown(ctx, toolId);
  },
});
