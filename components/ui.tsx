"use client";

import { ConvexError } from "convex/values";
import { useState, type ReactNode } from "react";

export const Loading = () => <p className="py-6 text-sm text-muted" role="status">Loading…</p>;
export const Notice = ({ children }: { children: ReactNode }) => (
  <p className="mt-4 rounded-lg border border-dashed border-line p-6 text-sm text-muted">{children}</p>
);
export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="mt-2 text-sm text-rust">{children}</p> : null;

const tones = {
  green: "bg-leaf-soft text-leaf",
  amber: "bg-amber-soft text-ink",
  red: "bg-rust-soft text-rust",
  plain: "bg-paper text-muted",
};
export const Tag = ({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
);

export const Lender = ({ firstName, trusted }: { firstName: string; trusted: boolean }) => (
  <span>{firstName}{trusted && <> <Tag tone="green">Trusted Lender</Tag></>}</span>
);

/** Runs a mutation, keeps the button from firing twice, and turns a refusal into a message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const formatDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });

export function timeAgo(ms: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (minutes < 1) return "just now";
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), "hour");
  return format.format(-Math.round(minutes / 1440), "day");
}
