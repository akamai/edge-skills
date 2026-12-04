# External API Integration with Outbound HTTP

<!-- Docs:
https://spinframework.dev/v4/http-outbound
https://techdocs.akamai.com/akamai-functions/docs/build-a-supabase-cache-proxy
-->

## Applies When

User wants to call, aggregate, or cache external HTTP APIs, including AI inference APIs and other
Functions.

## Overview

Functions can call any HTTPS host listed in the component's `allowed_outbound_hosts`, not only
Akamized hostnames. Common shapes:

| Shape | What the Function does |
|-------|------------------------|
| Proxy with transformation | Calls one upstream, reshapes or filters the response |
| Aggregation | Calls several upstreams concurrently and merges the results |
| Cache-aside proxy | Serves from Functions KV when fresh, otherwise calls upstream and stores the result |
| AI inference client | Calls a model provider's HTTPS API with an API key from a variable. Inference runs at the provider, not in the Function |
| Function-to-function | Calls another Functions app at `https://<app-id>.fwf.app` |

## Components and Routes

- Only the component that calls an upstream lists that host and holds its credential variable.
- The upstream base URL is a variable with a default, so it can change without code changes.
- The client never chooses the upstream host. Build upstream URLs from the configured base URL and
  validated path segments.

## Code Pattern

JavaScript: concurrent aggregation with a bearer token from a variable.

```javascript
import * as Variables from '@spinframework/spin-variables';
import { AutoRouter } from 'itty-router';

const router = AutoRouter();
const ID_PATTERN = /^[0-9]{1,12}$/;

router.get('/products/:id', async ({ id }) => {
  if (!ID_PATTERN.test(id)) return new Response(null, { status: 400 });
  const base = Variables.get('catalog_base');
  const headers = { authorization: `Bearer ${Variables.get('catalog_token')}` };
  const [product, stock] = await Promise.all([
    fetch(`${base}/products/${id}`, { headers }),
    fetch(`${base}/inventory/${id}`, { headers }),
  ]);
  if (product.status === 404) return new Response(null, { status: 404 });
  if (!product.ok || !stock.ok) return new Response(null, { status: 502 });
  const body = { ...(await product.json()), stock: (await stock.json()).available };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
});

addEventListener('fetch', async (event) => {
  event.respondWith(router.fetch(event.request));
});
```

Rust (`spin-sdk` 7):

```rust
use spin_sdk::http::{EmptyBody, IntoResponse, Method, Request, Response};
use spin_sdk::{http_service, variables};

#[http_service]
async fn handle(_req: Request) -> anyhow::Result<impl IntoResponse> {
    let base = variables::get("catalog_base").await?;
    let token = variables::get("catalog_token").await?;
    let upstream = Request::builder()
        .method(Method::GET)
        .uri(format!("{base}/status"))
        .header("Authorization", format!("Bearer {token}"))
        .body(EmptyBody::new())?;
    let response: Response = spin_sdk::http::send(upstream).await?;
    Ok(response)
}
```

For cache-aside, store `{ fetchedAt, body }` under a namespaced key with the patterns in
`key-value.md`, and treat entries older than the agreed TTL as misses.

## Required Configuration

```toml
[variables]
catalog_base = { default = "https://catalog.example.com" }
catalog_token = { required = true }

[component.catalog]
allowed_outbound_hosts = ["https://catalog.example.com"]

[component.catalog.variables]
catalog_base = "{{ catalog_base }}"
catalog_token = "{{ catalog_token }}"
```

`allowed_outbound_hosts` may reference a variable, for example `["{{ catalog_base }}"]`, so the
allowed host follows the configured base URL.

## Constraints & Resource Limits

- Upstream calls count against the handler duration and response size limits; fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits.
- Outbound requests cannot set the `Host` header.
- Serverless AI is limited access on Akamai Functions; use provider APIs over HTTPS unless the user
  confirms access.

## Common Pitfalls

- Missing host in `allowed_outbound_hosts` is the most common deploy-time failure.
- `https://*:*` allows server-side request forgery; list hosts explicitly.
- Forwarding the client's `Authorization` header or cookies to third parties.
- Retrying non-idempotent requests.
- Returning upstream error bodies verbatim can leak internal details; map them to generic errors.
- Using `localhost` or a service name for another Functions app.

## See Also

- https://spinframework.dev/v4/http-outbound
- https://spinframework.dev/v4/variables
- https://techdocs.akamai.com/akamai-functions/docs/build-a-supabase-cache-proxy
- https://techdocs.akamai.com/akamai-functions/docs/stream-data-from-linode-object-store
