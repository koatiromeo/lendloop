import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { verify } from "../convex/lib/hmac";
import { setup } from "./setup";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const dates = { startDate: "2026-03-10", endDate: "2026-03-12" };
const events = (s: Awaited<ReturnType<typeof setup>>) => s.t.run((ctx) => ctx.db.query("notifications").collect());

async function overdueLoan() {
  const s = await setup();
  const loanId = await s.borrower.mutation(api.loans.request, { toolId: s.toolId, ...dates });
  await s.lender.mutation(api.loans.approve, { loanId });
  await s.flush();
  vi.setSystemTime(Date.parse("2026-03-15T09:00:00Z"));
  return { ...s, loanId };
}

test("a request sends a signed webhook with the needed fields only", async () => {
  const s = await setup();
  await s.borrower.mutation(api.loans.request, { toolId: s.toolId, ...dates });
  await s.flush();
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("https://n8n.test/webhook");
  expect(await verify("test-outgoing", init.body, init.headers["X-LendLoop-Signature"])).toBe(true);
  const body = JSON.parse(init.body);
  expect(Object.keys(body).sort()).toEqual(["endDate", "eventId", "recipient", "sentAt", "startDate", "toolName", "type"]);
  expect(body.recipient).toEqual({ firstName: "Lena", email: "lena@example.com" });
  expect(init.body).not.toContain("Bob");
});

test("delivery retries, then ends as a visible failure an admin can retry", async () => {
  const s = await setup();
  fetchMock.mockImplementation(async () => new Response("down", { status: 503 }));
  await s.borrower.mutation(api.loans.request, { toolId: s.toolId, ...dates });
  await s.flush();
  expect(fetchMock).toHaveBeenCalledTimes(5);
  const { failedNotifications } = await s.admin.query(api.automation.health, {});
  expect(failedNotifications).toMatchObject([{ attempts: 5, lastError: "n8n answered 503" }]);

  fetchMock.mockImplementation(async () => new Response("ok"));
  await s.admin.mutation(api.notifications.adminRetry, { eventId: failedNotifications[0]._id });
  await s.flush();
  expect((await events(s))[0].status).toBe("accepted");
});

test("an event n8n accepted but never confirmed is delivered again", async () => {
  const s = await setup();
  await s.borrower.mutation(api.loans.request, { toolId: s.toolId, ...dates });
  await s.flush();
  await s.t.mutation(internal.notifications.sweep, {});
  await s.flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 20 * 60_000);
  await s.t.mutation(internal.notifications.sweep, {});
  await s.flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("a notification is claimed by one execution and confirmed once", async () => {
  const s = await setup();
  await s.borrower.mutation(api.loans.request, { toolId: s.toolId, ...dates });
  await s.flush();
  const eventId = (await events(s))[0]._id;
  const claim = async (executionId: string) =>
    (await (await s.fromN8n("/n8n/notifications/claim", { eventId, executionId })).json()).claimed;
  expect(await claim("1")).toBe(true);
  expect(await claim("1")).toBe(true);
  expect(await claim("2")).toBe(false);
  await s.fromN8n("/n8n/notifications/sent", { eventId });
  const { sentAt } = (await events(s))[0];
  vi.setSystemTime(Date.now() + 60_000);
  await s.fromN8n("/n8n/notifications/sent", { eventId });
  expect((await events(s))[0]).toMatchObject({ status: "sent", sentAt });
  expect(await claim("1")).toBe(false);
});

test("endpoints refuse a bad signature, a stale request and bad input", async () => {
  const s = await setup();
  const path = "/n8n/overdue/claim";
  expect((await s.t.fetch(path, { method: "POST", body: "{}" })).status).toBe(401);
  expect((await s.fromN8n(path, { executionId: "1" }, { secret: "test-outgoing" })).status).toBe(401);
  expect((await s.fromN8n(path, { executionId: "1" }, { sentAt: Date.now() - 6 * 60_000 })).status).toBe(401);
  expect((await s.fromN8n(path, {})).status).toBe(400);
  expect((await s.fromN8n("/n8n/reminders/result", { reminderId: "x", status: "maybe" })).status).toBe(400);
  expect((await s.fromN8n(path, { executionId: "1" })).status).toBe(200);
});

test("one reminder per loan and per day, whatever the retries", async () => {
  const s = await overdueLoan();
  const run = async (executionId: string) =>
    (await (await s.fromN8n("/n8n/overdue/claim", { executionId })).json()).reminders;
  const [first] = await run("1");
  expect(first).toMatchObject({ toolName: "Drill", dueDate: "2026-03-12", daysOverdue: 3, borrower: { firstName: "Bob" } });
  expect((await run("1"))[0].reminderId).toBe(first.reminderId);
  expect(await run("2")).toEqual([]);

  for (let i = 0; i < 2; i++) await s.fromN8n("/n8n/reminders/result", { reminderId: first.reminderId, status: "sent" });
  // A late failure report does not erase a reminder that went out.
  await s.fromN8n("/n8n/reminders/result", { reminderId: first.reminderId, status: "failed" });
  expect(await run("3")).toEqual([]);
  const rows = await s.t.run((ctx) => ctx.db.query("reminders").collect());
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("sent");
  expect((await s.borrower.query(api.loans.myRequests, {}))[0].activity[0]).toMatchObject({ kind: "reminder", status: "sent" });

  vi.setSystemTime(Date.now() + 86_400_000);
  expect(await run("4")).toHaveLength(1);
});

test("a failed reminder can be picked up by a later run the same day", async () => {
  const s = await overdueLoan();
  const run = async (executionId: string) =>
    (await (await s.fromN8n("/n8n/overdue/claim", { executionId })).json()).reminders;
  const [first] = await run("1");
  await s.fromN8n("/n8n/reminders/result", { reminderId: first.reminderId, status: "failed" });
  expect((await s.admin.query(api.automation.health, {})).failedReminders).toHaveLength(1);
  expect(await run("2")).toHaveLength(1);
});

test("a returned loan gets no reminder", async () => {
  const s = await overdueLoan();
  await s.lender.mutation(api.loans.markReturned, { loanId: s.loanId });
  expect((await (await s.fromN8n("/n8n/overdue/claim", { executionId: "1" })).json()).reminders).toEqual([]);
});
