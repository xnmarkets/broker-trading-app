import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire pending orders", { minutes: 1 }, internal.trading.expire, {});
crons.interval("expire unpaid UPI orders", { hours: 1 }, internal.billing.expireUpi, {});
crons.interval("prune old presence rows", { hours: 24 }, internal.presence.prune, {});
// Admin dashboard roll-up: today every 15 minutes; yesterday finalised at 00:05 IST (18:35 UTC).
crons.interval("roll up today's stats", { minutes: 15 }, internal.admin.stats.rollupToday, {});
crons.daily("finalise yesterday's stats", { hourUTC: 18, minuteUTC: 35 }, internal.admin.stats.rollupYesterday, {});

export default crons;
