/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as admin_admins from "../admin/admins.js";
import type * as admin_audit from "../admin/audit.js";
import type * as admin_bootstrap from "../admin/bootstrap.js";
import type * as admin_clerk from "../admin/clerk.js";
import type * as admin_content from "../admin/content.js";
import type * as admin_dashboard from "../admin/dashboard.js";
import type * as admin_exports from "../admin/exports.js";
import type * as admin_kyc from "../admin/kyc.js";
import type * as admin_lib from "../admin/lib.js";
import type * as admin_limits from "../admin/limits.js";
import type * as admin_live from "../admin/live.js";
import type * as admin_markets from "../admin/markets.js";
import type * as admin_me from "../admin/me.js";
import type * as admin_messages from "../admin/messages.js";
import type * as admin_migrations from "../admin/migrations.js";
import type * as admin_payments from "../admin/payments.js";
import type * as admin_permissions from "../admin/permissions.js";
import type * as admin_plans from "../admin/plans.js";
import type * as admin_positions from "../admin/positions.js";
import type * as admin_presence from "../admin/presence.js";
import type * as admin_search from "../admin/search.js";
import type * as admin_seed from "../admin/seed.js";
import type * as admin_shape from "../admin/shape.js";
import type * as admin_spreads from "../admin/spreads.js";
import type * as admin_stats from "../admin/stats.js";
import type * as admin_support from "../admin/support.js";
import type * as admin_trading from "../admin/trading.js";
import type * as admin_users from "../admin/users.js";
import type * as admin_wipe from "../admin/wipe.js";
import type * as admin_withdrawals from "../admin/withdrawals.js";
import type * as alltick from "../alltick.js";
import type * as billing from "../billing.js";
import type * as config from "../config.js";
import type * as crons from "../crons.js";
import type * as emails from "../emails.js";
import type * as feed from "../feed.js";
import type * as feedRunner from "../feedRunner.js";
import type * as http from "../http.js";
import type * as kyc from "../kyc.js";
import type * as legal from "../legal.js";
import type * as lib_aggregates from "../lib/aggregates.js";
import type * as lib_alltick from "../lib/alltick.js";
import type * as lib_appConfig from "../lib/appConfig.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_boardCodec from "../lib/boardCodec.js";
import type * as lib_candles from "../lib/candles.js";
import type * as lib_clerkJwt from "../lib/clerkJwt.js";
import type * as lib_clientLimits from "../lib/clientLimits.js";
import type * as lib_config from "../lib/config.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_engine from "../lib/engine.js";
import type * as lib_ids from "../lib/ids.js";
import type * as lib_kyc from "../lib/kyc.js";
import type * as lib_legal from "../lib/legal.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_market from "../lib/market.js";
import type * as lib_mock from "../lib/mock.js";
import type * as lib_owner from "../lib/owner.js";
import type * as lib_plans from "../lib/plans.js";
import type * as lib_refunds from "../lib/refunds.js";
import type * as lib_shape from "../lib/shape.js";
import type * as lib_spreads from "../lib/spreads.js";
import type * as lib_upi from "../lib/upi.js";
import type * as lib_withdrawRoutes from "../lib/withdrawRoutes.js";
import type * as market from "../market.js";
import type * as payouts from "../payouts.js";
import type * as presence from "../presence.js";
import type * as stepUp from "../stepUp.js";
import type * as support from "../support.js";
import type * as trading from "../trading.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  "admin/admins": typeof admin_admins;
  "admin/audit": typeof admin_audit;
  "admin/bootstrap": typeof admin_bootstrap;
  "admin/clerk": typeof admin_clerk;
  "admin/content": typeof admin_content;
  "admin/dashboard": typeof admin_dashboard;
  "admin/exports": typeof admin_exports;
  "admin/kyc": typeof admin_kyc;
  "admin/lib": typeof admin_lib;
  "admin/limits": typeof admin_limits;
  "admin/live": typeof admin_live;
  "admin/markets": typeof admin_markets;
  "admin/me": typeof admin_me;
  "admin/messages": typeof admin_messages;
  "admin/migrations": typeof admin_migrations;
  "admin/payments": typeof admin_payments;
  "admin/permissions": typeof admin_permissions;
  "admin/plans": typeof admin_plans;
  "admin/positions": typeof admin_positions;
  "admin/presence": typeof admin_presence;
  "admin/search": typeof admin_search;
  "admin/seed": typeof admin_seed;
  "admin/shape": typeof admin_shape;
  "admin/spreads": typeof admin_spreads;
  "admin/stats": typeof admin_stats;
  "admin/support": typeof admin_support;
  "admin/trading": typeof admin_trading;
  "admin/users": typeof admin_users;
  "admin/wipe": typeof admin_wipe;
  "admin/withdrawals": typeof admin_withdrawals;
  alltick: typeof alltick;
  billing: typeof billing;
  config: typeof config;
  crons: typeof crons;
  emails: typeof emails;
  feed: typeof feed;
  feedRunner: typeof feedRunner;
  http: typeof http;
  kyc: typeof kyc;
  legal: typeof legal;
  "lib/aggregates": typeof lib_aggregates;
  "lib/alltick": typeof lib_alltick;
  "lib/appConfig": typeof lib_appConfig;
  "lib/auth": typeof lib_auth;
  "lib/billing": typeof lib_billing;
  "lib/boardCodec": typeof lib_boardCodec;
  "lib/candles": typeof lib_candles;
  "lib/clerkJwt": typeof lib_clerkJwt;
  "lib/clientLimits": typeof lib_clientLimits;
  "lib/config": typeof lib_config;
  "lib/email": typeof lib_email;
  "lib/engine": typeof lib_engine;
  "lib/ids": typeof lib_ids;
  "lib/kyc": typeof lib_kyc;
  "lib/legal": typeof lib_legal;
  "lib/limits": typeof lib_limits;
  "lib/market": typeof lib_market;
  "lib/mock": typeof lib_mock;
  "lib/owner": typeof lib_owner;
  "lib/plans": typeof lib_plans;
  "lib/refunds": typeof lib_refunds;
  "lib/shape": typeof lib_shape;
  "lib/spreads": typeof lib_spreads;
  "lib/upi": typeof lib_upi;
  "lib/withdrawRoutes": typeof lib_withdrawRoutes;
  market: typeof market;
  payouts: typeof payouts;
  presence: typeof presence;
  stepUp: typeof stepUp;
  support: typeof support;
  trading: typeof trading;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  usersByCreated: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"usersByCreated">;
  usersByStatus: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"usersByStatus">;
  usersByProUntil: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"usersByProUntil">;
  usersByFirstPaid: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"usersByFirstPaid">;
  paidPayments: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"paidPayments">;
  processedRefunds: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"processedRefunds">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
