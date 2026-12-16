# Contributing to akamai-edge-skills-mcp

Contribution rules for the MCP server in this folder. See the repository-level
[CONTRIBUTING.md](../CONTRIBUTING.md) for general guidelines (issues, pull requests, commit messages).

## Package purpose

MCP server that exposes Edge Compute APIs (EdgeWorkers and EdgeKV) as tools for AI assistants. Installed via NPX, communicates over stdio transport.

## Source layout

```text
src/
├── index.ts                   # Server entry: parse args, load config, register tools, connect transport
├── config.ts                  # McpConfig type + loadConfig() — single source of truth for config
├── tools/
│   ├── types.ts               # ToolDefinition and ToolSet interfaces
│   ├── hello.ts               # hello_world tool (always registered)
│   ├── register.ts            # registerTools() — glob-based tool filtering and registration
│   ├── edgeworkers/index.ts   # EdgeWorkers ToolDefinition[]
│   └── edgekv/index.ts        # EdgeKV ToolDefinition[]
└── __tests__/
    ├── hello.test.ts
    ├── config.test.ts
    └── register.test.ts
```

## Commands

Run the commands below from this directory (`mcp/`). From the repository root, use
`npm --prefix mcp run <script>` (for example, `npm --prefix mcp run build`).

```bash
npm run build       # compile TypeScript to dist/
npm run dev         # watch mode via tsx (no compile step)
npm test            # run tests with vitest
npm run test:watch  # vitest watch mode
npm run lint        # ESLint — must produce zero warnings
npm run typecheck   # tsc --noEmit — type-check without emitting
```

All of these must pass before opening a PR.

## Publishing

The [publish workflow](../.github/workflows/publish-mcp.yml) runs when the version in
`mcp/package.json` changes on `main`. It tests and builds the server, publishes the version to
npm if it does not already exist, then publishes metadata to the
[MCP Registry](https://registry.modelcontextprotocol.io/). After both succeed, it tags the workflow
commit as `mcp-<version>`. Dry runs do not create tags. The workflow derives both versions in
`server.json` from `package.json`; keep the server name and npm identifier in sync with
`package.json`. The MCP Registry hosts metadata, not the npm package itself.

The workflow uses GitHub OIDC for both registries; it needs no npm token or MCP Registry secret.

For releases, update the version in `mcp/package.json` and merge to `main`. npm and
MCP Registry versions are immutable: use a new version for changes. If a run fails after npm
publishes, rerun it or manually dispatch the workflow on `main`; existing npm versions are
skipped, and an identical active MCP Registry version is accepted. An existing npm version is
not compared to the current source, so verify it is the intended release before retrying. Otherwise
a manually dispatched run could tag a commit that does not match the existing npm package. An
existing tag pointing to a different commit causes the workflow to fail rather than move it. The
workflow uses `npm install` because this project does not commit a lockfile.

GitHub OIDC authenticates as the repository owner, allowing this repository to publish under
`io.github.akamai/` without an individual GitHub organization Owner login. Restrict changes to
the default branch and Actions permissions appropriately: registry OIDC permissions can cover
the organization namespace, not just this server. See the MCP Registry
[authentication](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx)
and [OIDC permissions discussion](https://github.com/modelcontextprotocol/registry/issues/1920).

## TypeScript rules

- **strict mode is on** — no escape hatches
- **No `any`** — use `unknown` and narrow. If `any` is truly unavoidable, add a comment explaining why
- **`unknown` in catch blocks** — never `catch (e: any)`, always `catch (e: unknown)` and narrow before use
- **Explicit return types on all exported functions** — the compiler can infer, but explicit types document intent and catch accidental signature changes
- **No `as` type assertions without a comment** — if you cast, explain why the cast is safe
- **`exactOptionalPropertyTypes` is on** — don't assign `undefined` to optional properties; omit them instead

## Adding a tool

Tools within a section are organized as a `ToolSet` object in a single flat file per section (e.g. `src/tools/edgeworkers/activations.ts`). Each file exports one named `ToolSet` constant; the internal tool factory functions are module-private.

1. Add a module-private factory function and register it in the `all` array in `src/tools/edgeworkers/<section>.ts`:

```typescript
import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult } from "../../utils/client.js";

const getSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  activationId: z.number().describe("The activation ID"),
});

function getActivation(config: McpConfig): ToolDefinition {
  return {
    name: "getActivation",   // name drives glob filtering — choose deliberately
    description: "...",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, activationId } = getSchema.parse(input);
        // receive McpConfig via closure — never read config files directly
        const result = await edgegridRequest(config, "GET", `/edgeworkers/v1/ids/${edgeWorkerId}/activations/${activationId}`);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Activations: ToolSet = {
  all: (config) => [
    // ... existing tools ...,
    getActivation(config),
  ],
};
```

2. Add the new factory function to the `all` array so it is included automatically.

3. Tool names follow camelCase verb-noun convention: `getEdgeworker`, `listEdgeworkers`, `createEdgeworker`, `deleteEdgeworker`. The name is what users put in glob patterns — be consistent.

4. Add a test in `src/__tests__/` covering the handler directly (no server required).

## Adding a tool section

1. Add the key to `ToolsConfig` in `src/config.ts` with default `["*"]`
2. Create `src/tools/<section>/<section>.ts` with module-private factory functions and an exported `const <Name>: ToolSet` with an `all(config)` array
3. Create `src/tools/<section>/index.ts` calling `<Name>.all(config)` and exporting `<section>Tools: ToolDefinition[]`
4. Import and add the section to `SECTIONS` in `src/tools/register.ts`
5. Document the new section in `README.md` config table

## Config loading rule

Tools must never read config files directly. `loadConfig()` in `src/config.ts` is the only place config is loaded. Pass `McpConfig` as a parameter to anything that needs it. This keeps tools testable without filesystem dependencies.

## hello_world tool

`hello_world` is always registered regardless of config. Do not add it to any section array. It exists solely to verify the server is running — keep it trivial.
