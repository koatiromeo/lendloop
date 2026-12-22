import { availability, toDay, type DateRange } from "@/lib/domain";
import { Tag, formatDay } from "./ui";

export function AvailabilityTag({ booked }: { booked: DateRange[] }) {
  const a = availability(booked, toDay(Date.now()));
  if (a.state === "overdue") return <Tag tone="red">Not returned yet</Tag>;
  if (a.state === "on loan") return <Tag tone="amber">On loan until {formatDay(a.until)}</Tag>;
  return <Tag tone="green">{a.nextStart ? `Free until ${formatDay(a.nextStart)}` : "Available"}</Tag>;
}
