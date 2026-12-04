# Edge-Side Includes (ESI)

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

Load this file when the user wants to assemble or enrich an HTML response at the edge —
by resolving include markers or placeholder tokens already in origin HTML, by injecting
shared template zones or ESI markup at structural points in the page, or by implementing
a custom ESI engine that parses `<esi:include>` tags and fetches the referenced fragments.

## Overview

| Pattern | Problem it solves | Choose when |
|---|---|---|
| Inline Resolution | Origin HTML contains SSI-style comment directives or placeholder tokens that the EdgeWorker must replace by fetching fragment content or looking up config values | You control the origin markup; SSI `<!--#include-->` processing; token substitution from EdgeKV or an external config endpoint |
| Layout Composition & ESI Tag Generation | A page must be assembled from a shared template (header/footer/shell) injected at structural points; or ESI markup (`<esi:include>`, `<esi:vars>`) must be inserted for downstream Akamai ESI evaluation | Shared navigation wraps independently-served content; or Akamai native ESI will process the final response and the EdgeWorker determines which ESI tags to inject |
| Custom ESI Resolution | The response body contains `<esi:include>` or similar ESI tags that the EdgeWorker itself must resolve — fetching each referenced fragment and replacing the tag with the fetched content | Implementing a custom ESI engine at the edge without relying on Akamai's native ESI product; fully controlling fragment error handling and recursion |

**Inline Resolution** uses `responseProvider` to buffer the full origin response body, scan
for markers using regex or string search, issue subrequests to resolve each marker (in
parallel, batched to respect subrequest limits), then reconstruct the body by interleaving
original text segments with fetched replacements. Buffering the full body is required because
markers can span chunk boundaries. When replacement values come from EdgeKV rather than
subrequests, the config fetch can be issued in parallel with the HTML fetch using
`Promise.all`.

**Layout Composition & ESI Tag Generation** both use the same streaming injection
mechanism: a paired `ReadableStream`/`WritableStream` accumulates a cross-chunk buffer,
scans for structural injection points (`</head>`, a named placeholder element, `</body>`,
`</footer>`), and enqueues injected content when each point is found. The injected content
differs by variant — in Layout Composition it is HTML extracted from a fetched template
(zones delimited by HTML comment markers); in ESI Tag Generation it is `<esi:include>` tags
or `<esi:vars>/<esi:choose>/<esi:assign>` blocks for Akamai's native ESI engine to evaluate
after the EdgeWorker returns its response. Environment-keyed config selects the correct ESI
variable assignments per request tier.

**Custom ESI Resolution** parses ESI include tags from the response body and replaces each
with the fetched fragment content. The primary approach is per-chunk streaming: each chunk
is scanned independently, all includes found in that chunk are fetched in parallel via
`Promise.all`, and replacements are applied in reverse index order to preserve string
offsets without tracking shifts. The `write()` handler returns a Promise as a backpressure
signal so the stream serializes writes automatically. The tradeoff is that ESI tags
spanning a chunk boundary will not be matched and are passed through unresolved. When
chunk-boundary safety is required, fall back to buffering the full body (Pattern A's
`buildResolutionStream` approach) at the cost of TTFB.

## Applicable Event Handlers

- **`responseProvider`** — primary handler for all three patterns. Replaces the normal
  cache lookup, issues subrequests to origin and/or config endpoints, assembles or enriches
  the response body, and returns a synthetic response via `createResponse`.

- **`onClientRequest`** — used when pre-processing is needed before `responseProvider`:
  route matching against a JSON manifest, early redirect decisions, or setting request state
  that `responseProvider` will read. Carries no assembly logic itself.

- **`onClientResponse`** — used only to set diagnostic or versioning response headers. No
  assembly logic belongs here.

## Code Pattern

### Pattern A — Inline Resolution

Buffer the full origin response body, scan for markers, resolve each to a fragment or config
value, reassemble.

