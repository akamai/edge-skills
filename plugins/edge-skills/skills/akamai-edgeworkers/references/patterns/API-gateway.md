# API Gateway

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to merge multiple backend APIs into a single response, route API requests to different origins based on path, headers, or externally stored routing tables, validate tokens or API keys at the edge before the request reaches origin, enforce role-based access control, transform API request/response payloads, or serve data directly from EdgeKV without an origin round-trip — all without the client making multiple round-trips or the origin orchestrating the logic.

## Overview

| Pattern | Problem it solves | Choose when |
|---|---|---|
| Response Shaping & Payload Aggregation | Fan-out to multiple backends or EdgeKV and merge into a single response; validate, filter, or rewrite request/response payloads at the edge | Client needs one endpoint for data from N sources; payload filtering or sanitization must happen before origin receives the request; data should be served entirely from the edge with no origin round-trip |
| Authentication & Role-Based Access Control | Validate API keys or JWTs at the edge; use the token as a key into EdgeKV to retrieve routing rules or config, or verify the token signature locally; enforce role-based routing or header injection without the origin handling auth | Every API request requires authentication; RBAC must be enforced without an origin round-trip; token claims should be forwarded as normalized headers |
| Dynamic API Routing & Dispatch | Route requests to different origins based on path, host, query parameters, or a routing table stored in EdgeKV or Property Manager variables | Multi-origin API gateway; version-based routing; config-driven dispatch that must change without code deployments |

**Response Shaping & Payload Aggregation** uses `responseProvider` to replace the origin request entirely. The EdgeWorker issues parallel subrequests to one or more backends via `httpRequest` and EdgeKV reads via `edgeKv.getText` or `edgeKv.getJson`, merges or transforms the results, and returns a synthesized response with `createResponse`. Both are async data sources and can be mixed in the same `Promise.all`. Payload sanitization follows the same structure: parse the incoming body, validate and strip fields, then proxy the cleaned payload upstream. When EdgeKV is the only data source and no origin request is needed at all, the structure is identical — a degenerate fan-out of one with `createResponse` returning the stored value directly.

**Authentication & Role-Based Access Control** runs in `onClientRequest`, before any cache lookup or origin contact. The EdgeWorker reads the `Authorization` header, uses the token value as a key into EdgeKV to retrieve a routing rule or config record, or verifies the token's signature locally with `crypto.subtle`, and either calls `request.respondWith` to deny the request or injects role claims as headers and routes the request to the appropriate origin. An in-process Map cache with a short TTL reduces EdgeKV reads on hot traffic.

**Dynamic API Routing & Dispatch** also runs in `onClientRequest`. Path-based routing is stateless: the EdgeWorker inspects `request.url` and calls `request.route({ origin, path })` to rewrite the destination. EdgeKV-driven routing uses a request-derived key to look up a routing rule at the edge; if the key is absent or the EdgeKV call fails, the request falls through to the default origin.

## Applicable Event Handlers

- **`responseProvider`** — primary handler for fan-out aggregation and payload shaping. Replaces the origin request entirely. Has access to `httpRequest` for subrequests, `EdgeKV` for edge data reads, and `createResponse` for synthesizing the response. The response may be cached according to Property Manager caching rules.

- **`onClientRequest`** — primary handler for authentication, RBAC, and routing. Runs before any cache lookup. `request.respondWith` can terminate the request immediately. `request.route` rewrites the origin or path without replacing the normal request flow. `request.setHeader`, `request.removeHeader`, and `request.addHeader` modify the request before it proceeds.

- **`onOriginResponse`** / **`onClientResponse`** — use to transform or augment the response from a single upstream API (add fields, strip fields, reformat) when full `responseProvider` orchestration is not needed.

## Code Pattern

### Pattern 1: Response Shaping & Payload Aggregation

#### Fan-Out Aggregation

Issue parallel subrequests to multiple backends and merge their responses into a single JSON payload. `Promise.all` keeps all subrequests in flight simultaneously; serial `await` calls consume wall-time proportional to the number of backends.

