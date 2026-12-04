# Geolocation-Based Logic

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to serve different content, redirect to a country-specific domain, block traffic from specific countries, set location-aware cookies, or return geo data as a microservice response — all based on where the end user's request originates.

## Overview

| Pattern | Problem it solves | Choose when |
|---|---|---|
| Geo Redirect | Users arrive at the wrong locale URL for their country | You serve country-specific domains, TLD variants, or locale-prefixed paths and want transparent redirection |
| Geo Access Control | Content must be restricted to permitted countries or regions | Regulatory, license, or rights requirements mandate geographic restrictions |
| Geo Enrichment | The origin, analytics pipeline, or client code needs location context | You need to personalise responses, forward country data to the origin, or serve location as a JSON API without an external lookup |

Geo Redirect and Geo Access Control both run in `onClientRequest` and branch on `request.userLocation.country`. They differ only in outcome: redirect issues a 3xx response while access control issues a 4xx or falls through. Geo Enrichment either writes to the response (cookie, JSON body) or adds context headers to the origin request, and may run in `onClientRequest` or `onClientResponse` depending on the output mechanism.

Akamai exposes geo data to EdgeWorkers via the `request.userLocation` object, which is populated by EdgeScape before the EdgeWorker runs. No external lookup is required — the data is available synchronously.


## Applicable Event Handlers

- **`onClientRequest`** — primary handler for geo redirect, access control, and forwarding geo as origin request headers. The `userLocation` object is fully populated here.

- **`onClientResponse`** — use when geo data must be written into a response cookie. The `request.userLocation` object is available here and the handler runs on both cache hits and cache misses.

`request.userLocation` is available in every handler, including `onBotSegmentAvailable`, `onOriginRequest`, `onOriginResponse` and `responseProvider`.

### `request.userLocation` properties

All properties are read-only. Use these exact names — there is no `zip` property (`request.userLocation.zip` is always `undefined`).

| Property | Type | Description / example |
|---|---|---|
| `continent` | string | Two-letter continent code, e.g. `"NA"` |
| `country` | string | ISO-3166 two-letter code, e.g. `"US"` |
| `region` | string | ISO-3166 state/province/region code, e.g. `"MA"` |
| `city` | string | City name (50-mile radius), e.g. `"CAMBRIDGE"` |
| `zipCode` | string | Postal code — note the spelling. See below |
| `areaCodes` | Array<string> | Telephone area codes, e.g. `["617"]` |
| `dma` | string | Designated Market Area, e.g. `"506"` |
| `fips` | Array<string> | FIPS county/state codes, e.g. `["25"]` |
| `latitude` | string | e.g. `"42.364948"` |
| `longitude` | string | e.g. `"-71.088783"` |
| `timezone` | string | e.g. `"GMT"` |
| `bandwidth` | string | Estimated bandwidth code, e.g. `"257"` |
| `networkType` | string | e.g. `"mobile"` |

`zipCode` format: a single value, a contiguous range `FirstZip-LastZip`, or several values/ranges joined by `+` — e.g. `10001`, `10001+10003`, `10001-10003+10005`, `02114+02134+02138-02142`. For `country` US and PR it is the five-digit ZIP; for CA it is the Forward Sortation Area (FSA). Because it may hold ranges or multiple values, do not treat it as a single ZIP — split on `+` and `-` if a specific code is needed. Any property may be `undefined` when EdgeScape has no data for the client IP.

## Code Pattern

### Geo Redirect

Reads `request.userLocation.country` and delegates all URL resolution to a named stub. The stub owns the locale mapping, URL construction, and the fallback for missing geo data. The handler only orchestrates.