```javascript
import { httpRequest } from 'http-request';
import { createResponse } from 'create-response';
import { TextDecoderStream, TextEncoderStream } from 'text-encode-transform';
import { ReadableStream, WritableStream } from 'streams';
import { logger } from 'log';

// --- Stubs ---

/**
 * Scan html for include markers or placeholder tokens.
 *
 * @param {string} html
 * @returns {{ marker: string, url: string, index: number, length: number }[]}
 *   Sorted by index ascending. url is the subrequest URL or config key for each marker.
 */
function findMarkers(html) {
  try {
    // TODO: apply the marker pattern to html; return array of { marker, url, index, length }
    return [];
  } catch (e) {
    logger.error('findMarkers failed: %s', e.message);
    return [];
  }
}

/**
 * Resolve a single fragment by subrequest.
 *
 * @param {string} url    Absolute URL of the fragment endpoint.
 * @returns {Promise<string>}  HTML fragment string, or an HTML comment on failure.
 */
async function resolveFragment(url) {
  try {
    const response = await httpRequest(url);
    if (!response.ok) {
      return `<!-- fragment ${url} returned ${response.status} -->`;
    }
    return await response.text();
  } catch (e) {
    logger.error('resolveFragment failed url=%s: %s', url, e.message);
    return `<!-- fragment error: ${e.message} -->`;
  }
}

/**
 * Interleave original text segments with resolved fragment strings.
 *
 * @param {string}   html
 * @param {{ index: number, length: number }[]} markers  Sorted by index ascending.
 * @param {string[]} fragments  Parallel array aligned to markers.
 * @returns {string}
 */
function reassemble(html, markers, fragments) {
  try {
    const parts = [];
    let cursor = 0;
    for (let i = 0; i < markers.length; i++) {
      parts.push(html.slice(cursor, markers[i].index));
      parts.push(fragments[i]);
      cursor = markers[i].index + markers[i].length;
    }
    parts.push(html.slice(cursor));
    return parts.join('');
  } catch (e) {
    logger.error('reassemble failed: %s', e.message);
    return html; // passthrough on failure
  }
}

/**
 * Remove hop-by-hop and unsafe proxy headers before createResponse.
 *
 * @param {Object} headers
 * @returns {Object}
 */
function getSafeResponseHeaders(headers) {
  try {
    // TODO: delete known unsafe header keys (transfer-encoding, connection,
    // content-encoding, etc.) from the headers object
    return headers;
  } catch (e) {
    logger.error('getSafeResponseHeaders failed: %s', e.message);
    return {};
  }
}

// --- Resolution transform ---

/**
 * Build a ReadableStream/WritableStream pair that buffers all incoming chunks, resolves
 * every marker via subrequest, and enqueues the fully assembled HTML to the readable side.
 *
 * @param {Object} options
 * @param {number} options.maxMarkers  Hard cap on markers processed per response.
 * @param {number} options.batchSize   Concurrent subrequests per Promise.all batch.
 * @returns {{ readable: ReadableStream, writable: WritableStream }}
 */
function buildResolutionStream(options) {
  const { maxMarkers, batchSize } = options;
  let readController;
  const chunks = [];

  const readable = new ReadableStream({
    start(controller) {
      readController = controller;
    },
  });

  const writable = new WritableStream({
    write(chunk) {
      chunks.push(chunk);
    },

    async close() {
      try {
        const html = chunks.join('');
        const markers = findMarkers(html);
        // Cap total markers before issuing subrequests to bound memory and CPU time.
        const capped = markers.slice(0, maxMarkers);
        const fragments = new Array(capped.length);

        // Resolve in batches so concurrent subrequest count stays within platform limits.
        for (let i = 0; i < capped.length; i += batchSize) {
          const batch = capped.slice(i, i + batchSize);
          const results = await Promise.all(
            batch.map((m) => resolveFragment(m.url)),
          );
          results.forEach((r, j) => {
            fragments[i + j] = r;
          });
        }

        const assembled = reassemble(html, capped, fragments);
        readController.enqueue(assembled);
        readController.close();
      } catch (e) {
        logger.error('ResolutionStream close failed: %s', e.message);
        readController.error(e);
      }
    },
  });

  return { readable, writable };
}

// --- Handler ---

export async function responseProvider(request) {
  try {
    // TODO: construct subrequest URL
    const response = await httpRequest(/* subrequest URL */);

    const contentType = response.getHeader('content-type') || '';
    if (!contentType.includes('text/html')) {
      // Non-HTML responses pass through without modification.
      return createResponse(
        response.status,
        getSafeResponseHeaders(response.getHeaders()),
        response.body,
      );
    }

    return createResponse(
      response.status,
      getSafeResponseHeaders(response.getHeaders()),
      response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(buildResolutionStream({
          maxMarkers: /* TODO: set per resource tier */ 25,
          batchSize:  /* TODO: set to concurrent subrequest limit */ 5,
        }))
        .pipeThrough(new TextEncoderStream()),
    );
  } catch (e) {
    logger.error('responseProvider (inline resolution) failed: %s', e.message);
    return createResponse(500, {}, `<!-- resolution error: ${e.message} -->`);
  }
}
```

