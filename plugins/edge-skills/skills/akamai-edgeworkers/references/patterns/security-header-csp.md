# Security Headers & Content Security Policy (CSP)

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to enforce security headers (HSTS, X-Frame-Options, X-Content-Type-Options, etc.) on every response, inject a dynamic CSP nonce to enable `strict-dynamic` Content Security Policy, or rewrite a CSP header from origin to replace a placeholder nonce with a per-request generated value.

## Overview

| Pattern | Problem it solves | Choose when |
|---|---|---|
| **Nonce injection** | Inline scripts/styles need to be allowed without `unsafe-inline`. Each page load must carry a unique nonce so a stolen nonce from one request cannot be reused. | You control origin HTML and can embed placeholder nonce attributes. You want `strict-dynamic` to block injected scripts that lack the nonce. |
| **Dynamic config-driven** | Different hostnames or paths need different policies, or the policy must change without redeploying the EdgeWorker. | Policy varies by host or path, or ops needs to update the policy independently of code deploys. |
| **Static injection** | Every response needs the same hardcoded security headers with no per-request variation and no body rewriting. | Policy is uniform across all paths and changes infrequently. Lowest complexity and overhead. |

**Nonce injection** generates a fresh cryptographic nonce per request, sets it in the `Content-Security-Policy` header, and rewrites every `nonce` attribute in the HTML body to match. Requires `responseProvider` because both the header and body must carry the same value.

**Dynamic config-driven** builds the CSP header from a configuration object without touching the response body. Config can live in the bundle (inline object), in EdgeKV, or be fetched from an internal endpoint at request time.

**Static injection** applies the same hardcoded policy to every response. Choose `onClientResponse` to cover cache hits, or `onOriginResponse` to bake the header into the cache entry at fill time.

## Applicable Event Handlers

- **`responseProvider`** — required for nonce injection. The EdgeWorker owns the full response pipeline: it fetches upstream, generates the nonce, rewrites the CSP header, and pipes the body through `HtmlRewritingStream` to replace nonce attributes.

- **`onClientResponse`** — use for dynamic or static headers that must appear on every response including cache hits.

- **`onOriginResponse`** — use for static headers that can be cached with the response. The handler runs only at cache fill time; the header is stored in the cache entry and served on cache hits without executing the handler again.

## Code Pattern

### Pattern 1: Nonce Injection

```javascript
import { HtmlRewritingStream } from 'html-rewriter';
import { httpRequest } from 'http-request';
import { createResponse } from 'create-response';
import { crypto } from 'crypto';
import { btoa } from 'encoding';
import { logger } from 'log';

// Remove these before passing upstream headers to createResponse.
const UNSAFE_HEADERS = new Set([
  'content-length', 'transfer-encoding', 'connection', 'vary',
  'accept-encoding', 'content-encoding', 'keep-alive',
  'proxy-authenticate', 'proxy-authorization', 'te', 'trailers', 'upgrade', 'host',
]);

function generateNonce() {
  // 128-bit random value — do not reduce below 16 bytes.
  // Other approaches: use Uint32Array(1) for a shorter 32-bit nonce, or replace
  // btoa() with hex encoding: Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function getSafeHeaders(headers) {
  const safe = { ...headers };
  for (const name of UNSAFE_HEADERS) delete safe[name];
  return safe;
}

export async function responseProvider(request) {
  const nonce = generateNonce();
  logger.debug(`nonce generated: nonce=${nonce} url=${request.url}`);

  const response = await httpRequest(request.url, { timeout: 25000 });

  if (!response.ok) {
    logger.error(`upstream fetch failed: status=${response.status}`);
    return createResponse(response.status, {}, response.body);
  }

  const contentType = (response.getHeader('content-type') || [''])[0];
  if (!contentType.includes('html')) {
    // Not HTML — return unchanged without nonce injection.
    return createResponse(response.status, getSafeHeaders(response.getHeaders()), response.body);
  }

  // Build the outbound CSP header.
  // If origin sent a CSP, replace its nonce token with the per-request nonce.
  // If origin sent no CSP, build a minimal policy from scratch.
  const originCsp = (response.getHeader('content-security-policy') || [''])[0];
  const nonceCspToken = `'nonce-${nonce}'`;
  const newCsp = originCsp
    ? originCsp.replace(/'nonce-[A-Za-z0-9+/=_-]+'/g, nonceCspToken)
    : `script-src 'strict-dynamic' ${nonceCspToken} 'unsafe-inline' https:; object-src 'none'; base-uri 'none'`;

  const responseHeaders = {
    ...getSafeHeaders(response.getHeaders()),
    'content-security-policy': [newCsp],
    // Nonce-injected responses must never be cached — a cached nonce can be reused by an attacker.
    'cache-control': 'no-store, private',
    'edge-control': 'no-store',
  };

  // Replace the nonce attribute on every element that carries one.
  // [nonce] matches <script>, <style>, <link>, and any other nonce-bearing element.
  const rewriter = new HtmlRewritingStream();
  rewriter.onElement('[nonce]', el => {
    el.setAttribute('nonce', nonce, { quote: '"' });
  });

  return createResponse(
    response.status,
    responseHeaders,
    response.body.pipeThrough(rewriter)
  );
}
```

