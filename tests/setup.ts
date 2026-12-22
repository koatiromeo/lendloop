import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { sign } from "../convex/lib/hmac";
import schema from "../convex/schema";

export const modules = import.meta.glob("../convex/**/*.ts");
export const NOW = Date.parse("2026-03-10T12:00:00Z");
export const drill = { name: "Drill", category: "power tools", condition: "good", description: "18V" } as const;

export async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  const join = async (name: string) => {
    const user = t.withIdentity({ name, subject: name, email: `${name.toLowerCase()}@example.com` });
    await user.mutation(api.users.ensure, {});
    return user;
  };
  const [lender, borrower, stranger, admin] = await Promise.all(["Lena", "Bob", "Sam", "Ada"].map(join));
  await t.mutation(internal.users.setRole, { email: "ada@example.com", role: "admin" });
  const toolId = await lender.mutation(api.tools.create, drill);
  const flush = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const fromN8n = async (path: string, payload: object, options: { secret?: string; sentAt?: number } = {}) => {
    const body = JSON.stringify({ sentAt: options.sentAt ?? Date.now(), ...payload });
    return await t.fetch(path, {
      method: "POST",
      headers: { "X-LendLoop-Signature": await sign(options.secret ?? "test-incoming", body) },
      body,
    });
  };
  return { t, lender, borrower, stranger, admin, toolId, flush, fromN8n };
}