**Config-source variant:** when replacement values come from EdgeKV rather than subrequests,
prefetch the config in parallel with the HTML fetch:

```javascript
// Prefetch EdgeKV config in parallel with the HTML fetch to avoid sequential I/O.
const [response, config] = await Promise.all([
  httpRequest(/* subrequest URL */),
  prefetchConfig(request), // returns a plain object; empty on EdgeKV failure
]);

// Pass config to replacePlaceholders instead of issuing per-marker subrequests.
const assembled = replacePlaceholders(html, config);
```

```javascript
import { logger } from 'log';

/**
 * Fetch and parse config from EdgeKV. Returns {} on any failure so that unresolved
 * placeholders are left in place rather than blocking the response.
 *
 * @param {Request} request
 * @returns {Promise<Object>}
 */
async function prefetchConfig(request) {
  try {
    // TODO: construct EdgeKV instance, derive item key from request, call getJson()
    return {};
  } catch (e) {
    logger.error('prefetchConfig failed: %s', e.message);
    return {};
  }
}

/**
 * Replace all placeholder tokens in html with values from config.
 * Tokens not found in config are left unchanged.
 *
 * @param {string} html
 * @param {Object} config
 * @returns {string}
 */
function replacePlaceholders(html, config) {
  try {
    // TODO: apply the placeholder regex with a replacement callback that looks
    // up each captured key in config. Return html unchanged if config is empty.
    return html;
  } catch (e) {
    logger.error('replacePlaceholders failed: %s', e.message);
    return html;
  }
}
```

---

### Pattern B — Layout Composition & ESI Tag Generation

Both variants use the same streaming injection mechanism: a stateful transform buffers
chunks across boundaries and injects content at structural tag positions. The injected
content differs — Layout Composition injects HTML zones extracted from a fetched template;
ESI Tag Generation injects ESI markup for downstream Akamai ESI evaluation.

