# API Backend and Microservices

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/quickstart
https://spinframework.dev/v4/http-trigger
https://spinframework.dev/v4/javascript-components
https://spinframework.dev/v4/rust-components
-->

## Applies When

User is building an HTTP JSON API or microservice with routing, validation, and one or more
components.

## Overview

A Spin app exposes routes through `[[trigger.http]]` entries. Each route maps to a component, and
each component can route internally. Capabilities — outbound hosts, KV access, and variables — are
granted per component, which is the main reason to split an app into several components.

| Shape | Choose when |
|-------|-------------|
| One component, internal router | Default. One language, same data access for all routes |
| Several components, one per route prefix | Routes need different languages or different permissions, for example only the admin component may read a secret |
| Private component called by service chaining | Shared internal logic that must not be publicly routable |

For an API paired with a web frontend in the same app, see `frontend-and-api.md`.

## Components and Routes

- Map `/...` or a prefix such as `/api/...` to the main component.
- Keep the handler thin: parse and validate input, call SDK-free logic, map results to responses.
- Return JSON with an explicit `content-type`, and use 400 for invalid input, 404 for unknown
  resources or routes, and 405 where a method is not supported.
- For browser clients on another origin, return CORS headers explicitly, including for `OPTIONS`
  preflight requests.

## Code Pattern

TypeScript, based on the `http-ts` template (`itty-router` `AutoRouter`). Validation lives in an
SDK-free module so it can be unit tested with Vitest.

```typescript
// src/lib/orders.ts — no Spin SDK imports
export type OrderInput = { sku: string; quantity: number };

export function parseOrder(body: unknown): OrderInput | null {
  if (typeof body !== 'object' || body === null) return null;
  const { sku, quantity } = body as Record<string, unknown>;
  if (typeof sku !== 'string' || !/^[A-Z0-9-]{1,32}$/.test(sku)) return null;
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 100) return null;
  return { sku, quantity: quantity as number };
}
```

```typescript
// src/index.ts
import { AutoRouter } from 'itty-router';
import { parseOrder } from './lib/orders';

const JSON_HEADERS = { 'content-type': 'application/json' };
const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

const router = AutoRouter();

router
  .get('/api/health', () => json(200, { ok: true }))
  .post('/api/orders', async (request) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json(400, { message: 'Body must be JSON' });
    }
    const order = parseOrder(body);
    if (!order) return json(400, { message: 'Expected {"sku": string, "quantity": 1-100}' });
    // TODO: persist or forward the order; see key-value.md, databases.md, or outbound-http.md.
    return json(201, order);
  })
  .all('*', () => json(404, { message: 'Not found' }));

//@ts-ignore
addEventListener('fetch', async (event: FetchEvent) => {
  event.respondWith(router.fetch(event.request));
});
```

Rust (`spin-sdk` 7) uses an `async` handler; ecosystem routers such as Axum work unchanged:

```rust
use spin_sdk::http::{IntoResponse, Request, Response};
use spin_sdk::http_service;

#[http_service]
async fn handle(_req: Request) -> anyhow::Result<impl IntoResponse> {
    Ok(Response::builder()
        .status(200)
        .header("content-type", "application/json")
        .body(r#"{"ok":true}"#.to_string())?)
}
```

For Go and Python handlers, see `../platform.md` and the Spin language guides.

## Required Configuration

```toml
[[trigger.http]]
route = "/api/..."
component = "api"
```

Add `allowed_outbound_hosts`, `key_value_stores`, and variables only to components that need
them. A private component is called at `http://<component-id>.spin.internal`, which the caller
must list in `allowed_outbound_hosts`.

## Constraints & Resource Limits

- Request and response size, memory, and handler duration are limited; fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits before sizing payloads.
- Each request runs in a fresh instance. Do not cache data in module-level variables and expect
  it to persist.

## Common Pitfalls

- `itty-router` uses the first matching route; register specific routes before wildcards.
- Relative `fetch('/api')` fails in JavaScript. Use `http://self.alt/api` and allow `self.alt`.
- The app URL is public. If the API must be reachable only through a property, see
  `property-integration.md`.
- Reflecting unvalidated input into responses or logs; log identifiers, not payloads or secrets.

## See Also

- https://spinframework.dev/v4/http-trigger
- https://spinframework.dev/v4/javascript-components
- https://spinframework.dev/v4/rust-components
- https://spinframework.dev/v4/go-components
- https://spinframework.dev/v4/python-components
- https://github.com/akamai-developers/akamai-functions-samples
