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