```javascript
import { httpRequest } from 'http-request';
import { createResponse } from 'create-response';
import { TextDecoderStream, TextEncoderStream } from 'text-encode-transform';
import { ReadableStream, WritableStream } from 'streams';
import { logger } from 'log';

// --- Shared injection infrastructure ---

/**
 * Build a stateful streaming transform that injects content at a list of structural
 * tag positions, processed in document order. Accumulates a cross-chunk buffer so that
 * tags spanning two chunks are never missed.
 *
 * @param {{ tag: string, content: string, position: 'before'|'after' }[]} injections
 *   Ordered list. 'before' inserts content before the tag; 'after' inserts after it.
 * @returns {{ readable: ReadableStream, writable: WritableStream }}
 */
function buildInjectionStream(injections) {
  let readController;
  let buffer = '';
  const remaining = injections.slice(); // consume in document order

  const readable = new ReadableStream({
    start(controller) {
      readController = controller;
    },
  });

  const writable = new WritableStream({
    write(chunk) {
      try {
        buffer += chunk;

        // Apply any injection points now present in the accumulated buffer.
        while (remaining.length > 0) {
          const { tag, content, position } = remaining[0];
          const idx = buffer.indexOf(tag);
          if (idx === -1) {
            break; // tag not yet buffered; wait for more chunks
          }
          remaining.shift();
          const splitAt = position === 'after' ? idx + tag.length : idx;
          readController.enqueue(buffer.slice(0, splitAt));
          readController.enqueue(content);
          buffer = buffer.slice(splitAt);
        }

        if (remaining.length === 0) {
          // All injections applied — flush remaining buffer immediately.
          readController.enqueue(buffer);
          buffer = '';
        }
      } catch (e) {
        logger.error('InjectionStream write failed: %s', e.message);
        readController.enqueue(chunk); // passthrough on error
      }
    },

    close() {
      try {
        if (buffer.length > 0) {
          readController.enqueue(buffer);
        }
        readController.close();
      } catch (e) {
        logger.error('InjectionStream close failed: %s', e.message);
        readController.error(e);
      }
    },
  });

  return { readable, writable };
}

/**
 * Remove hop-by-hop and unsafe proxy headers before createResponse.
 *
 * @param {Object} headers
 * @returns {Object}
 */
function getSafeResponseHeaders(headers) {
  try {
    // TODO: delete known unsafe header keys from the headers object
    return headers;
  } catch (e) {
    logger.error('getSafeResponseHeaders failed: %s', e.message);
    return {};
  }
}

// --- Variant 1: Layout Composition stubs ---

/**
 * Fetch the template page and extract named zones from HTML comment markers.
 * Zone boundaries are located with indexOf(startMarker) / indexOf(endMarker).
 * Any zone whose markers are absent returns an empty string.
 *
 * @param {string} templateUrl
 * @returns {Promise<{ head: string, header: string, footer: string }>}
 */
async function fetchAndExtractZones(templateUrl) {
  try {
    const response = await httpRequest(templateUrl);
    if (!response.ok) {
      throw new Error(`template fetch returned ${response.status}`);
    }
    const html = await response.text();
    // TODO: locate start/end comment markers with indexOf; extract substrings.
    // Example structure: <!-- zone-start:header --> ... <!-- zone-end:header -->
    return { head: '', header: '', footer: '' };
  } catch (e) {
    logger.error('fetchAndExtractZones failed url=%s: %s', templateUrl, e.message);
    return { head: '', header: '', footer: '' };
  }
}

/**
 * Derive the template URL from the incoming request.
 *
 * @param {Request} request
 * @returns {string}
 */
function resolveTemplateUrl(request) {
  try {
    // TODO: construct from request.scheme + request.host, a path suffix, or a
    // PM variable via request.getVariable().
    return '';
  } catch (e) {
    logger.error('resolveTemplateUrl failed: %s', e.message);
    return '';
  }
}

// --- Variant 1: Layout Composition handler ---

export async function responseProvider(request) {
  try {
    const templateUrl = resolveTemplateUrl(request);

    // Fetch template and proxied content in parallel to eliminate sequential I/O latency.
    const [zones, response] = await Promise.all([
      fetchAndExtractZones(templateUrl),
      httpRequest(/* TODO: construct proxied content URL */),
    ]);

    const contentType = response.getHeader('content-type') || '';
    if (!contentType.includes('text/html')) {
      return createResponse(
        response.status,
        getSafeResponseHeaders(response.getHeaders()),
        response.body,
      );
    }

    // Inject extracted template zones at structural points in document order.
    const injections = [
      { tag: '</head>', content: zones.head,   position: 'before' },
      // TODO: choose the header injection point: a named placeholder element,
      // the opening <body> tag, or another structural landmark.
      { tag: '</body>', content: zones.footer, position: 'before' },
    ];

    return createResponse(
      response.status,
      getSafeResponseHeaders(response.getHeaders()),
      response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(buildInjectionStream(injections))
        .pipeThrough(new TextEncoderStream()),
    );
  } catch (e) {
    logger.error('responseProvider (layout composition) failed: %s', e.message);
    return createResponse(500, {}, `<!-- layout composition error: ${e.message} -->`);
  }
}
```

**Variant 2 — ESI Tag Generation:** uses the same `buildInjectionStream` but the injected
content is ESI markup rather than template HTML. Replace the stubs and `injections` array:

