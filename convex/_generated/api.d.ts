/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as budget from "../budget.js";
import type * as changes from "../changes.js";
import type * as composioClient from "../composioClient.js";
import type * as crons from "../crons.js";
import type * as discoveryActions from "../discoveryActions.js";
import type * as extractActions from "../extractActions.js";
import type * as firecrawlClient from "../firecrawlClient.js";
import type * as lib_actionHelpers from "../lib/actionHelpers.js";
import type * as lib_alertBody from "../lib/alertBody.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_budgetCheck from "../lib/budgetCheck.js";
import type * as lib_budgetState from "../lib/budgetState.js";
import type * as lib_composioResult from "../lib/composioResult.js";
import type * as lib_constants from "../lib/constants.js";
import type * as lib_creditCosts from "../lib/creditCosts.js";
import type * as lib_diffFilter from "../lib/diffFilter.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_extractSchema from "../lib/extractSchema.js";
import type * as lib_hash from "../lib/hash.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_normalizeUrl from "../lib/normalizeUrl.js";
import type * as lib_pageResult from "../lib/pageResult.js";
import type * as lib_presets from "../lib/presets.js";
import type * as lib_rateLimiter from "../lib/rateLimiter.js";
import type * as lib_redact from "../lib/redact.js";
import type * as lib_relevance from "../lib/relevance.js";
import type * as lib_retry from "../lib/retry.js";
import type * as lib_rules from "../lib/rules.js";
import type * as lib_searchText from "../lib/searchText.js";
import type * as lib_sentryNode from "../lib/sentryNode.js";
import type * as lib_spans from "../lib/spans.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_withSentry from "../lib/withSentry.js";
import type * as notify from "../notify.js";
import type * as notifyActions from "../notifyActions.js";
import type * as owners from "../owners.js";
import type * as scan from "../scan.js";
import type * as scanActions from "../scanActions.js";
import type * as sites from "../sites.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  budget: typeof budget;
  changes: typeof changes;
  composioClient: typeof composioClient;
  crons: typeof crons;
  discoveryActions: typeof discoveryActions;
  extractActions: typeof extractActions;
  firecrawlClient: typeof firecrawlClient;
  "lib/actionHelpers": typeof lib_actionHelpers;
  "lib/alertBody": typeof lib_alertBody;
  "lib/auth": typeof lib_auth;
  "lib/budgetCheck": typeof lib_budgetCheck;
  "lib/budgetState": typeof lib_budgetState;
  "lib/composioResult": typeof lib_composioResult;
  "lib/constants": typeof lib_constants;
  "lib/creditCosts": typeof lib_creditCosts;
  "lib/diffFilter": typeof lib_diffFilter;
  "lib/errors": typeof lib_errors;
  "lib/extractSchema": typeof lib_extractSchema;
  "lib/hash": typeof lib_hash;
  "lib/limits": typeof lib_limits;
  "lib/normalizeUrl": typeof lib_normalizeUrl;
  "lib/pageResult": typeof lib_pageResult;
  "lib/presets": typeof lib_presets;
  "lib/rateLimiter": typeof lib_rateLimiter;
  "lib/redact": typeof lib_redact;
  "lib/relevance": typeof lib_relevance;
  "lib/retry": typeof lib_retry;
  "lib/rules": typeof lib_rules;
  "lib/searchText": typeof lib_searchText;
  "lib/sentryNode": typeof lib_sentryNode;
  "lib/spans": typeof lib_spans;
  "lib/validators": typeof lib_validators;
  "lib/withSentry": typeof lib_withSentry;
  notify: typeof notify;
  notifyActions: typeof notifyActions;
  owners: typeof owners;
  scan: typeof scan;
  scanActions: typeof scanActions;
  sites: typeof sites;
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