```javascript
import { logger } from 'log';

// Resolve the destination URL for this request given the visitor's country.
// Returns the correct full URL for this visitor. When no locale mapping applies,
// returns the original URL unchanged — the handler only redirects if the value
// differs from the current URL.
// country is undefined only for IPs not in the EdgeScape database (private/RFC1918
// ranges and unassigned space). Return a safe default or the original URL in that case.
// @param {string|undefined} country - ISO 3166-1 alpha-2 country code
// @param {string} scheme - Request scheme
// @param {string} host - Request hostname
// @param {string} path - Request path
// @param {string} query - Query string without leading '?', or empty string
// @returns {string}
function resolveLocaleUrl(country, scheme, host, path, query) {
  try {
    // TODO: implement locale mapping.
    //
    // Common approaches found in production:
    //
    //   TLD substitution — split host on '.', replace the suffix, reassemble:
    //     const parts = host.split('.');
    //     const tld = TLD_MAP[country] || TLD_MAP['default'];
    //     const redirectHost = parts[0] + '.' + parts[1] + tld;
    //     return scheme + '://' + redirectHost + path + (query ? '?' + query : '');
    //
    //   Path prefix — prepend locale code to path:
    //     const locale = LOCALE_MAP[country] || LOCALE_MAP['default'];
    //     return scheme + '://' + host + '/' + locale + path + (query ? '?' + query : '');
    //
    // When no redirect applies, return the original URL unchanged.
    return scheme + '://' + host + path + (query ? '?' + query : '');
  } catch (error) {
    logger.error('resolveLocaleUrl failed: ' + error.message);
    return scheme + '://' + host + path + (query ? '?' + query : ''); // on error, no redirect
  }
}

export function onClientRequest(request) {
  const qs = request.query ? '?' + request.query : '';
  const currentUrl = request.scheme + '://' + request.host + request.path + qs;
  const targetUrl = resolveLocaleUrl(
    request.userLocation.country,
    request.scheme,
    request.host,
    request.path,
    request.query
  );

  if (targetUrl !== currentUrl) {
    request.respondWith(302, { Location: [targetUrl] }, '');
  }
  // targetUrl equals currentUrl — request passes through to origin.
}
```

Use `302` (temporary redirect) unless the locale mapping is permanent and will never change. `301` responses are cached by browsers and cannot be revoked without a new hostname.

Always preserve the query string when constructing the destination URL: `(query ? '?' + query : '')`.

---

### Geo Access Control

The same handler structure supports both allowlists and denylists. All list lookup and sub-national region refinement logic lives in the stub. The handler only enforces the result.

```javascript
import { logger } from 'log';

// Return true if the request is permitted to proceed for the given location.
// country is undefined only for IPs not in the EdgeScape database (private/RFC1918
// and unassigned space). region may additionally be absent for some countries outside
// US/Canada. Make an explicit decision for the undefined case rather
// than letting undefined propagate into a list membership check.
// @param {string|undefined} country - ISO 3166-1 alpha-2 code
// @param {string|undefined} region  - Region or state code
// @returns {boolean}
function isPermitted(country, region) {
  try {
    // TODO: implement allow or deny check.
    //
    // Denylist (fail-open when geo is missing):
    //   const blocked = [/* country codes */];
    //   if (!country) { return true; }
    //   return !blocked.includes(country);
    //
    // Allowlist (explicit posture decision when geo is missing):
    //   const allowed = [/* country codes */];
    //   if (!country) { return true; } // or false — decide per compliance requirement
    //   return allowed.includes(country);
    //
    // Region refinement (sub-national blocks within a country):
    //   const rules = { /* country: { regions: [...], cities: [...] } */ };
    //   const rule = rules[country ?? ''];
    //   if (!rule) { return !COUNTRY_LEVEL_DENY_LIST.includes(country ?? ''); }
    //   if (rule.regions && rule.regions.includes(region ?? '')) { return false; }
    //   return true;
    return true;
  } catch (error) {
    logger.error('isPermitted check failed: ' + error.message);
    return true; // fail-open on unexpected error
  }
}

export function onClientRequest(request) {
  const country = request.userLocation.country;
  const region  = request.userLocation.region;

  if (!isPermitted(country, region)) {
    logger.warn('geo block applied: country=' + (country ?? 'undefined'));
    request.respondWith(
      403,
      { 'Content-Type': ['text/plain'] },
      'This content is not available in your region.',
      'ew-geo-block'  // optional denyReason string — 4th argument to respondWith
    );
    return;
  }
  // Permitted — request passes through to origin.
}
```

---

### Geo Enrichment — Response Cookie

Sets a geo cookie in `onClientResponse` so that client-side JavaScript, analytics systems, or personalisation logic can read the visitor's location without a separate API call.