```javascript
import { logger } from 'log';

/**
 * Derive an environment key from the incoming request (e.g. from the subdomain).
 *
 * @param {Request} request
 * @returns {string}
 */
function resolveEnvironment(request) {
  try {
    // TODO: extract environment identifier from request.host or a PM variable
    return 'prod';
  } catch (e) {
    logger.error('resolveEnvironment failed: %s', e.message);
    return 'prod';
  }
}

/**
 * Return the config object for the given environment.
 * Falls back to the production config when the key is not found.
 *
 * @param {string} env
 * @returns {Object}
 */
function selectEnvironmentConfig(env) {
  try {
    // TODO: define a map of environment key → config object; return the matching
    // entry, or the prod config as a safe fallback.
    return {};
  } catch (e) {
    logger.error('selectEnvironmentConfig failed env=%s: %s', env, e.message);
    return {};
  }
}

/**
 * Build an <esi:include> tag wrapped in <esi:try>/<esi:attempt>/<esi:except> so that
 * a missing fragment does not break the page.
 *
 * @param {string} src  Absolute URL of the ESI fragment.
 * @returns {string}
 */
function buildEsiIncludeTag(src) {
  try {
    return (
      `<esi:try>` +
        `<esi:attempt><esi:include src="${src}" /></esi:attempt>` +
        `<esi:except><!-- esi fragment unavailable --></esi:except>` +
      `</esi:try>`
    );
  } catch (e) {
    logger.error('buildEsiIncludeTag failed src=%s: %s', src, e.message);
    return '';
  }
}

/**
 * Build an <esi:vars> block that evaluates edge variables and materialises them as a
 * JavaScript object in the page. ESI evaluation runs after the EdgeWorker returns.
 *
 * @param {Object} config  Environment-specific config with variable mappings.
 * @returns {string}
 */
function buildEsiVarsBlock(config) {
  try {
    // TODO: construct <esi:vars><esi:choose><esi:when test="...">
    //   <esi:assign name="..." value="..." />
    // </esi:when></esi:choose></esi:vars>
    // followed by a <script> block that reads the assigned ESI variable names
    // into a JavaScript object. Do not JSON-encode values inlined inside <script>
    // tags — use template literal interpolation to avoid double-escaping.
    return '';
  } catch (e) {
    logger.error('buildEsiVarsBlock failed: %s', e.message);
    return '';
  }
}

// In responseProvider, replace the template fetch and injections array with:
//
//   const env    = resolveEnvironment(request);
//   const config = selectEnvironmentConfig(env);
//   const response = await httpRequest(/* subrequest URL */);
//
//   const injections = [
//     { tag: '<head>',  content: buildEsiVarsBlock(config),              position: 'after'  },
//     { tag: '</head>', content: buildEsiIncludeTag(/* head fragment */), position: 'before' },
//     { tag: '</body>', content: buildEsiIncludeTag(/* body fragment */), position: 'before' },
//   ];
```

---

### Pattern C — Custom ESI Resolution

The response body contains ESI include tags. The EdgeWorker acts as the ESI engine:
scan each chunk for tags, fetch all referenced fragments in parallel, replace in reverse
index order, stream the result.

