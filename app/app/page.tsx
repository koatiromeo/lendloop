"use client";

import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Lender, Loading, Notice, ErrorText, Tag, formatDay, useAction } from "@/components/ui";
import { AvailabilityTag } from "@/components/availability-tag";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORIES, rangeError, toDay, type Category } from "@/lib/domain";

export default function Browse() {
  const [category, setCategory] = useState<Category | "">("");
  const [asking, setAsking] = useState<Id<"tools"> | null>(null);
  const tools = useQuery(api.tools.list, category ? { category } : {});

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Tools nearby</h1>
        <label className="text-sm">
          <span className="label">Category</span>
          <select className="field" value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      {!tools ? <Loading /> : tools.length === 0 ? (
        <Notice>No tool in this category yet.</Notice>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool._id} className="panel flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 font-semibold break-words">{tool.name}</h2>
                <AvailabilityTag booked={tool.booked} />
              </div>
              <p className="text-sm text-muted">{tool.category}, {tool.condition}</p>
              {tool.description && <p className="text-sm break-words">{tool.description}</p>}
              {tool.booked.length > 0 && (
                <p className="text-sm text-muted">
                  Booked: {tool.booked.map((b) => `${formatDay(b.startDate)} to ${formatDay(b.endDate)}`).join(", ")}
                </p>
              )}
              <div className="mt-auto flex min-h-10 items-center justify-between gap-3 text-sm">
                <Lender {...tool.lender} />
                {tool.mine ? <Tag tone="plain">Your tool</Tag> : asking !== tool._id && (
                  <button className="btn-quiet" onClick={() => setAsking(tool._id)}>Request to borrow</button>
                )}
              </div>
              {asking === tool._id && <RequestForm toolId={tool._id} close={() => setAsking(null)} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RequestForm({ toolId, close }: { toolId: Id<"tools">; close: () => void }) {
  const today = toDay(Date.now());
  const [range, setRange] = useState({ startDate: today, endDate: today });
  const [sent, setSent] = useState(false);
  const request = useMutation(api.loans.request);
  const { busy, error, run } = useAction();
  const invalid = rangeError(range, today);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => request({ toolId, ...range }))) setSent(true);
  };
  if (sent) return <p role="status" className="text-sm text-leaf">Request sent. Follow it in My requests.</p>;
  return (
    <form onSubmit={submit} className="border-t border-line pt-3">
      <div className="grid grid-cols-2 gap-3">
        <label><span className="label">From</span>
          <input type="date" required min={today} className="field" value={range.startDate}
            onChange={(e) => setRange({ ...range, startDate: e.target.value })} />
        </label>
        <label><span className="label">To</span>
          <input type="date" required min={range.startDate} className="field" value={range.endDate}
            onChange={(e) => setRange({ ...range, endDate: e.target.value })} />
        </label>
      </div>
      <ErrorText>{error ?? invalid}</ErrorText>
      <div className="mt-3 flex gap-2">
        <button className="btn" disabled={busy || !!invalid}>Send request</button>
        <button type="button" className="btn-quiet" onClick={close}>Close</button>
      </div>
    </form>
  );
}