---

### Pattern 2: Dynamic Config-Driven CSP

```javascript
import { logger } from 'log';
// Uncomment for EdgeKV option:
// import EdgeKV from './edgekv.js';
// Uncomment for subrequest option:
// import { httpRequest } from 'http-request';

// getConfig returns { reportOnly: boolean, directives: string[] } or null.
//
// Three implementation options — choose one and remove the others:
//
// Option A: Inline object. Config is baked into the bundle at deploy time.
//           Fast — no I/O. Requires redeployment to change the policy.
//
// Option B: EdgeKV. Config is stored in EdgeKV and can be updated without redeployment.
//           Requires an EdgeKV namespace provisioned in Property Manager.
//
// Option C: Subrequest. Config is fetched from an internal API at request time.
//           Most flexible — policy can change without any EdgeWorker changes.
//           Adds latency; ensure the config endpoint is fast and reliable.
async function getConfig(hostname, path) {
  // --- Option A: Inline config object ---
  const CONFIG = {
    'www.example.com': {
      reportOnly: false,
      directives: [
        "default-src 'self'",
        "script-src 'self' https://cdn.example.com",
        "object-src 'none'",
        "base-uri 'none'",
      ],
    },
    'staging.example.com': {
      reportOnly: true,
      directives: [
        "default-src 'self'",
        "script-src 'self' https://cdn.example.com",
        "object-src 'none'",
        "base-uri 'none'",
      ],
    },
  };
  return CONFIG[hostname] ?? null;

  // --- Option B: EdgeKV ---
  // const ekv = new EdgeKV({ namespace: 'csp-config', group: hostname });
  // return await ekv.getJson({ item: path ?? 'default' });

  // --- Option C: Subrequest to a config endpoint ---
  // const res = await httpRequest(`https://config.internal/csp?host=${encodeURIComponent(hostname)}&path=${encodeURIComponent(path)}`);
  // if (!res.ok) return null;
  // return res.json();
}

// Set to true or false to force report-only or enforcement globally.
// Set to null to use the reportOnly value from each config entry.
const REPORT_ONLY_OVERRIDE = null;

