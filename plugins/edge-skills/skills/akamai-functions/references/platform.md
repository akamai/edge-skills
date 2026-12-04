# Akamai Functions Platform Reference

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
https://techdocs.akamai.com/akamai-functions/docs/http-trigger-reference
https://spinframework.dev/v4/http-trigger
-->

## Applies When

Load this file when designing a Spin application for Akamai Functions, writing or reviewing
`spin.toml`, choosing SDK APIs, or checking whether a Spin feature works on the platform.

## Overview

Akamai Functions hosts Spin applications. An app is a `spin.toml` manifest plus one or more
WebAssembly components. Akamai Functions supports only the HTTP trigger. Spin 4 SDKs are built on
WASIp3, so host APIs such as outbound HTTP, key-value, variables, and PostgreSQL are async in
Rust, Go, and Python. Techdocs tutorials written before Spin 4 show some JavaScript host calls as
synchronous; follow the type definitions of the installed `@spinframework/*` package.

## Manifest

```toml
spin_manifest_version = 2

[application]
name = "orders-api"
version = "0.1.0"

[variables]
api_token = { required = true }
api_base = { default = "https://api.example.com" }

[[trigger.http]]
route = "/api/..."
component = "orders"

[component.orders]
source = "target/orders.wasm"
allowed_outbound_hosts = ["https://api.example.com"]
key_value_stores = ["default"]

[component.orders.variables]
api_token = "{{ api_token }}"
api_base = "{{ api_base }}"

[component.orders.build]
command = "npm run build"
```

- Routes: exact (`/hello`), trailing wildcard (`/api/...`), and named segments. See
  https://spinframework.dev/v4/http-trigger for matching rules and private endpoints.
- Application variables need either `default` or `required = true`. A component can read only
  variables listed in its `[component.<id>.variables]` table.
- Variables may be used in `allowed_outbound_hosts`, for example `["{{ api_base }}"]`.

## HTTP Trigger

Components receive these request headers in addition to client headers:

| Header | Meaning |
|--------|---------|
| `spin-full-url` | Full request URL including scheme and host |
| `spin-path-info` | Path relative to the component route |
| `spin-matched-route` | Trigger route that matched |
| `spin-raw-component-route` | Component route pattern that matched |
| `spin-path-match-<name>` | Value of a named single-segment wildcard |
| `true-client-ip` | Client IP address |

No geolocation or other EdgeWorkers request metadata is provided. If a Function needs geography,
an EdgeWorker or property rule must forward it in a request header, and the Function must treat it
as untrusted unless the app is reachable only through that property.

### Stripped Request Headers

The platform removes these request headers before the component runs, so code never sees them,
even when a client, property, or EdgeWorker sends them. Source: the Request limits section of
https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits; fetch it to confirm the
current list.

| Exact names | Prefixes |
|-------------|----------|
| `x-request-id`, `x-forwarded-for`, `x-real-ip`, `x-forwarded-client-cert` | `akamai-*` (except `akamai-bot` and `akamai-grn`), `x-akamai-*`, `x-envoy-*`, `fermyon-*` |

- Never design a Function that reads one of these headers. Flag any planned read during design
  or review, including a header that a property or EdgeWorker is to forward.
- Use `true-client-ip` for the client IP, not `x-forwarded-for` or `x-real-ip`.
- Data forwarded from a property or EdgeWorker needs a header name outside these prefixes, for
  example `x-edge-geo-country` rather than `x-akamai-geo` or `akamai-geo`.
- `spin up` does not strip these headers, so local HTTP tests can pass while the deployed app
  receives nothing. Do not treat local results as evidence that such a header arrives.

## SDK Entry Points

| Language | Handler | Outbound HTTP | Key-value | Variables |
|----------|---------|---------------|-----------|-----------|
| JavaScript / TypeScript | `addEventListener('fetch', ...)`, template uses `itty-router` `AutoRouter` | `fetch` | `@spinframework/spin-kv` | `@spinframework/spin-variables` |
| Rust (`spin-sdk` 7) | `#[http_service] async fn` | `spin_sdk::http::send` | `spin_sdk::key_value::Store` | `spin_sdk::variables::get` |
| Go (`spin-go-sdk/v3`) | `spinhttp.Handle` in `init()` | `spinhttp.Get` and related | Spin Go SDK KV package | Spin Go SDK variables package |
| Python (`spin-sdk`) | `class HttpHandler(Handler)` with `async def handle_request` | `spin_sdk.http.send` | `spin_sdk.key_value` | `spin_sdk.variables` |