```javascript
import { httpRequest } from 'http-request';
import { EdgeKV } from './edgekv.js';
import { createResponse } from 'create-response';
import { logger } from 'log';

// Fetch JSON from a backend URL. Returns a structured error object on non-OK
// responses so that a single backend failure does not reject the entire
// Promise.all and fail the merged response.
async function fetchJSON(url) {
  const response = await httpRequest(url);
  if (response.ok) {
    return response.json();
  }
  // Return an inline error rather than throwing so Promise.all does not reject.
  return { error: `Failed to fetch ${url}: ${response.status}` };
}

// responseProvider replaces the origin request entirely.
export async function responseProvider(request) {
  logger.debug('fan-out responseProvider invoked', { url: request.url });

  const edgeKv = new EdgeKV({ namespace: 'your-namespace', group: 'default' });

  // httpRequest subrequests and EdgeKV reads are both async data sources and
  // can be mixed in the same Promise.all. Serial awaits multiply wall-time by N.
  const [data1, data2, config] = await Promise.all([
    fetchJSON('/api/backend/endpoint1'),
    fetchJSON('/api/backend/endpoint2'),
    edgeKv.getText({ item: 'config-key', default_value: '{}' }),
  ]);

  const merged = { data1, data2, config: JSON.parse(config) };

  return createResponse(
    200,
    { 'Content-Type': ['application/json'] },
    JSON.stringify(merged),
  );
}
```

#### Payload Validation and Sanitization Proxy

Parse an incoming POST body, validate required fields and types, strip unknown or internal-only fields, then forward the cleaned payload upstream. The `responseProvider` synthesizes the final response from the upstream reply.

```javascript
import { httpRequest } from 'http-request';
import { createResponse } from 'create-response';
import { logger } from 'log';

const UPSTREAM_URL = '/api/internal/service';

// Validate and transform the request body before forwarding upstream.
// Returns { ok: true, body } on success or { ok: false, status, message } on failure.
function validateAndTransform(body) {
  try {
    // TODO: check required fields, enforce type constraints, strip unknown fields.
    return { ok: true, body };
  } catch (e) {
    logger.error('Validation error: %s', e.message);
    return { ok: false, message: e.message };
  }
}

export async function responseProvider(request) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return createResponse(400, {}, 'Invalid JSON body');
  }

  const validation = validateAndTransform(body);
  if (!validation.ok) {
    return createResponse(400, {}, validation.message);
  }

  const upstream = await httpRequest(UPSTREAM_URL, {
    method: request.method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validation.body),
  });

  if (!upstream.ok) {
    const errorText = await upstream.text();
    logger.error('Upstream error %d: %s', upstream.status, errorText);
    return createResponse(upstream.status, {}, errorText);
  }

  const result = await upstream.json();
  return createResponse(
    200,
    { 'Content-Type': ['application/json'] },
    JSON.stringify(result),
  );
}
```

---

### Pattern 2: Authentication & Role-Based Access Control

#### Token-Based Rule Lookup

Validate a token by looking up a routing rule or config record keyed on the token value. The lookup mechanism can be EdgeKV (low-latency, no subrequest) or an `httpRequest` to an auth/introspection endpoint. EdgeKV is not a secrets store — do not store credentials there; use it for routing rules and config records.

```javascript
import { EdgeKV } from './edgekv.js';
import { httpRequest } from 'http-request';
import { logger } from 'log';

async function lookupRule(token) {
  // TODO: retrieve the routing rule or config record for this token.
  // Option 1 — EdgeKV: use the token as a lookup key into a config namespace.
  //   const kv = new EdgeKV({ namespace: EKV_NAMESPACE, group: EKV_GROUP });
  //   return kv.getJson({ item: sanitizeToEdgeKVKey(token) });
  // Option 2 — httpRequest: call an introspection or auth endpoint.
  //   const response = await httpRequest('/auth/introspect', { method: 'POST', ... });
  //   if (!response.ok) throw new Error(`Auth endpoint error: ${response.status}`);
  //   return response.json();
}

export async function onClientRequest(request) {
  const authValues = request.getHeader('Authorization');
  if (!authValues || !authValues[0]) {
    request.respondWith(401, { 'Content-Type': ['text/plain'] }, 'Missing Authorization');
    return;
  }

  const token = authValues[0];

  let rule;
  try {
    rule = await lookupRule(token);
  } catch (err) {
    logger.error('Rule lookup failed: %s', err.message);
    request.respondWith(503, { 'Content-Type': ['text/plain'] }, 'Config unavailable');
    return;
  }

  if (!rule) {
    request.respondWith(401, { 'Content-Type': ['text/plain'] }, 'Invalid Authorization');
    return;
  }

  // Apply the rule: inject claims as request headers and route to the appropriate origin.
  // TODO: map rule fields to headers per your upstream's contract.
  request.route({ origin: rule.originId });
}
```