```javascript
import { httpRequest } from 'http-request';
import { createResponse } from 'create-response';
import { TextDecoderStream, TextEncoderStream } from 'text-encode-transform';
import { ReadableStream, WritableStream } from 'streams';
import { logger } from 'log';

// --- Stubs ---

/**
 * Scan a text chunk for ESI include tags and extract the source URL from each.
 * Uses matchAll with a global regex — called per-chunk, not on the full body.
 * Tags whose opening and closing characters fall in different chunks will not match.
 *
 * @param {string} text
 * @returns {{ url: string, index: number, length: number }[]}
 *   Sorted by index ascending (matchAll guarantees this).
 */
function findEsiIncludes(text) {
  try {
    // TODO: apply a regex with the global flag that matches the ESI tag syntax
    // (e.g. <esi:include src="..."> or a custom XML include tag).
    // Use String.prototype.matchAll; for each match extract:
    //   { url: <src attribute value>, index: match.index, length: match[0].length }
    return [];
  } catch (e) {
    logger.error('findEsiIncludes failed: %s', e.message);
    return [];
  }
}

/**
 * Fetch the fragment referenced by an ESI include tag.
 *
 * @param {string} url  Absolute URL extracted from the ESI tag's source attribute.
 * @returns {Promise<string>}  Fragment HTML, or fallback content on failure.
 */
async function fetchEsiFragment(url) {
  try {
    const response = await httpRequest(url);
    if (!response.ok) {
      return buildFallbackContent(url, response.status);
    }
    return await response.text();
  } catch (e) {
    logger.error('fetchEsiFragment failed url=%s: %s', url, e.message);
    return buildFallbackContent(url, null);
  }
}

/**
 * Return fallback content for a failed or non-OK fragment fetch.
 *
 * @param {string}      url
 * @param {number|null} status  HTTP status, or null if the request threw.
 * @returns {string}
 */
function buildFallbackContent(url, status) {
  try {
    // TODO: return appropriate fallback HTML or an HTML comment
    return `<!-- esi fragment unavailable: ${url} -->`;
  } catch (e) {
    logger.error('buildFallbackContent failed: %s', e.message);
    return '';
  }
}

/**
 * Remove hop-by-hop and unsafe proxy headers before createResponse.
 *
 * @param {Object} headers
 * @returns {Object}
 */
function getSafeResponseHeaders(headers) {
  try {
    // TODO: delete known unsafe header keys from the headers object
    return headers;
  } catch (e) {
    logger.error('getSafeResponseHeaders failed: %s', e.message);
    return {};
  }
}

// --- ESI resolution transform ---

/**
 * Build a ReadableStream/WritableStream pair that resolves ESI include tags per chunk.
 *
 * Each write() call scans the chunk for ESI tags, fetches all found fragments in
 * parallel, then replaces them in reverse index order. Reverse order preserves the
 * string offsets of earlier matches so no index tracking is needed across replacements.
 *
 * write() returns its Promise as a backpressure signal. Per the WHATWG Streams spec,
 * the WritableStream will not call write() again until the returned Promise resolves,
 * so chunk processing is serialized automatically even though each call is async.
 *
 * Per spec, close() is only ever called after all write() Promises have resolved, so
 * readController.close() can be called directly — no chaining on a saved Promise
 * variable is needed.
 *
 * @returns {{ readable: ReadableStream, writable: WritableStream }}
 */
function buildEsiResolutionStream() {
  let readController;

  const readable = new ReadableStream({
    start(controller) {
      readController = controller;
    },
  });

  const writable = new WritableStream({
    write(text) {
      // Returning this Promise gates the next chunk — spec guarantees write() is
      // not called again until this resolves.
      return processChunk(text, readController);
    },

    close() {
      try {
        // All write() Promises have resolved by the time close() fires (spec
        // guarantee), so the last processChunk has already enqueued its output.
        readController.close();
      } catch (e) {
        logger.error('EsiResolutionStream close failed: %s', e.message);
        readController.error(e);
      }
    },
  });

  return { readable, writable };
}

/**
 * Process one chunk: find all ESI includes, fetch them in parallel, replace in reverse
 * index order, enqueue the result. Passes the chunk through unchanged on error.
 *
 * @param {string}                          text
 * @param {ReadableStreamDefaultController} ctrl
 * @returns {Promise<void>}
 */
async function processChunk(text, ctrl) {
  try {
    const includes = findEsiIncludes(text);

    if (includes.length === 0) {
      ctrl.enqueue(text); // fast path — no ESI tags in this chunk
      return;
    }

    // Fetch all includes in this chunk in parallel.
    const replacements = await Promise.all(
      includes.map((inc) => fetchEsiFragment(inc.url)),
    );

    // Replace in reverse index order so earlier replacements do not shift the
    // string offsets of later ones.
    let result = text;
    for (let i = includes.length - 1; i >= 0; i--) {
      const { index, length } = includes[i];
      result =
        result.substring(0, index) +
        replacements[i] +
        result.substring(index + length);
    }

    ctrl.enqueue(result);
  } catch (e) {
    logger.error('processChunk failed: %s', e.message);
    ctrl.enqueue(text); // passthrough on error
  }
}

// --- Handler ---

export async function responseProvider(request) {
  try {
    // TODO: construct subrequest URL.
    const response = await httpRequest(/* subrequest URL */);

    const contentType = response.getHeader('content-type') || '';
    if (!contentType.includes('text/html')) {
      return createResponse(
        response.status,
        getSafeResponseHeaders(response.getHeaders()),
        response.body,
      );
    }

    return createResponse(
      response.status,
      getSafeResponseHeaders(response.getHeaders()),
      response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(buildEsiResolutionStream())
        .pipeThrough(new TextEncoderStream()),
    );
  } catch (e) {
    logger.error('responseProvider (custom ESI resolution) failed: %s', e.message);
    return createResponse(500, {}, `<!-- ESI resolution error: ${e.message} -->`);
  }
}
```

