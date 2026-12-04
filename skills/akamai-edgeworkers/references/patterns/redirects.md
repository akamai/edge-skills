# Redirects & URL Rewrites

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to issue HTTP redirects (301/302/307) based on URL pattern, a lookup table, geo, or structural normalization rules — or wants to rewrite request paths transparently before origin sees them — when the logic is too dynamic, too large, or too complex for Property Manager redirect rules.

## Overview

| Pattern | Problem it solves | Choose when |
|---------|------------------|-------------|
| In-Bundle Redirect Table | Map a finite, known set of old paths to new destinations embedded in the bundle | Table is stable; deploying a new bundle to update it is acceptable; no external calls needed |
| EdgeKV Redirect Table | Map a large or frequently-changing URL set to new destinations | Mappings must be updated without a code redeployment; volume exceeds what fits in a bundle |
| Subrequest Redirect Table | Map URLs using redirect rules owned by an external system | Source of truth is a CMS, database, or API that must remain the single owner |
| URL Normalization | Enforce a canonical URL structure across a path prefix | Incoming URLs have predictable structural variation — locale codes, path case, trailing slashes, file extension case |

A redirect sends the client a 3xx response with a `Location` header; the browser follows it and the address bar changes. A rewrite calls `request.route({ path })` so the origin receives a different path than the client requested; the client never sees it. Use redirects when the client must know and bookmark the canonical URL. Use rewrites when the transformation is an internal implementation detail.

The In-Bundle pattern is the fastest: the lookup hits a module-scope constant with no external calls. The EdgeKV pattern adds one key-value read per request, enabling live updates without redeployment. The Subrequest pattern fetches the full table on every request from an Akamai-delivered origin, whose response is edge-cached independently; it suits redirect tables maintained by external systems and supports complex matching logic such as regex and query parameter conditions. The URL Normalization pattern applies structural transformation rules inline without any lookup; it is useful when the canonical form is deterministic from the URL itself.

When a fairly static table is too large for the bundle or initialization limits (for example, hundreds of thousands of entries), use an Akamai Function with a build-time data snapshot instead (`akamai-functions` skill, `references/patterns/build-time-data.md`). Tables between the two sizes are a customer-specific tradeoff; the `akamai-edge-routing` skill's `references/redirect-routing.md` covers it. Measure the built bundle against the `listLimits` MCP tool rather than estimating.

## Applicable Event Handlers

- **`onClientRequest`** — the correct handler for all redirect and rewrite logic. Runs before the cache lookup. A `respondWith` call here aborts the request immediately with no origin hit and no cache pollution.

`onOriginRequest` must not be used for redirects that should apply to all requests — it fires only on cache miss. A redirect issued there is invisible to users whose requests are served from cache.

## Code Pattern

### Pattern 1: In-Bundle Redirect Table

The mapping is a `Map` constant embedded in the bundle. Use an ES6 `Map` (not a plain object or array) to get O(1) lookup. Arrays require a linear scan and become expensive at scale.

Path normalization — lowercase and trailing-slash removal — must be applied consistently to both the table keys at write time and the incoming path at runtime. The query string is preserved verbatim on the redirect target.