```javascript
import { SetCookie } from 'cookies';
import { logger } from 'log';

// Build the Set-Cookie header value encoding the visitor's location.
// Throws on unexpected error after logging — caller must handle.
// @param {string} country - Country code or fallback value
// @param {string} region  - Region code or fallback value
// @param {string} city    - City name or fallback value
// @returns {string}
function buildGeoCookieHeader(country, region, city) {
  try {
    const cookie = new SetCookie({
      name: 'geo',                  // TODO: use your application's cookie name
      value: country + '+' + region + '+' + city,
      path: '/',
      maxAge: 86400,                // 1 day in seconds
    });
    return cookie.toHeader();
  } catch (error) {
    logger.error('buildGeoCookieHeader failed: ' + error.message);
    throw error;
  }
}

// onClientResponse runs on both cache hits and origin responses.
export function onClientResponse(request, response) {
  const loc     = request.userLocation;
  const country = loc.country || 'N/A';
  const region  = loc.region  || 'N/A';
  const city    = loc.city    || 'N/A';

  try {
    // Use addHeader (not setHeader) to preserve any other Set-Cookie headers
    // already present on the response.
    response.addHeader('Set-Cookie', buildGeoCookieHeader(country, region, city));
  } catch (_) {
    // buildGeoCookieHeader already logged the error; geo cookie is skipped.
  }
}
```

---

### Geo Enrichment — JSON Response

Returns several `userLocation` fields as JSON from `responseProvider`.

```javascript
import { createResponse } from 'create-response';

export function responseProvider(request) {
  const loc = request.userLocation;
  const body = JSON.stringify({
    continent: loc.continent ?? 'N/A',
    country:   loc.country   ?? 'N/A',
    region:    loc.region    ?? 'N/A',
    city:      loc.city      ?? 'N/A',
    zipCode:   loc.zipCode   ?? 'N/A',   // not "zip"; may be a range such as "10001-10003+10005"
    timezone:  loc.timezone  ?? 'N/A',
  });
  return Promise.resolve(
    createResponse(200, { 'Content-Type': ['application/json'] }, body)
  );
}
```

## Required Akamai Configuration

- **EdgeScape**: geolocation data is provided by EdgeScape, which is included with the Akamai Intelligent Platform. No additional product configuration is required to access `request.userLocation` in EdgeWorkers.
- **Cache key segmentation**: if the EdgeWorker redirects or serves different content based on a geo dimension, the cache key must include that dimension. A response cached without a geo-segmented key is served to all visitors regardless of their location. Use `request.cacheKey.includeVariable(...)` with a `PMUSER_` variable populated from the relevant geo field, or configure a Cache Key Behavior in Property Manager.
- **`Set-Cookie` on cached responses**: responses with `Set-Cookie` headers are not cached by default on Akamai. To set a geo cookie on a cached page, use `onClientResponse` (which runs on cache hits) rather than `onOriginResponse` (which does not).

## Constraints & Resource Limits

- **`userLocation` fields are read-only**: assigning to any field on `request.userLocation` is silently ignored.

## Common Pitfalls

- **Allowlist with undefined `country` silently blocks the request**: `Array.includes(undefined)` returns `false`. Country is absent for IPs not in the EdgeScape database (private/RFC1918 ranges, unassigned space). An allowlist check written as `allowed.includes(country)` without an explicit undefined guard will silently block those requests. Decide explicitly what to do when `country` is `undefined` before the list check runs.

- **VPN and proxy bypass on access control**: users behind a VPN appear to originate from the VPN exit node's country, not their actual location. A user can bypass geo access control by routing through a VPN exit node in a permitted country. Geo-based access control is best-effort and should not be treated as a hard compliance boundary on its own.

- **Cache pollution from geo-branched responses**: if the EdgeWorker redirects or serves different content per geo dimension but the cache key does not include that dimension, the first visitor's geo-specific response is cached and served to all subsequent visitors from different locations. Segment the cache key by every geo dimension the handler branches on.

- **Redirect loops**: if the redirect target runs the same redirect logic and the handler does not verify that the destination URL differs from the current request, a loop occurs. Always check whether the constructed destination equals the current host and path before issuing the `respondWith` call.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/request-object
https://techdocs.akamai.com/edgeworkers/docs/user-location-object
https://techdocs.akamai.com/edgeworkers/docs/cookies
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/personalization/microservice-geolocation
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/personalization/cookie-geolocation
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-filtering/traffic-allow-list
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-routing/redirect-geo
