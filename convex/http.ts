import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { verify } from "./lib/hmac";

const MAX_AGE = 5 * 60_000;
const MAX_BODY = 10_000;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Body = Record<string, unknown>;

/** Every route n8n calls goes through here: signature first, then age, then the handler. */
const signed = (handler: (ctx: ActionCtx, body: Body) => Promise<unknown>) =>
  httpAction(async (ctx, request) => {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json(413, { error: "too large" });
    const signature = request.headers.get("X-LendLoop-Signature") ?? "";
    if (!(await verify(env.N8N_TO_CONVEX_SECRET, raw, signature))) return json(401, { error: "unauthorized" });

    let body: Body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "invalid json" });
    }
    if (typeof body?.sentAt !== "number" || Math.abs(Date.now() - body.sentAt) > MAX_AGE) {
      return json(401, { error: "unauthorized" });
    }
    try {
      return json(200, await handler(ctx, body));
    } catch (e) {
      if (e instanceof BadRequest) return json(400, { error: e.message });
      throw e;
    }
  });

class BadRequest extends Error {}

function text(body: Body, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || value === "") throw new BadRequest(`${key} is required`);
  return value;
}

const http = httpRouter();

http.route({
  path: "/n8n/notifications/claim",
  method: "POST",
  handler: signed((ctx, body) =>
    ctx.runMutation(internal.notifications.claim, {
      eventId: text(body, "eventId"),
      executionId: text(body, "executionId"),
    }),
  ),
});

http.route({
  path: "/n8n/notifications/sent",
  method: "POST",
  handler: signed((ctx, body) => ctx.runMutation(internal.notifications.confirmSent, { eventId: text(body, "eventId") })),
});

http.route({
  path: "/n8n/overdue/claim",
  method: "POST",
  handler: signed((ctx, body) => ctx.runMutation(internal.reminders.claimOverdue, { runId: text(body, "executionId") })),
});

http.route({
  path: "/n8n/reminders/result",
  method: "POST",
  handler: signed((ctx, body) => {
    const status = text(body, "status");
    if (status !== "sent" && status !== "failed") throw new BadRequest("status is invalid");
    return ctx.runMutation(internal.reminders.recordResult, { reminderId: text(body, "reminderId"), status });
  }),
});

http.route({
  path: "/n8n/errors",
  method: "POST",
  handler: signed((ctx, body) =>
    ctx.runMutation(internal.automation.recordError, {
      executionId: text(body, "executionId"),
      workflow: text(body, "workflow"),
      node: text(body, "node"),
      message: text(body, "message"),
    }),
  ),
});

export default http;
