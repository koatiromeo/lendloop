// Pure rules shared by the Convex functions and the UI. Dates are "YYYY-MM-DD" strings in UTC,
// so comparing them as strings is comparing them in time.

export const CATEGORIES = ["power tools", "hand tools", "garden", "kitchen", "camping", "other"] as const;
export const CONDITIONS = ["like new", "good", "fair", "well used"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];

export const MAX_LOAN_DAYS = 30;
const DAY_MS = 86_400_000;

export type DateRange = { startDate: string; endDate: string };

export const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && toDay(ms) === value;
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Returns a message for the user, or null when the range is acceptable. */
export function rangeError({ startDate, endDate }: DateRange, today: string): string | null {
  if (!isDay(startDate) || !isDay(endDate)) return "Pick a valid start and end date.";
  if (startDate < today) return "The start date is in the past.";
  if (endDate < startDate) return "The end date is before the start date.";
  if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) return `A loan lasts ${MAX_LOAN_DAYS} days at most.`;
  return null;
}

/** An approved loan that was not returned keeps the tool busy until today, even past its end date. */
export function blocks(approved: DateRange, wanted: DateRange, today: string): boolean {
  const busyUntil = approved.endDate < today ? today : approved.endDate;
  return approved.startDate <= wanted.endDate && wanted.startDate <= busyUntil;
}

export type Availability =
  | { state: "available"; nextStart?: string }
  | { state: "on loan"; until: string }
  | { state: "overdue" };

export function availability(approved: DateRange[], today: string): Availability {
  const started = approved.filter((l) => l.startDate <= today);
  if (started.some((l) => l.endDate < today)) return { state: "overdue" };
  if (started[0]) return { state: "on loan", until: started[0].endDate };
  const nextStart = approved.map((l) => l.startDate).sort()[0];
  return nextStart ? { state: "available", nextStart } : { state: "available" };
}
