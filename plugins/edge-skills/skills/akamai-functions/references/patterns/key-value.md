# Key-Value Persistence with Functions KV

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/use-the-key-value-store
https://spinframework.dev/v4/kv-store-api-guide
-->

## Applies When

User wants to store and read app state, configuration, feature flags, or cached data in
Functions KV.

## Overview

Functions KV is a platform-managed, globally replicated key-value store provisioned per app when a
component declares `key_value_stores = ["default"]`. Reads are served from a replica near each
compute region, and writes are visible to later reads within the same request.

Operations common to all SDKs: `open`, `get`, `set`, `delete`, `exists`, and `get-keys` (a stream
whose error is reported by a future after the stream ends). Rust also provides `get_json` and
`set_json`; the JavaScript package provides JSON helpers.

Functions KV is not EdgeKV, and there is no CLI or API to load data into it from outside the app.
Seed or update data through a route in the app itself.

## Components and Routes

- Read routes (for example `GET /flags/:key`) open the default store and read.
- Write routes (for example `PUT /admin/flags/:key`) require an admin credential held in a required
  variable. Put them in a separate component when other components must not see the credential.
- Bulk loads, such as a region-to-flag mapping, are one authenticated request per key or a small
  batch per request, staying under the write rate limit.

## Code Pattern

JavaScript, from the techdocs KV tutorial (`@spinframework/spin-kv`). Check the installed
package's types: if its methods return promises, `await` them.

```javascript
import { openDefault } from '@spinframework/spin-kv';
import * as Variables from '@spinframework/spin-variables';
import { AutoRouter } from 'itty-router';

const router = AutoRouter();
const KEY_PATTERN = /^[a-z0-9-]{1,64}$/;

function tokensMatch(expected, provided) {
  if (!expected || typeof provided !== 'string' || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

router
  .get('/flags/:key', ({ key }) => {
    if (!KEY_PATTERN.test(key)) return new Response(null, { status: 400 });
    const store = openDefault();
    if (!store.exists(`flag:${key}`)) return new Response(null, { status: 404 });
    return new Response(JSON.stringify(store.getJson(`flag:${key}`)), {
      headers: { 'content-type': 'application/json' },
    });
  })
  .put('/admin/flags/:key', async (request) => {
    const auth = request.headers.get('authorization') ?? '';
    if (!tokensMatch(Variables.get('admin_token'), auth.replace(/^Bearer /, ''))) {
      return new Response(null, { status: 401 });
    }
    const key = request.params.key;
    if (!KEY_PATTERN.test(key)) return new Response(null, { status: 400 });
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    if (typeof body?.enabled !== 'boolean') return new Response(null, { status: 400 });
    openDefault().setJson(`flag:${key}`, { enabled: body.enabled });
    return new Response(null, { status: 204 });
  });

addEventListener('fetch', async (event) => {
  event.respondWith(router.fetch(event.request));
});
```

Rust (`spin-sdk` 7, async; add `serde` with the `derive` feature to `Cargo.toml`):

```rust
use serde::{Deserialize, Serialize};
use spin_sdk::{http::{IntoResponse, Request, Response}, http_service, key_value::Store};

#[derive(Serialize, Deserialize)]
struct Flag { enabled: bool }

#[http_service]
async fn handle(_req: Request) -> anyhow::Result<impl IntoResponse> {
    let store = Store::open_default().await?;
    store.set_json("flag:promo", &Flag { enabled: true }).await?;
    let flag: Option<Flag> = store.get_json("flag:promo").await?;
    Ok(Response::new(format!("{}", flag.map(|f| f.enabled).unwrap_or(false))))
}
```

## Required Configuration

```toml
[variables]
admin_token = { required = true }

[component.flags]
key_value_stores = ["default"]

[component.flags.variables]
admin_token = "{{ admin_token }}"
```

Deploy with the admin token supplied through a variables file. Locally, generate a random token
into `.spin-local-secrets/admin_token` and pass
`--variable admin_token=@.spin-local-secrets/admin_token`; HTTP tests read the same file (see
`../project-layout.md`).

## Constraints & Resource Limits

- Only the `"default"` label. One store per app; it cannot be shared with other apps.
- No `wasi:keyvalue/atomic`: no compare-and-swap or atomic increment.
- Storage, read and write rates, and key and value sizes are limited, and writes are limited far
  more than reads. Fetch https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits.

## Common Pitfalls

- Read-modify-write updates race across concurrent requests and regions. Use outbound Redis or a
  database for counters and anything that needs atomicity.
- Writing on every request exhausts the write rate. Write on change, not on read.
- Local data lives in `.spin/sqlite_key_value.db` and is not uploaded on deploy. Seed the platform
  store through the app after deploying.
- Validate keys against an allowlist pattern before use; namespace them with prefixes.
- Unauthenticated write routes let anyone change app data.

## See Also

- https://techdocs.akamai.com/akamai-functions/docs/use-the-key-value-store
- https://spinframework.dev/v4/kv-store-api-guide
- https://spinframework.dev/v4/rust-components#storing-data-in-the-spin-key-value-store