```javascript
import { logger } from 'log';

// Redirect table keyed on the normalized source path (lowercase, no trailing slash).
// Values are destination paths (relative) or absolute URLs.
const REDIRECT_TABLE = new Map([
  ['/old/path', '/new/path'],
  ['/legacy/section', '/current/section'],
  // ...
]);

/**
 * Normalize a path for table lookup: lowercase and strip trailing slash.
 *
 * @param {string} path - raw request.path value
 * @returns {string} normalized path
 */
function normalizePath(path) {
  try {
    let normalized = path.toLowerCase();
    if (normalized.length > 1 && normalized.endsWith('/')) {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  } catch (err) {
    logger.error('normalizePath failed: ' + err.toString());
    return path;
  }
}

/**
 * Look up a redirect destination for a normalized path.
 *
 * @param {string} normalizedPath
 * @returns {string|null} destination or null if no mapping exists
 */
function lookupDestination(normalizedPath) {
  try {
    return REDIRECT_TABLE.get(normalizedPath) ?? null;
  } catch (err) {
    logger.error('lookupDestination failed: ' + err.toString());
    return null;
  }
}

export function onClientRequest(request) {
  const normalizedPath = normalizePath(request.path);
  const destination = lookupDestination(normalizedPath);

  if (destination === null) {
    // No mapping — fall through to origin.
    return;
  }

  // Prevent redirect loops: if the destination normalizes to the same path, skip.
  if (normalizePath(destination) === normalizedPath) {
    logger.warn('redirect loop detected, skipping: ' + normalizedPath);
    return;
  }

  // Preserve the original query string.
  const query = request.query ? `?${request.query}` : '';

  // Use 301 for permanent redirects. Use 302 during initial deployment and
  // testing — browsers cache 301s persistently and clearing them requires
  // clearing browser history.
  request.respondWith(301, { Location: [destination + query] }, '');
}
```

### Pattern 2: EdgeKV Redirect Table

The mapping is stored in EdgeKV, enabling updates without redeploying the EdgeWorker. Initialize the EdgeKV client at module scope so the same client instance is reused across invocations.

The EdgeKV key is typically derived from `request.path` or `request.url`. Strip the query string before constructing the key so that the same redirect entry covers all query string variants of a URL.

```javascript
import { EdgeKV } from './edgekv.js';
import { logger } from 'log';

// Initialize at module scope. The namespace and group must be provisioned before
// the EdgeWorker is activated. Do not store credentials here — use PM user
// variables marked as secret for any authentication tokens.
const redirectTable = new EdgeKV({ namespace: 'your-namespace', group: 'your-group' });

/**
 * Construct the EdgeKV key from the request URL.
 * Strip the query string so variants with different query strings share one entry.
 *
 * @param {string} url - request.url value
 * @returns {string} key for EdgeKV lookup
 */
function buildKey(url) {
  try {
    return url.split('?')[0];
  } catch (err) {
    logger.error('buildKey failed: ' + err.toString());
    return url;
  }
}

/**
 * Look up a redirect entry from EdgeKV.
 *
 * Expected stored value shape: { destination: string, statusCode?: number }
 *
 * @param {string} key
 * @returns {Promise<{ destination: string, statusCode: number }|null>}
 */
async function lookupDestination(key) {
  try {
    const entry = await redirectTable.getJson({ item: key });
    if (!entry || !entry.destination) {
      return null;
    }
    return { destination: entry.destination, statusCode: entry.statusCode ?? 301 };
  } catch (err) {
    logger.error('EdgeKV lookup failed for key ' + key + ': ' + err.toString());
    return null;
  }
}

export async function onClientRequest(request) {
  const key = buildKey(request.url);
  const result = await lookupDestination(key);

  if (result === null) {
    // No mapping found — fall through to origin.
    return;
  }

  // Preserve the original query string unless the stored destination already
  // includes a query string.
  const query = request.query ? `?${request.query}` : '';
  request.respondWith(result.statusCode, { Location: [result.destination + query] }, '');
}
```

### Pattern 3: Subrequest Redirect Table

The redirect table is owned by an external system and fetched via `httpRequest` on each EdgeWorker invocation. The subrequest target must be an Akamai-delivered hostname. Edge caching of the fetched table is controlled by Property Manager rules on that hostname — not by headers set inside the EdgeWorker. There is no in-process cache; each invocation performs a fresh fetch unless the edge cache serves it.

This pattern supports complex matching logic (regex, query parameter conditions) that goes beyond a simple key lookup because the full table is available in memory after one fetch.