## Required Akamai Configuration

- **`responseProvider` behavior**: the EdgeWorker behavior must be enabled on matching
  path criteria in Property Manager. `responseProvider` responses are cacheable; caching
  behavior is governed by Property Manager rules as with any other response.

- **Fragment caching (Patterns A and C)**: as a best practice, give fragment endpoint URLs
  their own Property Manager caching rules so their TTLs can be tuned independently of the
  parent page TTL. This is not a strict requirement.

- **ESI product (Pattern B, ESI Tag Generation variant)**: Akamai's native ESI product must
  be enabled on the property that receives and caches the EdgeWorker's output. The
  EdgeWorker generates ESI markup; Akamai's ESI engine processes it on the cached response.
  <!-- TODO: verify the exact ESI + EdgeWorkers product interaction in official Akamai docs -->

- **PM user variables**: any `PMUSER_*` values read via `request.getVariable()` must be
  declared in Property Manager. Variables passed as sensitive config must be marked as
  secret.

## Constraints & Resource Limits

- **`httpRequest` must target Akamai-delivered domains.** Subrequests to hostnames not
  served by Akamai will fail.

- **Caching is controlled by Property Manager.** Cache behavior for both the parent
  response and subrequest fragment responses is determined by Property Manager rules.
  `onClientRequest` handlers run before `responseProvider` and can set PM variables that
  influence which caching rules apply.

- **Wall-time budget is shared across all async work.** Every `httpRequest` subrequest and
  every EdgeKV read consumes wall time. Serial `await` chains multiply total wall time by
  the number of calls; use `Promise.all` to overlap independent fetches. See
  https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations for current limits
  by resource tier.

## Common Pitfalls

- **Tags spanning chunk boundaries (Patterns B and C)**: both the injection approach
  (Pattern B) and the per-chunk ESI resolution approach (Pattern C) operate on one chunk
  at a time. Any pattern whose opening and closing characters arrive in different chunks
  will not be matched — the response is returned with the tag unprocessed and no error is
  raised. Pattern B's `buildInjectionStream` avoids this by accumulating a cross-chunk
  buffer and only flushing when the target tag is found. Pattern C accepts this as a
  deliberate tradeoff for lower TTFB; fall back to Pattern A's full-body buffering when
  chunk-boundary safety is required.

- **Hop-by-hop headers forwarded to `createResponse`** (all patterns): passing raw origin
  headers — including `transfer-encoding`, `connection`, and `content-encoding` — to
  `createResponse` produces malformed responses. Always strip them with
  `getSafeResponseHeaders` before calling `createResponse`.

- **Buffering the full body before first byte (Pattern A)**: resolution requires
  buffering the complete response body before issuing subrequests, which delays TTFB
  proportional to body size. Cap the include count before issuing subrequests to bound
  both peak memory and the number of concurrent subrequest slots consumed.

- **Sequential template and content fetches (Pattern B, Layout Composition variant)**:
  fetching the template first and then the proxied content doubles the origin round-trip
  cost. When the two fetches are independent, issue them with `Promise.all`.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/http-request

https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations

https://techdocs.akamai.com/edgeworkers/docs/streams

https://techdocs.akamai.com/edgeworkers/docs/response-orchestration#responseprovider

https://techdocs.akamai.com/property-mgr/docs/esi-edge-side-includes

https://en.wikipedia.org/wiki/Edge_Side_Includes

