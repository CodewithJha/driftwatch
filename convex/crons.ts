import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("scan watched sites", { hours: 12 }, internal.scanActions.rescanCron, {});
crons.interval("sweep stalled work", { minutes: 15 }, internal.scanActions.sweepCron, {});

export default crons;
