# Testing EdgeWorkers with `edgeworkers-mocha-mocks`

## Applies When

Writing or modifying unit tests for any EdgeWorker under the canonical project contract
(`references/project-layout.md`) that use the `edgeworkers-mocha-mocks` package. Read this file
during test/stub generation, not only during initial project scaffolding.

## Overview

Instructions for creating effective mocha framework unit tests for Edgeworkers

The official `edgeworkers-mocha-mocks` package (resolved via the Babel module-resolver root
`node_modules/edgeworkers-mocha-mocks/__mocks__`) provides bare-import mocks for every EdgeWorkers
built-in. Most of these mocks are **non-functional stubs by default** — they exist so imports
resolve under Node/Mocha, not so the code under test actually runs correctly out of the box. Tests
must explicitly rebind the specific mock behaviors they exercise before assertions will pass.

Treat the guidance below as required, not optional.

## 1. Mocks should be based on the latest mock framework available at https://www.npmjs.com/package/edgeworkers-mocha-mocks

## 2. module-resolver aliases apply only to EdgeWorkers built-in specifiers; never add an alias entry for a vendored/bundled dependency name.

## 3. Streams, `create-response`, and `text-encode-transform` mocks require explicit rebinding

- `streams`' mock `ReadableStream` class returns a fixed `pipeThrough` stub that always returns
  `this` (ignoring the argument) and a `getReader` stub with no default return value (calling it
  yields `undefined`, not a working reader). `TransformStream` and `WritableStream` are
  `sinon.stub()`s that return a plain `{}` unless reconfigured.
- `text-encode-transform`'s `TextEncoderStream`/`TextDecoderStream` are `sinon.stub()`s that return
  a plain `{}` by default — they do not decode or encode anything until rebound.
- `create-response`'s `createResponse` is a bare `sinon.stub()` with no default return value —
  calling it returns `undefined` unless a test configures a fake implementation.
- The mock `Request` class (from the bare `request` import) sets `this.body` to a `new
ReadableStream()` from the same non-functional mock — it is not a real stream. It also exposes
  `getHeaders`, `setHeader`, etc. as bare `sinon.stub()`s with no default return.

**Required pattern:** in a `beforeEach` (or equivalent setup), rebind every EdgeWorkers stream/
response-construction stub actually exercised by the test to real `node:stream/web` behavior. For
any test needing a real, working request body, explicitly assign `request.body` to a real stream
instance (do not rely on the constructor default), and for a "missing body" test explicitly set
`request.body = undefined` rather than assuming the default is falsy.

**`sinon.restore()` does not reset rebound behavior between tests.** Every export in
`edgeworkers-mocha-mocks/__mocks__/*.js` (e.g. `createResponse`, `TransformStream`,
`TextEncoderStream`) is a standalone `sinon.stub()` — it does not wrap or replace a method on an
object. `stub.restore()` (and therefore the default-sandbox `sinon.restore()`) only undoes that
kind of object-method replacement; called on a standalone stub it is a no-op, so a `.callsFake()`
configured in one test silently carries over into the next unless the stub's history and behavior
are explicitly cleared. In `afterEach`, call `resetHistory()` and `resetBehavior()` (or `reset()`,
which does both) on every stub the test rebound, in addition to (or instead of) `sinon.restore()`:

```javascript
import { createResponse } from "create-response";
import { TransformStream as EdgeTransformStream } from "streams";
import {
  TextDecoderStream as EdgeTextDecoderStream,
  TextEncoderStream as EdgeTextEncoderStream,
} from "text-encode-transform";
import { ReadableStream } from "node:stream/web";
import sinon from "sinon";

beforeEach(() => {
  EdgeTransformStream.callsFake(
    (transformer) => new globalThis.TransformStream(transformer),
  );
  EdgeTextDecoderStream.callsFake(() => new globalThis.TextDecoderStream());
  EdgeTextEncoderStream.callsFake(() => new globalThis.TextEncoderStream());
  createResponse.callsFake((status, headers, body = "") => ({
    status,
    headers,
    body,
  }));
});

afterEach(() => {
  createResponse.reset();
  EdgeTransformStream.reset();
  EdgeTextDecoderStream.reset();
  EdgeTextEncoderStream.reset();
});

// Real, working request body for a success-path test:
request.body = new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode("<html>...</html>"));
    controller.close();
  },
});

// Explicit missing-body test:
request.body = undefined;
```

