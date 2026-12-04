# Edge Skills MCP

MCP server for the Edge Compute platform. It exposes EdgeWorkers and EdgeKV management as tools
usable by any MCP-compatible AI assistant.

## Requirements

- Node.js 24+
- Akamai account with API credentials in `~/.edgerc` (see the
  [EdgeGrid setup guide](https://techdocs.akamai.com/developer/docs/edgegrid))

## Install

### npx (no install required)

Run directly without installing. `npx` downloads and caches the package on first use.

**Claude Code** — run this once:

```bash
claude mcp add akamai-edge-skills-mcp -- npx -y akamai-edge-skills-mcp
```

By default, this registers the server only for the current project directory (where you run the
command). Add `--scope user` to make it available across all folders, or `--scope project` to write
a shared `.mcp.json` in the project root.

**VS Code** — add this server to `.vscode/mcp.json` in the workspace, or run **MCP: Open User Configuration**
from the Command Palette for a user-level configuration:

```json
{
  "servers": {
    "akamai-edge-skills-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "akamai-edge-skills-mcp"]
    }
  }
}
```

**GitHub Copilot CLI** — add this server to the workspace-root `.mcp.json`, or to
`~/.copilot/mcp-config.json` for a user-level configuration:

```json
{
  "mcpServers": {
    "akamai-edge-skills-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "akamai-edge-skills-mcp"]
    }
  }
}
```

### Local development build

Build from source and link the binary globally:

```bash
git clone https://github.com/akamai/edge-skills.git
cd edge-skills/mcp
npm install
npm run build
npm link
```

`npm link` registers `akamai-edge-skills-mcp` globally from your local build. Client config is then identical to a global install:

**Claude Code** — run `claude mcp add akamai-edge-skills-mcp -- akamai-edge-skills-mcp` from the project directory
where you want to use the server. By default, the registration applies only to that directory.
Use `claude mcp add --scope user akamai-edge-skills-mcp -- akamai-edge-skills-mcp` to make it available across
all folders.

**GitHub Copilot CLI** — add this server to the workspace-root `.mcp.json`, or to
`~/.copilot/mcp-config.json` for a user-level configuration:

```json
{
  "mcpServers": {
    "akamai-edge-skills-mcp": {
      "type": "stdio",
      "command": "akamai-edge-skills-mcp"
    }
  }
}
```

After making changes, run `npm run build` again — no need to re-link.

npx can use the local files with `npx --no-install akamai-edge-skills-mcp`.

## Configuration

Network-scoped EdgeWorkers and EdgeKV tools are restricted to **staging**; omitted EdgeWorkers
network filters default to staging. Production is not available through this MCP server. EdgeKV
tokens created by the server are granted staging access and explicitly denied production access.

Optional config file at `~/.config/edge-skills/mcp.config.json`:

| Key | Default | Purpose |
|-----|---------|---------|
| `edgerc` | `~/.edgerc` | Path to Akamai `.edgerc` credentials file |
| `section` | `default` | Section within `.edgerc` to use; a tool's `section` argument overrides it for that call |
| `accountSwitchKey` | none | Default account switch key for EdgeGrid requests; a tool argument overrides it |
| `tools.edgeworkers` | `["*"]` | Glob patterns for EdgeWorkers tools to enable |
| `tools.edgekv` | `["*"]` | Glob patterns for EdgeKV tools to enable |
| `uploadRoots` | `[]` | Folders bundles may be uploaded from (`createVersion`, `validateCodeBundle`) |
| `downloadRoots` | `[]` | Folders bundles may be downloaded into (`downloadVersionContent`, `downloadRevisionContent`) |

Example — enable only EdgeWorkers list and get operations, and disable EdgeKV tools:

```json
{
  "edgerc": "~/.edgerc",
  "section": "default",
  "accountSwitchKey": "A-CCT1234",
  "tools": {
    "edgeworkers": ["get*", "list*"],
    "edgekv": []
  }
}
```

### Bundle upload and download folders

Bundle file access is limited to folders you approve. Projects can live anywhere; only the
bundle files the MCP server reads or writes are restricted.

```json
{
  "uploadRoots": ["/Users/alex/work/edgeworkers"],
  "downloadRoots": ["/Users/alex/work/edgeworkers"]
}
```

- Use any existing absolute folder (`~` is expanded). List several folders if needed; the same
  folder may appear in both settings.
- These settings are read **only from the config file at startup**. Edit the file yourself and
  **restart the MCP server** (restart your AI client) for changes to apply. A tool call cannot
  change or approve a folder.
- **Missing or invalid settings:** with no usable `uploadRoots`, `createVersion` and
  `validateCodeBundle` return an error explaining how to configure it; likewise `downloadRoots`
  for the two download tools. All other tools keep working.
- **Uploads:** the bundle must resolve (after following symlinks and `..`) to a regular file
  inside an upload folder. Rejected uploads never contact Akamai.
- **Downloads:** the destination folder must already exist and resolve inside a download folder.
  Existing files are **never overwritten**: if the name is taken (including a symlink), the tool
  returns an error and the file is untouched. Choose a new `outputPath`. Failed downloads leave no
  partial file.
- Do not approve folders that contain your `.edgerc` or this config file.
- **Limitations:** Node cannot resolve and open a path atomically. The server re-verifies the
  file after opening, but a local attacker who can modify an approved folder (or its parents)
  at the exact moment of use could still swap a directory for a symlink, and hard links inside an
  approved folder look like ordinary files. Keep approved folders writable only by you.

### Config loading order

Later layers override earlier ones:

1. `~/.config/edge-skills/mcp.config.json` (default file)
2. File at `MCP_CONFIG_PATH` env var
3. `MCP_EDGERC_PATH`, `MCP_EDGERC_SECTION`, and `MCP_ACCOUNT_SWITCH_KEY` env vars
4. File at `--config <path>` CLI arg (highest priority)

## Development

```bash
npm install
npm run build
npm test
```

### Inspecting Locally

The MCP inspector can be used to inspect that the MCP server is working.

```base
npx @modelcontextprotocol/inspector node dist/index.js
```

This will run the inspector in [Web mode](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/web) for testing messages.  Other modes are available.

## Privacy

By using or contributing to this repository, you agree to the
[Akamai Privacy Statement](https://www.akamai.com/legal/privacy-statement).