# AGENTS.md — `references/` Authoring Guide

This file governs how agents and contributors add or update reference files in this directory.
Read this before creating or editing any file under `references/`.

---

## Purpose of `references/`

Reference files are loaded on demand by the `akamai-edgeworkers` skill. The skill reads
`SKILL.md` to find the right file for the user's goal, then loads only that file into context.

**Design goals:**
- Each file is self-contained — a reader with no prior context should understand it.
- Each file is self-describing — it tells the reader *when* to use it via `## Applies When`.
- `SKILL.md` is a thin dispatcher — it has a short description per file but not the full content.
- `SKILL.md` and `## Applies When` must stay in sync.

---

## File Categories

There are three categories. Use the correct template for each.

### 1. Platform API Reference

Documents the EdgeWorkers JavaScript API surface — lifecycle, handler signatures, built-in objects.

**Location:** `references/` (top level)
**Current files:** none
**Template:** [Platform API Reference Template](#platform-api-reference-template)

### 2. Tooling Guides

Describes tools and workflows: testing, deploying, debugging.

**Location:** `references/` (top level)
**Current files:** `project-layout.md`, `testing-with-mocks.md`, `techdoc-clarifications.md`
**Template:** [Tooling Guide Template](#tooling-guide-template)

### 3. Use-Case Patterns

Describes how to implement a specific use case with EdgeWorkers code.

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
<!-- One paragraph: what scenario causes the skill to load this file. If SKILL.md dispatches
     directly to this file, it must match that dispatch description. -->

## Overview
<!-- Brief description of the API surface covered. -->

## <Component or Handler Name>
<!-- Repeat as needed: one section per component or handler. -->
<!-- For each: when it fires, signature, capabilities, limitations. -->

## Shared API Objects
<!-- Objects/interfaces available across multiple handlers. -->

## Constraints
<!-- Platform-level limits, read-only fields, unavailable APIs per phase. -->

## See Also
<!-- Authoritative doc links only. No invented URLs. -->
```

### Tooling Guide Template

```markdown
# <Title>

<!-- Docs: <authoritative URL> -->

## Applies When
<!-- One paragraph: what scenario causes the skill to load this file. If SKILL.md dispatches
     directly to this file, it must match that dispatch description. -->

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
<!-- One paragraph: what problem or goal triggers loading this file. Must match the
     "Use Case" column in the SKILL.md dispatch table for this file's row. -->

## Overview
<!-- What this pattern does. Key concepts. When to use it vs. alternatives. -->

## Applicable Event Handlers
<!-- Which of onClientRequest / onOriginRequest / onOriginResponse / onClientResponse /
     responseProvider are used, and why each one is involved. -->

## Code Pattern
<!-- Minimal working skeleton with annotations. -->
<!-- Must be real, authoritative code — not invented. If unsure, leave as TODO. -->

## Required Akamai Configuration
<!-- Property Manager rules, product prerequisites, EdgeKV setup, variables needed
     outside the JavaScript code itself. -->

## Constraints & Resource Limits
<!-- Execution time, CPU, memory, subrequest count, payload size limits specific to
     this pattern. -->

## Common Pitfalls
<!-- Failure modes, cache interaction issues, security gotchas, known bugs. -->

## See Also
<!-- Authoritative doc links only. No invented URLs. -->
```

---

## Rules

### Ask before guessing

If you do not have authoritative knowledge of a use case, API, or behavior:

- **Do not invent code**, API method names, property names, or configuration values.
- **Do not invent URLs** for the `See Also` section.
- Leave the section as a `<!-- TODO: ... -->` stub describing what needs to go there.
- Ask the user or consult the official Akamai EdgeWorkers documentation before filling in.

This rule exists because a plausible-sounding but wrong API name or code pattern is
worse than an honest stub. Agents reading this file will trust its content.

### Keep `Applies When` and `SKILL.md` in sync

The `## Applies When` section in each file must describe the same scenario as the
"Use Case" column in the `SKILL.md` dispatch table for that file's row.

When you update one, update the other.

### Location rules

| Category | Location |
|----------|----------|
| Platform API reference | `references/` |
| Tooling guide | `references/` |
| Use-case pattern | `references/patterns/` |

There are no exceptions to where use-case pattern files live.

### Naming conventions

- File names are lowercase kebab-case: `cache-key.md`, `bot-fraud-protection.md`
- Exception: `API-gateway.md` preserves the capitalisation of "API"
- All files use the `.md` extension

---

## Adding a New Reference File

1. Determine the category (Platform API / Tooling / Use-Case Pattern).
2. Choose the correct template and location.
3. Create the file with all section headings present, even if sections are stubs.
4. For a use-case pattern, add a row to the `SKILL.md` dispatch table:
   ```markdown
   | <short goal name> | <one-line use case description> | `references/patterns/<file>.md` |
   ```
5. Verify the `## Applies When` in the new file matches the "Use Case" column in the table.
6. Do not fill in any section with invented content — stubs with `<!-- TODO: -->` are correct.

---

## What NOT to Do

- Do not create files at the wrong location (e.g. use-case pattern files at `references/` top level).
- Do not write invented API method names, parameter names, or code that you cannot verify.
- Do not write invented documentation URLs.
- Do not merge categories (e.g. a file that is both a tooling guide and a use-case pattern).
- Do not add content to `SKILL.md` beyond the dispatch table — use-case descriptions belong in reference files.
- Add use-case pattern files to the `SKILL.md` dispatch table. Shared platform and tooling
  references may instead be linked from the skill workflow that uses them.