```javascript
import { httpRequest } from 'http-request';
import { logger } from 'log';

// Must be an Akamai-delivered hostname (e.g. edgesuite.net).
// Edge caching TTL is set by the Property Manager rule for this origin.
const REDIRECT_TABLE_URL = 'https://your-origin.edgesuite.net/path/to/redirects.json';

/**
 * Fetch the redirect table from the external source.
 * Returns null on fetch failure or non-2xx response.
 *
 * @returns {Promise<Array<{ from: string, to: string, statusCode: number }>|null>}
 */
async function fetchRedirectTable() {
  try {
    const response = await httpRequest(REDIRECT_TABLE_URL);
    if (!response.ok) {
      logger.warn('redirect table fetch returned status ' + response.status);
      return null;
    }
    return await response.json();
  } catch (err) {
    logger.error('fetchRedirectTable failed: ' + err.toString());
    return null;
  }
}

/**
 * Find the first matching redirect rule for the given path.
 * Extend this function to support regex matching, query parameter matching, etc.
 *
 * @param {Array<{ from: string, to: string, statusCode: number }>} rules
 * @param {string} path - request.path value
 * @returns {{ to: string, statusCode: number }|null}
 */
function matchRule(rules, path) {
  try {
    for (const rule of rules) {
      if (rule.from === path) {
        return { to: rule.to, statusCode: rule.statusCode ?? 301 };
      }
    }
    return null;
  } catch (err) {
    logger.error('matchRule failed: ' + err.toString());
    return null;
  }
}

export async function onClientRequest(request) {
  const rules = await fetchRedirectTable();

  if (rules === null) {
    // Fetch failed — fall through to origin rather than blocking traffic.
    return;
  }

  const match = matchRule(rules, request.path);

  if (match === null) {
    // No matching rule — fall through to origin.
    return;
  }

  const query = request.query ? `?${request.query}` : '';
  request.respondWith(match.statusCode, { Location: [match.to + query] }, '');
}
```

### Pattern 4: URL Normalization

Structural normalization redirects requests that deviate from the canonical URL form to the correct form. The rules are applied inline — no lookup table is needed. Common normalizations include path lowercase enforcement, trailing slash removal, double-slash collapse, locale code standardization (e.g. underscore to hyphen), and file extension case correction.

Static assets must be bypassed before any normalization logic runs. Asset URLs may legitimately contain uppercase characters or other structural variants that normalization rules would incorrectly flag.

```javascript
import { logger } from 'log';

// Bypass normalization for static asset extensions.
const ASSET_EXTENSION = /\.(css|js|mjs|png|jpg|jpeg|svg|ico|gif|webp|woff2?|ttf|eot|map)$/i;

/**
 * Apply normalization rules to a raw path.
 * Returns the canonical form. Extend this function with additional rules as needed.
 *
 * @param {string} path - raw request.path value
 * @returns {string} canonical path
 */
function normalizePath(path) {
  try {
    let normalized = path.toLowerCase();

    // Remove trailing slash except on the root path.
    if (normalized.length > 1 && normalized.endsWith('/')) {
      normalized = normalized.slice(0, -1);
    }

    // Collapse consecutive slashes.
    normalized = normalized.replace(/\/{2,}/g, '/');

    return normalized;
  } catch (err) {
    logger.error('normalizePath failed: ' + err.toString());
    return path;
  }
}

/**
 * Determine whether a normalization redirect is needed.
 *
 * @param {string} rawPath - original request.path
 * @param {string} normalizedPath - output of normalizePath()
 * @returns {boolean}
 */
function requiresRedirect(rawPath, normalizedPath) {
  try {
    return rawPath !== normalizedPath;
  } catch (err) {
    logger.error('requiresRedirect failed: ' + err.toString());
    return false;
  }
}

export function onClientRequest(request) {
  // Bypass normalization for static assets.
  if (ASSET_EXTENSION.test(request.path)) {
    return;
  }

  const normalizedPath = normalizePath(request.path);

  if (!requiresRedirect(request.path, normalizedPath)) {
    return;
  }

  // Preserve the original query string.
  const query = request.query ? `?${request.query}` : '';
  const redirectUrl = request.scheme + '://' + request.host + normalizedPath + query;

  logger.info('normalizing ' + request.path + ' -> ' + normalizedPath);

  // Use 301 for stable structural normalization (path case, slash removal).
  // Use 307 if the canonical form may change across requests (e.g. locale preferences
  // determined at request time), so the browser does not permanently cache the redirect.
  request.respondWith(301, { Location: [redirectUrl] }, '');
}
```

