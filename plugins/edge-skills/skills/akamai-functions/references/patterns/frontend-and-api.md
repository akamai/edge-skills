# Frontend and API in One App

<!-- Docs:
https://spinframework.dev/v4/spin-application-structure
https://spinframework.dev/v4/build
https://spinframework.dev/v4/writing-apps
https://github.com/spinframework/spin-fileserver
-->

## Applies When

User wants a web frontend and a backend API deployed together as one app, often in different
languages — for example a JavaScript or TypeScript frontend with a Rust, Go, or Python API.

## Overview

One Spin app can hold components written in different languages. They share one `spin.toml`,
one `spin build`, one deploy, and one app URL. Each component keeps its own language, build
command, and permissions. Because the browser loads the frontend and calls the API on the same
origin, no CORS configuration is needed.

| Frontend shape | Component | Choose when |
|----------------|-----------|-------------|
| Static site or single-page app built by a JS tool (Vite, React, Vue, and similar) | Prebuilt `static-fileserver` serving the build output | Default. Pages need no server logic |
| Server-rendered pages or backend-for-frontend | `http-ts` or `http-js` component | Pages need data at render time, or the frontend must call third-party APIs with secrets |

The API component can be any supported language. Pick it on its own merits (see the language
trade-offs in `SKILL.md`).

## Components and Routes

- Route the API at `/api/...` and the frontend at `/...`. Spin sends each request to the most
  specific matching route, so `/api/...` wins over `/...`.
- The browser calls the API with relative URLs such as `fetch('/api/orders')`.
- A server-side frontend component calls the API at `http://self.alt/api/...` and lists
  `"http://self.alt"` in its `allowed_outbound_hosts`. Do not use relative URLs or `localhost`
  from component code.
- Grant outbound hosts, `key_value_stores`, and variables only to the component that needs them,
  usually the API. A static frontend needs none.

## Code Pattern

Scaffold with `http-empty` and `spin add`, as described in `../project-layout.md`. The result for
a Rust API and a Vite static frontend:

```text
<app-name>/
├── spin.toml
├── api/            # spin add -t http-rust -v http-path=/api/... api
│   ├── Cargo.toml
│   └── src/lib.rs
└── web/            # frontend project; build output in web/dist
    ├── package.json
    └── src/
```

```toml
spin_manifest_version = 2

[application]
name = "shop"
version = "0.1.0"

[[trigger.http]]
route = "/api/..."
component = "api"

[component.api]
source = "api/target/wasm32-wasip2/release/api.wasm"
allowed_outbound_hosts = []
[component.api.build]
command = "cargo build --target wasm32-wasip2 --release"
workdir = "api"
watch = ["src/**/*.rs", "Cargo.toml"]

[[trigger.http]]
route = "/..."
component = "web"

[component.web]
source = { url = "https://github.com/spinframework/spin-fileserver/releases/download/v0.3.0/spin_static_fs.wasm", digest = "sha256:ef88708817e107bf49985c7cefe4dd1f199bf26f6727819183d5c996baa3d148" }
files = [{ source = "web/dist", destination = "/" }]
environment = { FALLBACK_PATH = "index.html" }
[component.web.build]
command = "npm run build"
workdir = "web"
```

- Keep the `source` URL and digest that `spin add -t static-fileserver` generates; the values
  above are from the template at the time of writing.
- `FALLBACK_PATH` serves `index.html` for unknown paths so client-side routers work. Omit it for
  a multi-page static site.
- The frontend build command must write to the directory named in `files`. `spin build` runs
  every component's build command, so one command builds both.
- For a server-rendered frontend, replace the `web` component with `spin add -t http-ts web`
  and follow the TypeScript layout in `../project-layout.md` inside `web/`.

## Required Configuration

- `http-empty` and `static-fileserver` templates from `https://github.com/spinframework/spin`,
  plus the template for each component language. See `../setup.md`.
- Node.js for a frontend built with npm, even when no component is written in JavaScript.

## Constraints & Resource Limits

- Files listed in `files` are packaged and deployed with the app. Report their total size with
  the component sizes, and fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits before judging app size.
- The fileserver sets `cache-control: max-age=60` by default. Set `CACHE_CONTROL` in the
  component `environment` to change it.

## Common Pitfalls

- Giving two components the same route. `spin add` defaults to `/...` for HTTP templates; pass
  `-v http-path=<route>` for every component after the first.
- Frontend build output written outside the `files` source directory, so `spin up` serves stale
  or missing assets.
- Hard-coding `http://localhost:3000` as the API base in the frontend; use relative `/api/...`.
- Putting API secrets in frontend code or build-time environment; they ship to the browser.

## See Also

- https://spinframework.dev/v4/spin-application-structure
- https://spinframework.dev/v4/build
- https://spinframework.dev/v4/http-trigger
- https://github.com/spinframework/spin-fileserver
