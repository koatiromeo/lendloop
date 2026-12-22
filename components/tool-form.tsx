"use client";

import { useState, type FormEvent } from "react";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@/lib/domain";
import { ErrorText, useAction } from "./ui";

type Values = { name: string; category: Category; condition: Condition; description: string };
const empty: Values = { name: "", category: "power tools", condition: "good", description: "" };

export function ToolForm({ initial = empty, submitLabel, save, close }: {
  initial?: Values; submitLabel: string; save: (values: Values) => Promise<unknown>; close: () => void;
}) {
  // Picks the four fields: `initial` may be a whole tool, and Convex refuses unknown arguments.
  const [values, setValues] = useState<Values>({
    name: initial.name, category: initial.category, condition: initial.condition, description: initial.description,
  });
  const { busy, error, run } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => save(values))) close();
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <label className="sm:col-span-2"><span className="label">Name</span>
        <input className="field" required minLength={2} maxLength={80} value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })} />
      </label>
      <label><span className="label">Category</span>
        <select className="field" value={values.category} onChange={(e) => setValues({ ...values, category: e.target.value as Category })}>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label><span className="label">Condition</span>
        <select className="field" value={values.condition} onChange={(e) => setValues({ ...values, condition: e.target.value as Condition })}>
          {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label className="sm:col-span-2"><span className="label">Short description (optional)</span>
        <textarea className="field" rows={3} maxLength={500} value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })} />
      </label>
      <div className="sm:col-span-2">
        <div className="flex gap-2">
          <button className="btn" disabled={busy}>{submitLabel}</button>
          <button type="button" className="btn-quiet" onClick={close}>Cancel</button>
        </div>
        <ErrorText>{error}</ErrorText>
      </div>
    </form>
  );
}
