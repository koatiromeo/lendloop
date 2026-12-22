"use client";

import { useMutation, useQuery } from "convex/react";
import { LoanList } from "@/components/loan-list";
import { ErrorText, Lender, useAction } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function Requests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const { busy, error, run } = useAction();
  return (
    <>
      <h1 className="text-2xl font-semibold">My requests</h1>
      <ErrorText>{error}</ErrorText>
      <LoanList
        loans={loans}
        empty="You have not asked for a tool yet. Browse to find one."
        who={(loan) => <>from <Lender {...loan.lender} /></>}
        actions={(loan) => loan.status === "pending" && (
          <button className="btn-quiet" disabled={busy} onClick={() => run(() => cancel({ loanId: loan._id }))}>Cancel request</button>
        )}
      />
    </>
  );
}