#### JWT Signature Verification

Verify a JWT Bearer token locally using `crypto.subtle`. No subrequest needed; verification is CPU-bound. The algorithm parameters passed to `importKey` and `verify` must match the signing algorithm used to issue the token. Store the public key in a PM variable rather than hardcoding it in the bundle.

```javascript
import { crypto, pem2ab } from 'crypto';
import { TextEncoder, atob } from 'encoding';
import { logger } from 'log';

// Decode a base64url-encoded string to a Uint8Array.
function base64urlToUint8Array(str) {
  const padded = str + '=='.slice(0, (4 - (str.length % 4)) % 4);
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  return new Uint8Array([...binary].map((c) => c.charCodeAt(0)));
}

// Split and validate JWT structure. Throws if the token is not a valid three-part JWT.
// Returns [headerEncoded, payloadEncoded, signatureEncoded].
function parseJwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT structure');
  }
  return parts;
}

// Decode the JWT payload from pre-parsed parts.
// Only call this after verifyJwtSignature confirms the signature is valid.
function decodeJwtPayload(parts) {
  const [, payloadEncoded] = parts;
  try {
    return JSON.parse(atob(payloadEncoded.replace(/-/g, '+').replace(/_/g, '/')));
  } catch (e) {
    throw new Error(`Invalid JWT payload: ${e.message}`);
  }
}

// Verify the JWT signature from pre-parsed parts.
async function verifyJwtSignature(parts, publicKeyPem) {
  const [headerEncoded, payloadEncoded, signatureEncoded] = parts;

  // Algorithm parameters depend on the signing algorithm used to issue the token.
  // The example below uses RS256 (RSASSA-PKCS1-v1_5 + SHA-256).
  // TODO: adjust the algorithm object and key format to match your token issuer.
  const cryptoKey = await crypto.subtle.importKey(
    'spki',
    pem2ab(publicKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signatureBytes = base64urlToUint8Array(signatureEncoded);
  const dataBytes = new TextEncoder().encode(`${headerEncoded}.${payloadEncoded}`);

  return crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
    cryptoKey,
    signatureBytes,
    dataBytes,
  );
}

export async function onClientRequest(request) {
  const authValues = request.getHeader('Authorization');
  const authHeader = authValues && authValues[0];
  const match = authHeader && authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    request.respondWith(401, {}, 'Missing or invalid Authorization header');
    return;
  }

  const token = match[1];

  // The public key PEM should be stored in a PM user variable, not hardcoded.
  const publicKeyPem = request.getVariable('PMUSER_JWT_PUBLIC_KEY');
  if (!publicKeyPem) {
    logger.warn('JWT public key PM variable not set');
    request.respondWith(500, {}, 'Auth configuration error');
    return;
  }

  let claims;
  try {
    const parts = parseJwt(token);
    const valid = await verifyJwtSignature(parts, publicKeyPem);
    if (!valid) {
      logger.warn('JWT signature invalid');
      request.respondWith(401, {}, 'Invalid token');
      return;
    }
    claims = decodeJwtPayload(parts);
  } catch (err) {
    logger.error('Token verification error: %s', err.message);
    request.respondWith(401, {}, 'Token verification error');
    return;
  }

  // TODO: act on the verified claims — deny the request, inject claims as
  // request headers, or route to an origin based on claim values.
}
```

---

### Pattern 3: Dynamic API Routing & Dispatch

#### Path-Based Routing

Inspect `request.url` and call `request.route` to direct traffic to different origins or rewrite paths. The handler runs synchronously and adds no wall-time overhead.

```javascript
import { logger } from 'log';

export function onClientRequest(request) {
  const path = request.url;

  // Route based on API version prefix. request.route rewrites the
  // destination origin and/or path; the normal request flow continues.
  if (path.startsWith('/v1/')) {
    // Legacy backend: strip the version prefix and prepend the legacy path root.
    request.route({ origin: 'legacy-origin', path: '/legacy' + path.substring(3) });
    logger.debug('Routed to legacy origin: %s', path);
  } else if (path.startsWith('/v2/')) {
    request.route({ origin: 'new-origin', path: '/api' + path.substring(3) });
    logger.debug('Routed to new origin: %s', path);
  }
  // Requests not matching any prefix fall through to the default origin.
}
```