export async function onClientResponse(request, response) {
  try {
    const config = await getConfig(request.host, request.path);
    if (!config) {
      logger.debug(`no CSP config: host=${request.host} path=${request.path}`);
      return;
    }

    const reportOnly = REPORT_ONLY_OVERRIDE ?? config.reportOnly ?? false;
    const headerName = reportOnly
      ? 'Content-Security-Policy-Report-Only'
      : 'Content-Security-Policy';

    response.setHeader(headerName, config.directives.join('; '));
    // Debug header — shows active mode in response. Remove in production if preferred.
    response.setHeader('X-EdgeWorker-CSP', reportOnly ? 'report-only' : 'enforced');
    logger.debug(`CSP applied: host=${request.host} mode=${reportOnly ? 'report-only' : 'enforced'}`);
  } catch (err) {
    // On any error, apply a minimal safe policy rather than leaving the response without CSP.
    response.setHeader('Content-Security-Policy', "default-src 'self'");
    response.setHeader('X-EdgeWorker-CSP', 'error-fallback');
    logger.error(`CSP error: host=${request.host} err=${err.message}`);
  }
}
```

---

### Pattern 3: Static Header Injection

**Trade-offs: `onClientResponse` vs `onOriginResponse`**

| | `onClientResponse` | `onOriginResponse` |
|---|---|---|
| Runs on cache hits? | Yes | No — header is stored in the cache entry at fill time |
| Policy update takes effect | Immediately on next request | After cache expiry or explicit invalidation |
| Execution cost | Per-request | Cache-miss only |
| Use when | Headers must always be current | Static policy that is safe to cache with content |

```javascript
import { logger } from 'log';

// Define the policy as an array of directives for readability.
// Update individual directives without touching the assembly logic below.
// To capture violations before enforcing, add a reporting directive:
//   'report-uri https://your-reporting-endpoint/csp-report'
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');
```

**Sub-example A: `onClientResponse`** — runs on every request including cache hits.

```javascript
export function onClientResponse(request, response) {
  // Remove any CSP the origin sent to avoid duplicate or conflicting policies.
  // Note: removeHeader availability varies by resource tier — verify in techdocs.
  response.removeHeader('Content-Security-Policy');
  response.setHeader('Content-Security-Policy', CSP_POLICY);
  logger.debug(`static CSP applied: path=${request.path}`);
}
```

**Sub-example B: `onOriginResponse`** — runs at cache fill time only. The header is stored in the cache entry and served on cache hits without re-executing this handler.

```javascript
export function onOriginResponse(request, response) {
  response.removeHeader('Content-Security-Policy');
  response.setHeader('Content-Security-Policy', CSP_POLICY);
  logger.debug(`static CSP applied at origin fill: path=${request.path}`);
}
```

## Required Akamai Configuration

- **Origin placeholder nonce**: the CSP nonce injection pattern requires origin to embed a known placeholder nonce in the `Content-Security-Policy` response header and in every `<script nonce="...">` attribute. The EdgeWorker replaces this placeholder. If the origin emits a different placeholder format, update the regex in `responseProvider` to match it.
- **Property Manager CSP conflict**: if a Property Manager "Modify Outgoing Response Header" behavior also sets `Content-Security-Policy`, it will conflict with the EdgeWorker's header. Ensure only one source sets the CSP header for any given path.
- **EdgeKV namespace** (Pattern 2 Option B): provision an EdgeKV namespace in Property Manager and grant the EdgeWorker read access before deploying.
- **`crypto` and `encoding` modules**: no additional configuration required. Both are available in all EdgeWorkers environments.

## Constraints & Resource Limits

- **Nonces must be per-request**: never cache a response that contains a nonce in the body — the cached nonce would be reused across requests, defeating the purpose. Ensure the property's caching rule for nonce-injected paths sets `Cache-Control: no-store` or an equivalent uncacheable TTL.

## Common Pitfalls

- **Caching a response with an embedded nonce**: if the nonce-injected HTML response is cached, every user who receives the cached copy gets the same nonce. An attacker who knows the nonce can inject scripts. Verify the path is uncacheable before deploying nonce injection.

- **Duplicate `Content-Security-Policy` headers**: if both origin and the EdgeWorker set a CSP header, browsers may concatenate them resulting in an overly restrictive policy, or apply both independently. Strip the origin's CSP before adding the EdgeWorker's version.

- **`onOriginResponse` header staleness**: if the cached entry has a long TTL and the policy changes, clients will continue receiving the old policy until the cache entry expires or is invalidated. Trigger a cache invalidation after updating a static policy deployed via `onOriginResponse`.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/html-rewriter
https://techdocs.akamai.com/edgeworkers/docs/crypto
https://techdocs.akamai.com/edgeworkers/docs/create-response
https://techdocs.akamai.com/edgeworkers/docs/edgekv
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/security/csp
https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP
