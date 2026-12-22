"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Loading, Notice } from "./ui";

export function PublicTools() {
  const tools = useQuery(api.tools.listPublic);
  if (!tools) return <Loading />;
  if (tools.length === 0) return <Notice>No tool is available right now. Sign in to list the first one.</Notice>;
  return (
    <ul className="mt-4 grid gap-x-8 border-t border-line sm:grid-cols-2">
      {tools.map((tool, i) => (
        <li key={i} className="flex items-baseline justify-between gap-4 border-b border-line py-3">
          <span className="min-w-0 font-medium break-words">{tool.name}</span>
          <span className="shrink-0 text-sm text-muted">{tool.category}</span>
        </li>
      ))}
    </ul>
  );
}