Only rebind the specific built-ins the test under construction actually pipes through; do not
blanket-rebind every mock in every test file if a test does not exercise that module.

## 4. Some mocked modules export extra named `mock*` stubs — use those where listed; other stubs are imported by their direct export names

Only the exports listed below have `mock*` (or `mock_*`) aliases. Stubs not listed — e.g.
`TransformStream`, `WritableStream`, `TextEncoderStream`, `TextDecoderStream`, `createResponse` —
have no alias and are imported by their direct export names (see section 3).

- `request` exports `mockRespondWith`, `mockGetVariable`, `mockSetVariable`, `mockGetHeader`,
  `mockSetHeader`, `mockAddHeader`, `mockRemoveHeader`, `mockGetHeaders`, `mockRoute`, `mockJson`,
  `mockText`, `mockArrayBuffer`, `mockWasTerminated`.
- `crypto` exports `mock_crypto_subtle_digest`, `mock_crypto_subtle_importKey`,
  `mock_crypto_subtle_encrypt`, `mock_crypto_subtle_decrypt`, `mock_crypto_subtle_sign`,
  `mock_crypto_subtle_verify`, `mock_crypto_getRandomValues`, `mock_pem2ab`.
- `encoding` exports `mock_TextEncoder_encode`, `mock_TextDecoder_decode`, `mock_base64_decode`,
  `mock_base64_encode`, `mock_base64url_decode`, `mock_base64url_encode`.
- `streams` exports `mock_ReadableStream_cancel`, `mock_ReadableStream_getReader`,
  `mock_ReadableStream_pipeTo`, `mock_ReadableStream_tee`, `mockCompressionStream`,
  `mockDecompressionStream`.
- `create-response` and `text-encode-transform` have no `mock*` aliases; use `createResponse`,
  `TextEncoderStream`, and `TextDecoderStream` directly.

Import these named stubs directly (bare import from the same specifier, e.g.
`import { mock_crypto_subtle_sign } from "crypto"`) to configure `.callsFake()`/`.resolves()`
behavior and to assert `.calledWith(...)`/`.callCount`. Check the installed package's
`__mocks__/*.js` source for the current list before assuming a given method has a `mock*` export.

## 5. A `.d.ts` ambient shim augmenting a bare EdgeWorkers import must stay ambient — do not add a top-level `import` to it

Keep the shim file free of top-level `import`/`import type` statements so it remains ambient.
Reference any external type inline at the point of use instead, for example
`import("sinon").SinonStub` as the declared type of a named mock export.

```typescript
declare module "request" {
  export default class Request {
    body: unknown;
    [key: string]: unknown;
  }

  // Correct: inline type reference, no top-level import.
  export const mockGetVariable: import("sinon").SinonStub;
  export const mockRespondWith: import("sinon").SinonStub;
}
```

## 6. JavaScript projects with `checkJs` need a local `.d.ts` shim only for bare imports the official types package does not cover

If the project depends on `@types/akamai-edgeworkers` (as required by `references/project-layout.md`),
that package already declares `declare module` ambient types for most EdgeWorkers built-ins,
including `create-response`, `http-request`, `streams`, `text-encode-transform`, `log`, `cookies`,
`crypto`, `encoding`, `url-search-params`, and `html-rewriter` — `tsc`/`checkJs` resolves bare
imports of those names without any project-local shim. Check
`node_modules/@types/akamai-edgeworkers/index.d.ts` for the current list before assuming a module
needs one.

