import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { drill, setup } from "./setup";

beforeEach(() => void vi.stubGlobal("fetch", vi.fn(async () => new Response("ok"))));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const dates = { startDate: "2026-03-12", endDate: "2026-03-14" };

test("the public list exposes name and category, nothing else", async () => {
  const { t } = await setup();
  expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: "Drill", category: "power tools" }]);
});

test("signed-out callers are refused everywhere else", async () => {
  const { t, toolId } = await setup();
  await expect(t.query(api.tools.list, {})).rejects.toThrow("Sign in");
  await expect(t.query(api.loans.myRequests, {})).rejects.toThrow("Sign in");
  await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("Sign in");
  await expect(t.mutation(api.loans.request, { toolId, ...dates })).rejects.toThrow("Sign in");
});

test("a listing is changed by its owner only, even against an admin", async () => {
  const { lender, stranger, admin, toolId } = await setup();
  await expect(stranger.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own listings");
  await expect(stranger.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own listings");
  await expect(admin.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own listings");
  await lender.mutation(api.tools.update, { toolId, ...drill, name: "Hammer drill" });
  expect((await lender.query(api.tools.mine, {}))[0].name).toBe("Hammer drill");
});

test("admin functions refuse normal users", async () => {
  const { t, lender, admin, toolId } = await setup();
  const userId = await t.run(async (ctx) => (await ctx.db.get(toolId))!.ownerId);
  await expect(lender.query(api.loans.all, {})).rejects.toThrow("Admins only");
  await expect(lender.query(api.automation.health, {})).rejects.toThrow("Admins only");
  await expect(lender.mutation(api.tools.adminRemove, { toolId })).rejects.toThrow("Admins only");
  await expect(lender.mutation(api.users.setTrustedLender, { userId, trusted: true })).rejects.toThrow("Admins only");
  await admin.mutation(api.users.setTrustedLender, { userId, trusted: true });
  expect((await admin.query(api.tools.list, {}))[0].lender.trusted).toBe(true);
  await admin.mutation(api.tools.adminRemove, { toolId });
  expect(await admin.query(api.tools.list, {})).toEqual([]);
});

test("each side of a loan has its own actions, and a stranger has none", async () => {
  const { lender, borrower, stranger, admin, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, { toolId, ...dates });
  for (const outsider of [stranger, borrower, admin]) {
    await expect(outsider.mutation(api.loans.approve, { loanId })).rejects.toThrow("not found");
    await expect(outsider.mutation(api.loans.decline, { loanId })).rejects.toThrow("not found");
  }
  await expect(lender.mutation(api.loans.cancel, { loanId })).rejects.toThrow("not found");
  await lender.mutation(api.loans.approve, { loanId });
  await expect(borrower.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("not found");
  await lender.mutation(api.loans.markReturned, { loanId });
  await expect(lender.mutation(api.loans.approve, { loanId })).rejects.toThrow("already returned");
  expect(await stranger.query(api.loans.myRequests, {})).toEqual([]);
  expect(await stranger.query(api.loans.incoming, {})).toEqual([]);
});

test("no signed-in view returns an email address", async () => {
  const { lender, borrower, admin, toolId } = await setup();
  await borrower.mutation(api.loans.request, { toolId, ...dates });
  const views = [
    await borrower.query(api.tools.list, {}), await borrower.query(api.loans.myRequests, {}),
    await lender.query(api.loans.incoming, {}), await admin.query(api.loans.all, {}),
  ];
  expect(JSON.stringify(views)).not.toContain("@");
});

test("dates are validated and double booking is refused", async () => {
  const { lender, borrower, stranger, toolId } = await setup();
  const ask = (who: typeof lender, startDate: string, endDate: string) =>
    who.mutation(api.loans.request, { toolId, startDate, endDate });
  await expect(ask(lender, "2026-03-12", "2026-03-14")).rejects.toThrow("your own tool");
  await expect(ask(borrower, "2026-03-09", "2026-03-14")).rejects.toThrow("past");
  await expect(ask(borrower, "2026-03-14", "2026-03-12")).rejects.toThrow("before");
  await expect(ask(borrower, "2026-02-31", "2026-03-12")).rejects.toThrow("valid");
  await expect(ask(borrower, "2026-03-12", "2026-05-12")).rejects.toThrow("30 days");

  const first = await ask(borrower, "2026-03-12", "2026-03-14");
  await ask(stranger, "2026-03-14", "2026-03-16");
  await ask(stranger, "2026-03-17", "2026-03-18");
  await lender.mutation(api.loans.approve, { loanId: first });
  // The overlapping request is declined, the other one still waits.
  expect((await stranger.query(api.loans.myRequests, {})).map((l) => l.status).sort()).toEqual(["declined", "pending"]);
  await expect(ask(stranger, "2026-03-13", "2026-03-13")).rejects.toThrow("already booked");
  await expect(lender.mutation(api.tools.remove, { toolId })).rejects.toThrow("approved loan");
});

test("role changes are not reachable from the client API", async () => {
  const { t } = await setup();
  await expect(t.mutation(internal.users.setRole, { email: "nobody@example.com", role: "admin" })).rejects.toThrow("found 0");
});
