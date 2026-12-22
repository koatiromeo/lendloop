import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("redeliver stuck notifications", { minutes: 5 }, internal.notifications.sweep, {});
export default crons;