For exact signatures, read https://spinframework.dev/v4/kv-store-api-guide,
https://spinframework.dev/v4/variables, and https://spinframework.dev/v4/http-outbound, or the
installed SDK. JavaScript caveats: Spin SDK calls, including `fetch`, work only inside the `fetch`
handler; Node.js APIs are limited; private-key crypto is not supported.

## Outbound Networking

- A component can connect only to entries in its `allowed_outbound_hosts`. Include scheme and, for
  non-default ports, port: `https://api.example.com`, `postgres://db.example.com:5432`,
  `mysql://db.example.com:3306`, `redis://cache.example.com:6379`.
- Subdomain wildcards (`https://*.example.com`) are allowed. Do not ship `https://*:*`.
- Outbound requests cannot set the `Host` header.
- Other Functions apps: use the full public URL, for example `https://<app-id>.fwf.app`.
- Same app, in memory: `http://<component-id>.spin.internal` (local service chaining; required for
  private endpoints). Allow it in `allowed_outbound_hosts`.
- Same app, by route: `http://self.alt/<route>`, allowed with `"http://self.alt"`. JavaScript must
  use `self.alt` rather than a relative URL.

## Data

- **Functions KV**: `key_value_stores = ["default"]` is the only label. Globally replicated with
  read-your-writes within a request. `wasi:keyvalue/store` and `wasi:keyvalue/batch` are
  supported; `wasi:keyvalue/atomic` is not. Locally, `spin up` stores data in
  `.spin/sqlite_key_value.db`. Local and platform stores are separate.
- **MySQL and PostgreSQL**: customer managed. Connection strings are required variables. Use
  parameterized statements. MySQL works with Linode DBaaS; PostgreSQL is bring your own.
- **Redis (outbound)**: customer managed, for caching, counters, and pub/sub publishing.
- **EdgeKV**: not accessible from Functions.

## Platform Support

| Spin feature | Akamai Functions |
|--------------|------------------|
| HTTP trigger | Supported |
| Redis trigger, custom triggers | Not supported |
| Outbound HTTP, application variables, key-value, service chaining | Supported |
| MySQL, PostgreSQL, outbound Redis | Supported |
| Component dependencies | Supported |
| `wasi-config` | Supported (2024-09-27 snapshot) |
| SQLite | Not supported |
| Runtime configuration file | Not supported |
| Serverless AI | Limited access |
| Cron jobs | Tech Preview, via `spin aka cron` |

## Constraints

- Fetch https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits before quoting memory,
  duration, request and response size, header count and size, app size, or KV limits, and to
  confirm the stripped request headers above. Limits may change; higher limits
  are requested through the user's Akamai representative.
- Each request runs in a fresh component instance. Keep state in KV or a database. Read-only data
  can instead be snapshotted into the component at build time (`patterns/build-time-data.md`).
- Only app size is checkable before deploy, from component `.wasm` sizes after `spin build`.
  Memory, handler duration, request and response size, KV value size, and KV request rates depend
  on the data and traffic the app handles. Guard them in code — cap accepted body sizes, stream
  large bodies, batch work, and avoid KV writes on every request — and report workloads that may
  approach them as risks.
- `spin up` does not enforce platform limits.
- Application variables are encrypted at rest and in transit on the platform. The techdocs note
  that this implementation has not been assessed for PCI compliance.

## See Also

- https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
- https://techdocs.akamai.com/akamai-functions/docs/http-trigger-reference
- https://techdocs.akamai.com/akamai-functions/docs/use-the-key-value-store
- https://spinframework.dev/v4/http-trigger
- https://spinframework.dev/v4/http-outbound
- https://spinframework.dev/v4/kv-store-api-guide
- https://spinframework.dev/v4/variables
- https://spinframework.dev/v4/rdbms-storage
