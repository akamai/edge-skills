# Build-Time Data Snapshots

<!-- Docs:
https://github.com/akamai-developers/akamai-functions-samples/tree/main/samples/large-scale-redirects
https://github.com/bytecodealliance/wizer
https://github.com/bytecodealliance/ComponentizeJS
https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
-->

## Applies When

User wants to serve large, read-only data — redirect maps, lookup tables, allowlists — that
changes no more than a few times an hour, for example tens of thousands of redirects. The data is
baked into the component at build time and updated by redeploying, manually or from CI/CD.

## Overview

Spin creates a fresh instance for every request, so data parsed in the handler is parsed on every
request. Pre-initialization runs the loading code once at build time and snapshots the instance's
memory into the `.wasm` with [Wizer](https://github.com/bytecodealliance/wizer). Each request then
starts with the data already in memory, with no KV read or parse. This reduces end to end latency as data is returned without additional API calls.

Choose this pattern when:

- Data changes no more than a few times an hour.
- The app never writes the data at runtime.
- The snapshot fits the app size limit.

This is the recommended approach for large read-only sets such as redirect maps. Redeploying
does not have to be manual. A CI/CD pipeline can run `spin build` and `spin aka deploy` on every
commit to the data file (see
https://techdocs.akamai.com/akamai-functions/docs/deploy-using-github-actions). To serve the Function on the customer's hostname, put
a property in front of it (`property-integration.md`).

Use Functions KV (`key-value.md`) or EdgeWorkers with EdgeKV when the user does not want to manage data changes via deploys, when data changes more often
than a few times an hour, or when data changes must take effect without a build and deploy. Use EdgeWorkers when the lookup
needs Akamai request context such as geolocation. If the set fits within EdgeWorkers bundle and initialization limits and
p99 latency is critical, an EdgeWorker in-bundle table avoids the hop from the edge to the Function. For sets in between, the
choice is a customer-specific tradeoff; the `akamai-edge-routing` skill's `references/redirect-routing.md` covers it.

## Components and Routes

One component on `/...`. The data pipeline:

1. **Source:** a human-editable data file in the repo, for example `redirects.txt` with lines of
   `source target [status]`.
2. **Validate and encode:** a host-side build script checks the data and writes a compact form to
  a gitignored build directory. The source file is never rewritten. Validation depends on the
  data type; for a redirect map, check syntax, duplicate sources, loops, and status codes in
  301, 302, 303, 307, or 308. For example, the Rust large scale redirects sample at https://github.com/akamai-developers/akamai-functions-samples/tree/main/samples/large-scale-redirects has a `rules-manager` which transforms KV pairs into optimized data types and does validation.
3. **Snapshot:** the build compiles the component and snapshots the encoded data.
4. **Serve:** the handler only does lookups.

`spin build` must run every step, so a build alone produces a complete artifact.

### Update-and-redeploy script

Create a script for the user to run to add a new entry to the data. The script should validate the new data, build the Spin app, and deploy it. The script could be run from CI or manually.

## Code Pattern

**Rust:** For a Rust app using Wizer, Use a `wasi` crate version compatible with the WASI HTTP 0.2 bindings. The example below is for a large scale redirect scenario which uses `wasi=0.14.2`. The Rust path does not use `spin-sdk` or the `http-rust` template.

```rust
use std::sync::OnceLock;

static SOURCES: OnceLock<fst::Map<Vec<u8>>> = OnceLock::new();

// Runs once, inside `wizer`, at build time. Only WASI is available: read files from
// directories passed with `--dir`, and arguments from stdin. No Spin host APIs, no network.
#[export_name = "wizer.initialize"]
pub extern "C" fn init() {
    let bytes = std::fs::read("sources.fst").expect("read sources.fst");
    SOURCES.set(fst::Map::new(bytes).expect("valid FST")).unwrap();
}

struct Handler;
impl wasi::exports::http::incoming_handler::Guest for Handler {
    fn handle(req: wasi::http::types::IncomingRequest, out: wasi::http::types::ResponseOutparam) {
        // Look up the path from req.path_with_query(); never unwrap request-derived data.
    }
}
wasi::http::proxy::export!(Handler);
```

```bash
# build.sh: compile, then snapshot. wasm-opt is optional.
cargo build --target wasm32-wasip1 --release -p <crate>
wizer --allow-wasi --wasm-bulk-memory true --dir . -o app.wasm \
  target/wasm32-wasip1/release/<crate>.wasm
```

```toml
[component.redirects]
source = "app.wasm"
allowed_outbound_hosts = []
[component.redirects.build]
command = "<encode step> && ./build.sh"
watch = ["src/**/*.rs", "Cargo.toml", "build.sh", "redirects.txt"]
```

**JavaScript:** needs nothing beyond the template. Wizer comes with `componentize-js`.

## Constraints & Resource Limits

- App size is the limit you hit first. It is the only limit you can check before deploying:
  measure the `.wasm` after `spin build` and compare it with the quotas page. Do not estimate.
- In JavaScript, about 5–6 MB of rule text is the practical ceiling; that is roughly 100,000 short redirects. Above that, or when size headroom matters, use Rust with a compact encoding.

## See Also

- https://github.com/akamai-developers/akamai-functions-samples/tree/main/samples/large-scale-redirects
- https://github.com/bytecodealliance/wizer
- https://github.com/bytecodealliance/ComponentizeJS
- https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
