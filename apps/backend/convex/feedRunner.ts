"use node";

import WebSocket from "ws";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { CMD, codesFor, depthToTick, type DepthTick } from "./lib/alltick";
import { marketConfig } from "./lib/config";
import type { RawTick } from "./lib/mock";

/** Hand off to a fresh runner well before the 10-minute Node action limit. */
const HANDOFF_AFTER_MS = 8.5 * 60_000;
/** AllTick wants ≥ 3 s between requests on one connection. */
const SUBSCRIBE_GAP_MS = 3_000;

/** With no new prices, check in this often: keeps the runner alive and picks up newly viewed symbols. */
const QUIET_CHECK_MS = 1_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Holds the single AllTick WebSocket (the free plan allows one) while users are active, and feeds
 * batched ticks into `feed.ingest` about once a second. Stops when nobody is watching.
 */
export const run = internalAction({
  args: { runnerId: v.string() },
  returns: v.null(),
  handler: async (ctx, { runnerId }) => {
    const cfg = marketConfig();
    if (cfg.provider !== "alltick") {
      await ctx.runMutation(internal.feed.finish, { runnerId, handoff: false });
      return null;
    }

    const started = Date.now();
    const latest = new Map<string, RawTick>();
    let ws: WebSocket | null = null;
    let connected = false;
    let stopped = false;
    let desired: string[] = [];
    let subscribed = "";
    let lastSubscribeAt = 0;
    let backoff = 1000;
    let seq = 1;

    const send = (cmd: number, data: object) => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ cmd_id: cmd, seq_id: seq++, trace: crypto.randomUUID(), data }));
      }
    };

    const subscribe = () => {
      const codes = codesFor(desired);
      const key = codes.join(",");
      if (!connected || key === subscribed || Date.now() - lastSubscribeAt < SUBSCRIBE_GAP_MS) return;
      lastSubscribeAt = Date.now();
      subscribed = key;
      send(CMD.depthSubscribe, { symbol_list: codes.map((code) => ({ code, depth_level: 1 })) });
    };

    const connect = () => {
      if (stopped) return;
      const sock = new WebSocket(`${cfg.wsUrl}?token=${encodeURIComponent(cfg.token)}`);
      ws = sock;
      sock.on("open", () => {
        connected = true;
        backoff = 1000;
        subscribed = "";
        subscribe();
      });
      sock.on("message", (raw) => {
        let msg: { cmd_id?: number; ret?: number; msg?: string; data?: DepthTick };
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.cmd_id === CMD.depthPush && msg.data) {
          const tick = depthToTick(msg.data);
          if (tick) latest.set(tick.symbol, tick);
        } else if (msg.cmd_id === CMD.depthSubscribeAck && msg.ret !== 200) {
          console.warn(`AllTick subscribe rejected: ${msg.ret} ${msg.msg}`);
          subscribed = "";
        }
      });
      const down = (why: string) => {
        if (ws !== sock) return;
        ws = null;
        connected = false;
        if (stopped) return;
        console.warn(`AllTick websocket down (${why}); retrying in ${backoff} ms`);
        setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 15_000);
      };
      sock.on("close", (code) => down(`close ${code}`));
      sock.on("error", (err) => down(err.message));
    };

    const heartbeat = setInterval(() => send(CMD.heartbeat, {}), 10_000);
    let handoff = false;
    try {
      // First cycle with no ticks just learns which symbols to stream.
      desired = (await ctx.runMutation(internal.feed.ingest, { runnerId, ticks: [], connected: false })).live;
      connect();
      let sentAt = Date.now();
      let sentConnected = false;
      for (;;) {
        await sleep(cfg.ingestMs);
        if (latest.size === 0 && connected === sentConnected && Date.now() - sentAt < QUIET_CHECK_MS) continue;
        sentAt = Date.now();
        sentConnected = connected;
        const ticks = [...latest.values()];
        latest.clear();
        const res = await ctx.runMutation(internal.feed.ingest, { runnerId, ticks, connected });
        if (!res.keep) break;
        desired = res.live;
        subscribe();
        if (Date.now() - started > HANDOFF_AFTER_MS) {
          handoff = true;
          break;
        }
      }
    } finally {
      stopped = true;
      clearInterval(heartbeat);
      // Assigned inside callbacks, so TypeScript's narrowing can't see it here.
      (ws as WebSocket | null)?.close();
      await ctx.runMutation(internal.feed.finish, { runnerId, handoff });
    }
    return null;
  },
});
