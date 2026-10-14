import { ConvexError } from "convex/values";

/** A human message for any error from Convex: what happened, never a stack trace. */
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError) {
    const data = e.data as { message?: string; kind?: string; retryAfter?: number } | string;
    if (typeof data === "string") return data;
    if (data?.kind === "RateLimited") return `Too many of these in a short time. Try again in ${Math.ceil((data.retryAfter ?? 60_000) / 1000)} s.`;
    if (data?.message) return data.message;
  }
  const msg = (e as Error)?.message ?? String(e);
  const m = msg.match(/"message":"([^"]+)"/);
  if (m) return m[1]!;
  if (/Uncaught ConvexError: (.*)/.test(msg)) return msg.match(/Uncaught ConvexError: (.*)/)![1]!.split("\n")[0]!;
  if (/network|failed to fetch/i.test(msg)) return "Couldn't reach the server. Check your connection and try again.";
  // Errors raised in the browser carry a message written for people; server errors don't.
  if (!msg.startsWith("[CONVEX") && !/Server Error|Request ID/.test(msg)) return msg;
  return "Something went wrong. Try again, and if it keeps happening, check the Convex logs.";
}
