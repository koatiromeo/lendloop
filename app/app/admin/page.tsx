"use client";

import { useMutation, useQuery } from "convex/react";
import { LoanList } from "@/components/loan-list";
import { ErrorText, Lender, Loading, Tag, timeAgo, useAction } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function Admin() {
  // The layout hides the tab from other users; the queries below refuse them anyway.
  const me = useQuery(api.users.me);
  if (!me) return <Loading />;
  if (me.role !== "admin") return <ErrorText>Admins only.</ErrorText>;
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <Automation />
      <Tools />
      <Loans />
    </div>
  );
}

const DAY_AND_MARGIN = 26 * 3_600_000;

function Automation() {
  const health = useQuery(api.automation.health);
  const retry = useMutation(api.notifications.adminRetry);
  const { busy, error, run } = useAction();
  if (!health) return <Loading />;
  const late = !health.lastRun || Date.now() - health.lastRun.at > DAY_AND_MARGIN;
  const problems = health.failedNotifications.length + health.failedReminders.length + health.errors.length;
  return (
    <section>
      <h2 className="text-lg font-semibold">Automation</h2>
      <p className="mt-2 text-sm">
        <Tag tone={late ? "red" : "green"}>{late ? "Reminder job is late" : "Reminder job on time"}</Tag>{" "}
        {health.lastRun ? `Last run ${timeAgo(health.lastRun.at)}, ${health.lastRun.claimed} reminder(s).` : "It has never run."}
      </p>
      <ErrorText>{error}</ErrorText>
      {problems === 0 ? <p className="mt-2 text-sm text-muted">No failure recorded.</p> : (
        <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
          {health.failedNotifications.map((n) => (
            <li key={n._id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>Notification {n.type.replaceAll("_", " ")}: {n.lastError}</span>
              <button className="btn-quiet" disabled={busy} onClick={() => run(() => retry({ eventId: n._id }))}>Send again</button>
            </li>
          ))}
          {health.failedReminders.map((r) => <li key={r._id} className="py-2">Reminder of {r.day}: {r.lastError}</li>)}
          {health.errors.map((e) => (
            <li key={e._id} className="py-2 break-words">{e.workflow}, node {e.node}: {e.message} <span className="text-muted">({timeAgo(e.at)})</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tools() {
  const tools = useQuery(api.tools.list, {});
  const remove = useMutation(api.tools.adminRemove);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2 className="text-lg font-semibold">Listings</h2>
      <ErrorText>{error}</ErrorText>
      <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
        {tools?.map((tool) => (
          <li key={tool._id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span className="min-w-0 break-words">{tool.name}, listed by <Lender {...tool.lender} /></span>
            <button className="btn-quiet" disabled={busy} onClick={() => run(() => remove({ toolId: tool._id }))}>Remove listing</button>
          </li>
        ))}
      </ul>
      {tools?.length === 0 && <p className="text-sm text-muted">No listing.</p>}
    </section>
  );
}

function Loans() {
  const loans = useQuery(api.loans.all);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2 className="text-lg font-semibold">All loans</h2>
      <ErrorText>{error}</ErrorText>
      <LoanList
        loans={loans}
        empty="No loan yet."
        who={(loan) => <><Lender {...loan.lender} /> to {loan.borrowerName}</>}
        actions={(loan) => (
          <button className="btn-quiet" disabled={busy}
            onClick={() => run(() => setTrusted({ userId: loan.lenderId, trusted: !loan.lender.trusted }))}>
            {loan.lender.trusted ? "Remove Trusted Lender" : "Mark lender as trusted"}
          </button>
        )}
      />
    </section>
  );
}
