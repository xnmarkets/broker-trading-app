import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire pending orders", { minutes: 1 }, internal.trading.expire, {});
crons.interval("prune old presence rows", { hours: 24 }, internal.presence.prune, {});

export default crons;
