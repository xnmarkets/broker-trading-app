import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { confirmPayment } from "./billing";
import { billingConfig, hmacSha256Hex, safeEqual } from "./lib/billing";
import { processEvent, type WebhookEvent } from "./webhooks";

const http = httpRouter();

/**
 * Razorpay webhook (Dashboard → Webhooks → <site URL>/razorpay/webhook; events payment.captured,
 * order.paid, payment.failed, refund.processed, refund.failed). Every event is logged first, valid
 * or not. Off until RAZORPAY_WEBHOOK_SECRET is set.
 */
http.route({
  path: "/razorpay/webhook",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const { webhookSecret } = billingConfig();
    const body = await req.text();
    let event: WebhookEvent = {};
    let json = true;
    try {
      event = JSON.parse(body) as WebhookEvent;
    } catch {
      json = false;
    }
    const name = typeof event.event === "string" ? event.event : "unknown";
    if (!webhookSecret) {
      await ctx.runMutation(internal.webhooks.log, { event: name, signatureValid: false, payload: body, result: "rejected: webhook secret not set" });
      return new Response("Webhook not configured", { status: 503 });
    }
    const signature = req.headers.get("x-razorpay-signature") ?? "";
    const valid = safeEqual(await hmacSha256Hex(webhookSecret, body), signature);
    const id = await ctx.runMutation(internal.webhooks.log, {
      event: name,
      signatureValid: valid,
      payload: body,
      result: valid ? "received" : "rejected: invalid signature",
    });
    if (!valid) return new Response("Invalid signature", { status: 400 });
    if (!json) {
      await ctx.runMutation(internal.webhooks.setResult, { id, result: "rejected: invalid JSON" });
      return new Response("Invalid JSON", { status: 400 });
    }
    let result: string;
    try {
      result = await processEvent(ctx, event);
    } catch (e) {
      result = `error: ${(e as Error).message}`.slice(0, 300);
    }
    await ctx.runMutation(internal.webhooks.setResult, { id, result });
    // 200 for everything else too, so Razorpay doesn't retry events we don't use.
    return new Response(null, { status: 200 });
  }),
});

/**
 * Checkout redirect mode posts the result here as a form. We verify it, then send the browser to
 * /razorpay/done, which the app's checkout screen watches for.
 */
http.route({
  path: "/razorpay/callback",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const form = new URLSearchParams(await req.text());
    const orderId = form.get("razorpay_order_id");
    const paymentId = form.get("razorpay_payment_id");
    const signature = form.get("razorpay_signature");
    const done = new URL(`${env.CONVEX_SITE_URL}/razorpay/done`);
    if (orderId && paymentId && signature) {
      const res = await confirmPayment(ctx, { orderId, paymentId, signature });
      done.searchParams.set("status", res.ok ? "paid" : "pending");
      if (!res.ok) done.searchParams.set("message", res.message);
    } else {
      done.searchParams.set("status", "failed");
      done.searchParams.set("message", form.get("error[description]") ?? "The payment didn’t go through.");
    }
    return new Response(null, { status: 303, headers: { Location: done.toString() } });
  }),
});

/** Landing page after the callback. The app closes its checkout before this loads; browsers see it. */
http.route({
  path: "/razorpay/done",
  method: "GET",
  handler: httpAction(async (_ctx, req) => {
    const status = new URL(req.url).searchParams.get("status");
    const title = status === "paid" ? "Payment received" : status === "pending" ? "Payment processing" : "Payment didn’t go through";
    const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#06080B;color:#EDF0F5;font:16px system-ui,sans-serif;text-align:center">
<div><h1 style="font-size:22px;margin:0 0 8px">${title}</h1><p style="color:#A2ABB9;margin:0">You can return to XN Markets.</p></div></body>`;
    return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }),
});

export default http;
