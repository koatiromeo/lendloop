"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { AvailabilityTag } from "@/components/availability-tag";
import { ToolForm } from "@/components/tool-form";
import { ErrorText, Loading, Notice, useAction } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function Listings() {
  const tools = useQuery(api.tools.mine);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">My listings</h1>
        {editing !== "new" && <button className="btn" onClick={() => setEditing("new")}>List a tool</button>}
      </div>
      {editing === "new" && (
        <div className="panel mt-4"><ToolForm submitLabel="List this tool" save={(v) => create(v)} close={() => setEditing(null)} /></div>
      )}
      <ErrorText>{error}</ErrorText>
      {!tools ? <Loading /> : tools.length === 0 ? (
        editing !== "new" && <Notice>You have not listed anything yet.</Notice>
      ) : (
        <ul className="mt-4 space-y-3">
          {tools.map((tool) => (
            <li key={tool._id} className="panel">
              {editing === tool._id ? (
                <ToolForm initial={tool} submitLabel="Save changes" save={(v) => update({ toolId: tool._id, ...v })} close={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold break-words">{tool.name}</h2>
                    <p className="mb-2 text-sm text-muted">{tool.category}, {tool.condition}</p>
                    <AvailabilityTag booked={tool.booked} />
                  </div>
                  <div className="flex gap-2">
                    {confirming === tool._id ? (
                      <>
                        <button className="btn-quiet text-rust" disabled={busy}
                          onClick={async () => { await run(() => remove({ toolId: tool._id })); setConfirming(null); }}>
                          Delete for good
                        </button>
                        <button className="btn-quiet" onClick={() => setConfirming(null)}>Keep it</button>
                      </>
                    ) : (
                      <>
                        <button className="btn-quiet" onClick={() => setEditing(tool._id)}>Edit</button>
                        <button className="btn-quiet" onClick={() => setConfirming(tool._id)}>Delete</button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
