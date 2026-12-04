# HTTP Early Hints (103)

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to send HTTP 103 Early Hints to the browser so it can begin preloading critical resources (CSS, JavaScript, fonts) or preconnecting to third-party origins while the edge server is still waiting for the full response — reducing perceived page load time.

## Overview

HTTP 103 Early Hints (RFC 8297) is an informational response sent before the final 200. It contains `Link` headers that instruct the browser to preload or preconnect to resources it will need for the page, buying time while the CDN or origin assembles the full response.

In Akamai EdgeWorkers, the EdgeWorker does not emit the 103 directly. Instead, the handler runs in `onClientRequest`, resolves the `Link` header values, and writes them to a `PMUSER_` variable. A Property Manager behavior reads that variable and sends the 103 response to the client before the origin response arrives.

The handler structure is identical regardless of how hints are sourced. Only the `resolveHints` implementation varies:

| Hint source | Choose when |
|---|---|
| Inline | Hints are fixed at deploy time or computable from the request path alone; no I/O needed |
| Subrequest | Hints are managed by a backend service that updates independently of the EdgeWorker |
| EdgeKV | Hints change infrequently and need edge-local lookup without a subrequest to origin |

Static hints (the same for every request) can be configured entirely in Property Manager without an EdgeWorker. Use an EdgeWorker when hints need to vary per page, per device, or per user.

## Applicable Event Handlers

- **`onClientRequest`** — the correct handler. Runs before the origin request, giving PM enough time to send the 103 before the 200 arrives. Setting the variable in any later handler is too late for the 103 to be useful.

## Code Pattern

The handler orchestrates the pattern. `resolveHints` is the only part that changes across hint source implementations.

```javascript
import { logger } from 'log';

// Name of the PMUSER variable the PM Early Hints behavior reads.
// Must match the variable name configured in PM exactly.
const PMUSER_103_HINTS = 'PMUSER_103_HINTS';

export async function onClientRequest(request) {
  try {
    const hints = await resolveHints(request);
    if (hints) {
      request.setVariable(PMUSER_103_HINTS, hints);
    }
  } catch (err) {
    logger.error('onClientRequest: failed to resolve hints: %s', err.message);
  }
}
```

### `resolveHints` — Inline implementation

No I/O. Builds the hint string directly from request properties. URL-based selection is optional — omit the path conditionals if all pages share the same hints.

```javascript
/**
 * Returns a comma-separated Link header string, or an empty string if no hints apply.
 *
 * @param {object} request
 * @returns {string}
 */
function resolveHints(request) {
  const list = [];

  // Hints that apply to every page.
  list.push('<STYLESHEET_URL>;rel=preload;as=style');

  if (request.path === '/' || request.path.startsWith('/HOME_PREFIX')) {
    list.push('<HERO_IMAGE_URL>;rel=preload;as=image');
    // Fonts loaded by CSS require crossorigin or the browser fetches twice.
    list.push('<FONT_URL>;rel=preload;as=font;type=font/woff2;crossorigin');
  } else if (request.path.startsWith('/SECTION_PREFIX')) {
    // Preconnect to a third-party origin used by this section.
    list.push('<THIRD_PARTY_ORIGIN>;rel=preconnect');
  }

  return list.join(',');
}
```

### `resolveHints` — Subrequest implementation

Fetches hints from a JSON endpoint. Throws on network failure or unexpected response shape so the handler's catch block can log the failure.

```javascript
import { httpRequest } from 'http-request';

// Must be an Akamai-delivered domain — httpRequest only targets Akamai-delivered domains.
const HINTS_ENDPOINT = '/PATH/TO/HINTS_ENDPOINT';

// Maximum milliseconds to wait for the hints endpoint before giving up.
// A tight timeout is important: if the subrequest is slow, Early Hints loses its benefit.
const TIMEOUT_MS = 3000;

/**
 * Returns a comma-separated Link header string from the hints endpoint.
 * Throws if the request fails or the response shape is unexpected.
 *
 * @returns {Promise<string>}
 */
async function resolveHints() {
  const response = await httpRequest(HINTS_ENDPOINT, { timeout: TIMEOUT_MS });

  if (response.status !== 200) {
    throw new Error(`hints endpoint returned ${response.status}`);
  }

  const data = await response.json();
  if (!data || !Array.isArray(data.HINTS_FIELD)) {
    throw new Error('unexpected shape from hints endpoint');
  }

  return data.HINTS_FIELD.join(',');
}
```

