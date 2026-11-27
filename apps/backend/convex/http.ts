import { httpRouter } from "convex/server";

// No HTTP routes: payments are direct UPI and confirmed by an admin, so there are no gateway
// webhooks or checkout callbacks to receive.
const http = httpRouter();

export default http;