For transparent rewrites (where the client must not see a redirect), use `request.route()` instead of `request.respondWith()`. The query string is preserved automatically when the `query` key is omitted from the route object:

```javascript
// Rewrite: the client sees the original URL; the origin receives the new path.
// The query string is forwarded unchanged because no `query` key is set.
request.route({ path: normalizedPath });

// To strip the query string on a rewrite, set query explicitly:
request.route({ path: normalizedPath, query: '' });
```

## Required Akamai Configuration

- **EdgeKV** (Pattern 2): the namespace and group used in `new EdgeKV({ namespace, group })` must be provisioned before the EdgeWorker is activated. Access credentials must not be embedded in the bundle — use Property Manager user variables marked as secret.
- **Subrequest origin caching** (Pattern 3): configure a Property Manager caching rule on the redirect-table origin to control how long the fetched table is cached at the edge. The EdgeWorker has no mechanism to set this TTL; caching is determined by the rules evaluated before the subrequest handler runs.
- **Rule scope**: scope the EdgeWorker activation rule to paths that need redirect logic. Running redirect checks on all requests — including static assets — consumes execution budget and adds latency unnecessarily.

## Constraints & Resource Limits

- **`onOriginRequest` fires only on cache miss.** A redirect issued in `onOriginRequest` is never seen by users whose requests are served from cache. All redirect logic must be in `onClientRequest`.
- **EdgeKV reads consume wall-time like `httpRequest` subrequests.** Each `getJson()` call adds per-request network latency. The EdgeKV client must be initialized at module scope, not inside the handler, to avoid repeated initialization overhead.
- **`httpRequest` subrequests must target Akamai-delivered domains.** Fetching from arbitrary internet hosts is not supported.
- **Module-level variables are per V8 context, not per isolate.** Module-level state is not shared across concurrent requests in different V8 contexts. Writing to module-level variables inside a request handler produces unpredictable behavior across concurrent requests.
- **Caching is controlled by Property Manager rules, not by headers set in `respondWith` or `createResponse`.** Setting cache-control headers on the redirect response inside the EdgeWorker does not affect how Akamai edges cache that response.

## Common Pitfalls

- **301 cached permanently by browsers**: use 302 or 307 during development and testing. A 301 cached by a browser can only be cleared by clearing browser history, making it painful to iterate on redirect rules. Promote to 301 only once the redirect is confirmed stable in production.

- **Silent query string loss**: if the redirect destination is constructed without appending `request.query`, query strings are silently discarded and user-facing links with query parameters stop working. Always append `request.query ? \`?${request.query}\` : ''` unless the destination is explicitly intended to have no query string.

- **Redirect loops in normalization**: if `normalizePath` does not produce a stable output — meaning `normalizePath(normalizePath(x)) !== normalizePath(x)` — the redirect target also matches the normalization rule and the browser loops indefinitely. Verify the normalized form is already canonical and would not trigger a second redirect.

- **Key normalization mismatch between write and read time** (Pattern 2): if EdgeKV keys are written with one normalization convention (e.g. lowercase, no trailing slash) but the EdgeWorker constructs the lookup key differently (e.g. preserving case), valid entries return null silently. Establish and document the key format contract when the EdgeKV data is written.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/request-object
https://techdocs.akamai.com/edgekv/docs
https://techdocs.akamai.com/edgeworkers/docs/http-request
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-routing/redirect-geo
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-routing/redirect-url%20%28EKV%29
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-routing/redirect-unauthenticated