### `resolveHints` — EdgeKV implementation

Hints are stored in EdgeKV and looked up by a key derived from the request. The key typically encodes the host, device class, or page type. An absent key is not an error — it means no hints are configured for this request.

```javascript
import { EdgeKV } from './edgekv.js';

// Namespace and group must be provisioned before deployment.
// The bundle must include edgekv.js.
const edgeKv = new EdgeKV({ namespace: 'NAMESPACE', group: 'GROUP' });

/**
 * Returns a comma-separated Link header string from EdgeKV, or an empty
 * string if no entry exists for the derived key.
 * Throws if the EdgeKV lookup fails or the stored shape is unexpected.
 *
 * getJson returns null when the key does not exist — that is treated as
 * "no hints configured" rather than an error.
 *
 * @param {object} request
 * @returns {Promise<string>}
 */
async function resolveHints(request) {
  const key = deriveKey(request);
  const data = await edgeKv.getJson({ item: key });

  if (!data) {
    return '';
  }

  // Extract the hints array from the stored object.
  // Adjust the field name to match your EdgeKV data schema.
  if (!Array.isArray(data.HINTS_FIELD)) {
    throw new Error(`unexpected EdgeKV shape for key ${key}`);
  }

  return data.HINTS_FIELD.join(',');
}

/**
 * Derives the EdgeKV item key from the incoming request.
 * Common signals: host, device class, page type.
 *
 * @param {object} request
 * @returns {string}
 */
function deriveKey(request) {
  // TODO: derive and return a string key from request properties
  // (e.g. host, path prefix, device class, or a combination).
}
```

## Required Akamai Configuration

- **Property Manager "Early Hints" behavior**: the EdgeWorker alone does not send the 103 response. A PM behavior must be configured to read the `PMUSER_103_HINTS` variable (or whichever variable name you choose) and emit the 103 Early Hints response. This behavior must be enabled on the property and mapped to the correct variable name.
- **HTTP/2 or HTTP/3**: Early Hints requires a protocol that supports multiplexing. The property must be configured for HTTP/2 or HTTP/3 delivery. Early Hints is not meaningful over HTTP/1.1.
- **Variable name consistency**: the variable name used in `request.setVariable(...)` must exactly match the variable name configured in the PM Early Hints behavior. A mismatch means the 103 is never sent.
- **EdgeKV namespace and group** (EdgeKV source only): the EdgeKV namespace and group must be provisioned before deployment. The EdgeWorker bundle must include `edgekv.js`.

## Constraints & Resource Limits

- **Variable size limit**: `request.setVariable()` throws if the value exceeds 1024 characters. The handler's `catch` block will log the failure, but the 103 will not be sent. Keep hint lists concise.
- **`onClientRequest` is the correct phase**: hints set in other handlers arrive after the 103 window has closed. Only `onClientRequest` runs early enough to influence 103 emission timing.
- **Subrequest targets must be Akamai-delivered**: `httpRequest` can only target domains delivered through Akamai. Subrequests to arbitrary third-party origins are not supported.

## Common Pitfalls

- **Missing PM behavior configuration**: a common error during development is activating the EdgeWorker but not configuring the corresponding PM Early Hints behavior. The `PMUSER_103_HINTS` variable is set correctly but the 103 is never sent because PM is not configured to act on it. Verify PM configuration alongside EdgeWorker deployment.

- **EdgeKV `getJson` returns `null` for absent keys**: if the key is not found, `getJson` returns `null` rather than throwing. Accessing properties on a `null` result throws a runtime error. Treat a `null` return as "no hints configured" and return early.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/request-object
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/103-early-hints
https://www.rfc-editor.org/rfc/rfc8297