#### Config-Driven Dynamic Routing

Routing rules can change without a code deployment by externalising the routing decision. The lookup can be implemented against EdgeKV, an `httpRequest` to an internal routing service, or inlined config — the handler only cares about the returned origin ID.

```javascript
import { EdgeKV } from './edgekv.js';
import { httpRequest } from 'http-request';
import { logger } from 'log';

// Resolve the origin ID for the given request.
// Returns the origin ID string, or null if no routing override applies.
async function resolveOrigin(request) {
  try {
    // TODO: implement the routing decision using one of:
    // Option 1 — EdgeKV: look up a routing rule keyed on a request attribute.
    //   const kv = new EdgeKV({ namespace: 'routing-namespace', group: 'routing-group' });
    //   return await kv.getText({ item: routingKey, default_value: null });
    // Option 2 — httpRequest: call an internal routing or config service.
    //   const response = await httpRequest('/internal/routing', { ... });
    //   if (!response.ok) throw new Error(`Routing service error: ${response.status}`);
    //   const rule = await response.json();
    //   return rule.originId;
    // Option 3 — inlined config: derive the origin from request properties directly.
    //   return ORIGIN_MAP[request.getHeader('X-Tenant-Id')?.[0]] ?? null;
    return null;
  } catch (error) {
    logger.error('Origin resolution failed: %s', error.message);
    return null;
  }
}

export async function onClientRequest(request) {
  const originId = await resolveOrigin(request);

  if (originId) {
    request.route({ origin: originId });
  }
  // No override — fall through to the default origin.
}
```

---

## Required Akamai Configuration

- **Origins**: `httpRequest` subrequests must target domains delivered by Akamai. Requests to hostnames not served by Akamai cannot be processed correctly.
- **EdgeKV**: EdgeKV must be fully configured before the EdgeWorker can use it — namespaces and groups provisioned, access tokens present, and the EdgeWorker bundle must include the `edgekv.js` helper. Incomplete setup will cause runtime failures.
- **PM user variables**: any `PMUSER_*` variables referenced via `request.getVariable` must be declared in Property Manager with the correct data type. Variables used to pass sensitive values such as keys or tokens must be marked as secret.
- **Caching**: `responseProvider` responses are cacheable. Cache behaviour is controlled by Property Manager caching rules, which are evaluated before `responseProvider` runs. Configure caching rules on the property, not in the EdgeWorker.
- **Property Manager rule**: the EdgeWorker must be enabled on the matching path criteria for all API endpoint patterns it handles.

## Constraints & Resource Limits

- **Wall-time budget**: `responseProvider` has a hard wall-time limit. All subrequests — `httpRequest` calls and EdgeKV reads — consume wall-time. Serial `await` calls multiply the consumed wall-time by the number of subrequests; use `Promise.all` so subrequests run concurrently.
- **Subrequest limits**: there are per-invocation limits on both the total number of subrequests and the number of concurrent subrequests per event handler. In `responseProvider`, fanning out to many backends simultaneously may cause queueing. See https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations for current limits by resource tier.
- **Response body size**: the aggregated or EdgeKV-sourced response body must fit within memory limits. Large JSON payloads from multiple backends can exceed this.
- **CPU budget**: parsing large JSON responses with `response.json()` and `request.json()` counts against the CPU time budget. Repeated cryptographic operations via `crypto.subtle` on high-traffic properties are a CPU concern, not a wall-time concern.
- **Module-level state**: values set at module scope persist across requests within the same V8 context but are not shared across contexts or edge servers. Do not treat module-level state as consistent global state.

## Common Pitfalls

- **Storing secrets in EdgeKV**: EdgeKV is not a secrets store. API keys, passwords, private keys, and other credentials must not be stored there. EdgeKV is appropriate for routing rules, config records, and feature flags. Credentials should be stored in PM user variables marked as secret or retrieved from a secured origin.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/http-request
https://techdocs.akamai.com/edgeworkers/docs/create-response
https://techdocs.akamai.com/edgeworkers/docs/edgekv-api
https://techdocs.akamai.com/edgeworkers/docs/crypto
https://techdocs.akamai.com/edgeworkers/docs/request-object
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/orchestration/api-orchestration
