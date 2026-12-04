# AGENTS.md — `references/` Authoring Guide

This file governs how agents and contributors add or update reference files in this directory.
Read this before creating or editing any file under `references/`.

---

## Purpose of `references/`

Reference files are loaded on demand by the `akamai-functions` skill. The skill reads `SKILL.md`
to find the right file for the user's goal, then loads only that file into context.

**Design goals:**
- Each file is self-contained — a reader with no prior context should understand it.
- Each file is self-describing — it tells the reader *when* to use it via `## Applies When`.
- `SKILL.md` is a thin dispatcher — it has a short description per file but not the full content.
- `SKILL.md` and `## Applies When` must stay in sync.
- Keep each file under roughly 1,500 tokens where possible. Split rather than grow past 3,000.

---

## File Categories

There are three categories. Use the correct template for each.

### 1. Platform API Reference

Documents the Akamai Functions platform surface — manifest, HTTP trigger, SDK entry points,
supported Spin features, and constraints.

**Location:** `references/` (top level)
**Current files:** `platform.md`
**Template:** [Platform API Reference Template](#platform-api-reference-template)

### 2. Tooling Guides

Describes tools and workflows: setup, project contract, testing, account and app management.

**Location:** `references/` (top level)
**Current files:** `setup.md`, `project-layout.md`, `management.md`
**Template:** [Tooling Guide Template](#tooling-guide-template)

### 3. Use-Case Patterns

Describes how to implement a specific use case as a Spin application on Akamai Functions.

**Location:** `references/patterns/` (always, no exceptions)
**Current files:** all `patterns/*.md` files
**Template:** [Use-Case Pattern Template](#use-case-pattern-template)

---

## Templates

### Platform API Reference Template

```markdown
# <Title>

<!-- Docs: <authoritative URL> -->

## Applies When
<!-- One paragraph: what scenario causes the skill to load this file. -->

## Overview
<!-- Brief description of the surface covered. -->

## <Component or API Name>
<!-- Repeat as needed. -->

## Constraints
<!-- Platform-level limits and unsupported features. Link to quotas; do not copy numbers. -->

## See Also
<!-- Authoritative doc links only. No invented URLs. -->
```

### Tooling Guide Template

```markdown
# <Title>

<!-- Docs: <authoritative URL> -->

## Applies When
<!-- One paragraph: what scenario causes the skill to load this file. -->

## Overview
<!-- What this tool/workflow does and when to use it over alternatives. -->

## Prerequisites
<!-- What must be installed or configured before following this guide. -->

## Key Commands / Workflow
<!-- Step-by-step. Number the steps. -->

## Configuration
<!-- Config files, environment variables, options. -->

## Troubleshooting
<!-- Common errors and their fixes. -->

## See Also
<!-- Authoritative doc links only. No invented URLs. -->
```

### Use-Case Pattern Template

```markdown
# <Title>

<!-- Docs: <authoritative URL> -->

## Applies When
<!-- Must match the "Use Case" column in the SKILL.md dispatch table for this file's row. -->

## Overview
<!-- What this pattern does. Key concepts. When to use it vs. alternatives. -->

## Components and Routes
<!-- Recommended components, HTTP routes, and why. -->

## Code Pattern
<!-- Minimal working skeleton with annotations. Real, authoritative code only; else TODO.
     Name the SDK version the code targets. -->

## Required Configuration
<!-- spin.toml entries (allowed_outbound_hosts, key_value_stores, variables), deploy-time
     variables, and anything the user must provision outside the app. -->

## Constraints & Resource Limits
<!-- Platform constraints specific to this pattern. Link to quotas; do not copy numbers. -->

## Common Pitfalls
<!-- Failure modes, security gotchas, local vs platform differences. -->

## See Also
<!-- Authoritative doc links only. No invented URLs. -->
```

---

## Rules

### Ask before guessing

If you do not have authoritative knowledge of a use case, API, or behavior:

- **Do not invent code**, SDK function names, `spin.toml` fields, `spin aka` flags, or limits.
- **Do not invent URLs** for the `See Also` section.
- Leave the section as a `<!-- TODO: ... -->` stub describing what needs to go there.
- Consult https://techdocs.akamai.com/akamai-functions/llms.txt and https://spinframework.dev/v4/
  before filling in.

Spin 4 SDKs are async (WASIp3). Some techdocs tutorials predate Spin 4. When they disagree, use
the Spin 4 documentation or SDK and note the difference.

### Keep `Applies When` and `SKILL.md` in sync

The `## Applies When` section in each pattern must describe the same scenario as the "Use Case"
column in the `SKILL.md` dispatch table for that file's row. When you update one, update the other.

### Location rules

| Category | Location |
|----------|----------|
| Platform API reference | `references/` |
| Tooling guide | `references/` |
| Use-case pattern | `references/patterns/` |

### Naming conventions

- File names are lowercase kebab-case: `key-value.md`, `outbound-http.md`
- All files use the `.md` extension

---

## Adding a New Reference File

1. Determine the category (Platform API / Tooling / Use-Case Pattern).
2. Choose the correct template and location.
3. Create the file with all section headings present, even if sections are stubs.
4. Add a row to the matching table in `SKILL.md`. For a use-case pattern:
   ```markdown
   | <short goal name> | <one-line use case description> | `references/patterns/<file>.md` |
   ```
5. Verify the `## Applies When` in the new file matches the table row.
6. Do not fill in any section with invented content — stubs with `<!-- TODO: -->` are correct.