A local shim is still needed for bare imports that `edgeworkers-mocha-mocks` provides but
`@types/akamai-edgeworkers` does not declare — as of this writing, `request` (the mock `Request`
class default-exported from the bare `request` specifier) is the confirmed gap. Without a shim for
those specific modules, `npm run typecheck` fails only on the undeclared import, not on every bare
EdgeWorkers import.

Add a local declaration file (for example `types/edgeworker-builtins.d.ts`, included by
`tsconfig.json`) declaring only the modules actually imported by the project that the official
types package omits. Keep declared shapes minimal and honest — do not invent methods or properties
beyond what the project uses and what the official docs confirm. Example:

```typescript
declare module "request" {
  export default class Request {
    body: unknown;
    [key: string]: unknown;
  }
}
```

Add this file during initial scaffolding (alongside `tsconfig.json`), not as a reactive fix after
the first `typecheck` failure. Confirm which modules genuinely need it by checking the official
types package first, rather than pre-declaring every bare EdgeWorkers import.

### `checkJs` needs explicit casts where mock stub types and official runtime types disagree

Under `checkJs`, an import like `import { createResponse } from "create-response"` resolves to the
_official_ `@types/akamai-edgeworkers` function signature, not to a `SinonStub` type — even though
the value actually bound at test time (via the Babel module-resolver alias) is a
`sinon.stub()`. Calling `.callsFake()`, `.resolves()`, `.rejects()`, `.callCount`, or `.firstCall`
on that import fails type checking because those members do not exist on the declared function
type. Cast the imported binding to `sinon.SinonStub` (or a narrower stub type) at the point of use
in the test, rather than widening or duplicating the production module's ambient declaration:

```javascript
import sinon from "sinon";

/** @type {sinon.SinonStub} */
const createResponseStub = /** @type {*} */ (createResponse);
```

The same mismatch can appear at a stream boundary in production source: piping a real
`node:stream/web` stream through `new TransformStream(...)` where the declared parameter/return
types come from `@types/akamai-edgeworkers` may need a narrow, explicit cast at that single call
site — do not relax `tsconfig.json` compiler strictness project-wide to work around one boundary.

## 7. Expected `createResponse` mock shape for response assertions

Once `createResponse` is rebound per §1, its fake should return a plain object shaped like:

```javascript
{ status: number, headers: Record<string, string | string[]>, body?: string | ReadableStream }
```

Write response assertions against exactly this shape (`response.status`, `response.headers`,
`response.body`) rather than guessing at alternate property names (`responseHeaders`,
`responseBody`, `data`, etc.) or writing defensive code that probes multiple possible shapes. If a
test needs to read a streamed body, drain it with a small `ReadableStream` reader helper and decode
with `TextDecoder`; do not assume the body is a string unless the code under test only ever returns
a string body.

## 8. Pin `@babel/runtime` to the same major version as the rest of the Babel toolchain

`references/project-layout.md` calls for "compatible current versions" of the Babel packages that
run tests (`@babel/core`, `@babel/preset-env`, `@babel/preset-typescript`, `@babel/register`,
`babel-plugin-module-resolver`, and `@babel/plugin-transform-runtime`'s runtime dependency
`@babel/runtime`). An unconstrained install can resolve `@babel/runtime` to a new major version
(e.g. 8) while the rest of the toolchain stays on v7, which breaks `npm test` at runtime with an
error such as `Package subpath './regenerator' is not defined by "exports"` — `mocha` fails to even
collect tests, with no test-code defect involved. Pin `@babel/runtime` to the same major version as
`@babel/core` and the other Babel dev dependencies in `package.json`, and re-run `npm test` after
any Babel-related dependency update to confirm the toolchain still starts.

## See Also

- https://github.com/akamai/edgeworkers-unittest/tree/main/mocha
- `references/project-layout.md`
