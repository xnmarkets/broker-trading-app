import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

// Rate limits on sensitive admin actions (per admin) and on the app's ticket creation (per account).
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  refund: { kind: "token bucket", rate: 20, period: HOUR, capacity: 5 },
  broadcast: { kind: "token bucket", rate: 10, period: HOUR, capacity: 3 },
  balanceAdjust: { kind: "token bucket", rate: 60, period: HOUR, capacity: 10 },
  export: { kind: "token bucket", rate: 30, period: HOUR, capacity: 5 },
  revealPhone: { kind: "token bucket", rate: 120, period: HOUR, capacity: 20 },
  ticketCreate: { kind: "token bucket", rate: 5, period: HOUR, capacity: 3 },
  ticketMessage: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
  kycUpload: { kind: "token bucket", rate: 30, period: HOUR, capacity: 12 },
  kycSubmit: { kind: "token bucket", rate: 5, period: HOUR, capacity: 3 },
  upiProof: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
  invite: { kind: "token bucket", rate: 20, period: HOUR, capacity: 5 },
  erase: { kind: "fixed window", rate: 10, period: HOUR },
  outage: { kind: "fixed window", rate: 5, period: 10 * MINUTE },
});
