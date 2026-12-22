"use client";

import { useMutation, useQuery } from "convex/react";
import { LoanList } from "@/components/loan-list";
import { ErrorText, useAction } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function Incoming() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const { busy, error, run } = useAction();
  return (
    <>
      <h1 className="text-2xl font-semibold">Incoming requests</h1>
      <ErrorText>{error}</ErrorText>
      <LoanList
        loans={loans}
        empty="No one has asked for your tools yet."
        who={(loan) => <>for {loan.borrowerName}</>}
        actions={(loan) =>
          loan.status === "pending" ? (
            <div className="flex gap-2">
              <button className="btn" disabled={busy} onClick={() => run(() => approve({ loanId: loan._id }))}>Approve</button>
              <button className="btn-quiet" disabled={busy} onClick={() => run(() => decline({ loanId: loan._id }))}>Decline</button>
            </div>
          ) : loan.status === "approved" && (
            <button className="btn-quiet" disabled={busy} onClick={() => run(() => markReturned({ loanId: loan._id }))}>Mark as returned</button>
          )
        }
      />
    </>
  );
}
