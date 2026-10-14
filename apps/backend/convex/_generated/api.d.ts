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
import type * as alltick from "../alltick.js";
import type * as billing from "../billing.js";
import type * as crons from "../crons.js";
import type * as feed from "../feed.js";
import type * as feedRunner from "../feedRunner.js";
import type * as http from "../http.js";
import type * as lib_alltick from "../lib/alltick.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_candles from "../lib/candles.js";
import type * as lib_config from "../lib/config.js";
import type * as lib_engine from "../lib/engine.js";
import type * as lib_market from "../lib/market.js";
import type * as lib_mock from "../lib/mock.js";
import type * as lib_shape from "../lib/shape.js";
import type * as market from "../market.js";
import type * as presence from "../presence.js";
import type * as trading from "../trading.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  alltick: typeof alltick;
  billing: typeof billing;
  crons: typeof crons;
  feed: typeof feed;
  feedRunner: typeof feedRunner;
  http: typeof http;
  "lib/alltick": typeof lib_alltick;
  "lib/auth": typeof lib_auth;
  "lib/billing": typeof lib_billing;
  "lib/candles": typeof lib_candles;
  "lib/config": typeof lib_config;
  "lib/engine": typeof lib_engine;
  "lib/market": typeof lib_market;
  "lib/mock": typeof lib_mock;
  "lib/shape": typeof lib_shape;
  market: typeof market;
  presence: typeof presence;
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

export declare const components: {};
