"use client";

import type { ReactNode } from "react";
import type { LoanView } from "@/convex/loans";
import { toDay } from "@/lib/domain";
import { Loading, Notice, Tag, formatDay, timeAgo } from "./ui";

const labels: Record<string, string> = {
  request_created: "Request notice",
  request_approved: "Approval notice",
  request_declined: "Decline notice",
  request_cancelled: "Cancellation notice",
  loan_returned: "Return notice",
  reminder: "Reminder",
};
const states: Record<string, string> = { sent: "sent", failed: "failed" };

export function LoanList({ loans, empty, who, actions }: {
  loans: LoanView[] | undefined; empty: string; who: (loan: LoanView) => ReactNode; actions?: (loan: LoanView) => ReactNode;
}) {
  if (!loans) return <Loading />;
  if (loans.length === 0) return <Notice>{empty}</Notice>;
  return (
    <ul className="mt-4 space-y-3">
      {loans.map((loan) => (
        <li key={loan._id} className="panel flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold break-words">{loan.toolName}</h2>
              <LoanTag loan={loan} />
            </div>
            <p className="mt-1 text-sm text-muted">
              {formatDay(loan.startDate)} to {formatDay(loan.endDate)}, {who(loan)}
            </p>
            {loan.activity.length > 0 && (
              <ul className="mt-2 text-xs text-muted" aria-label="Automation activity">
                {loan.activity.map((a, i) => (
                  <li key={i}>{labels[a.kind]} {states[a.status] ?? "on its way"}, {timeAgo(a.at)}</li>
                ))}
              </ul>
            )}
          </div>
          {actions?.(loan)}
        </li>
      ))}
    </ul>
  );
}

function LoanTag({ loan }: { loan: LoanView }) {
  if (loan.status === "pending") return <Tag tone="amber">Waiting for an answer</Tag>;
  if (loan.status === "approved") {
    return loan.endDate < toDay(Date.now()) ? <Tag tone="red">Overdue</Tag> : <Tag tone="green">Approved</Tag>;
  }
  return <Tag tone="plain">{loan.status[0].toUpperCase() + loan.status.slice(1)}</Tag>;
}
