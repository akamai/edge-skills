# AGENTS.md - EdgeWorkers Prompt Template Authoring Guide

This directory contains prompt templates that the `akamai-edgeworkers` skill fills and
passes to general-purpose subagents. These files are not standalone agent definitions.

## File Format

Use lowercase kebab-case filenames ending in `-prompt.md`. Do not add agent registration
frontmatter such as `name`, `tools`, or `model`.

Each dispatch template must contain:

1. A title identifying it as a prompt template.
2. A short purpose statement.
3. Explicit dispatch preconditions owned by the calling skill.
4. A suggested subagent description.
5. A fenced `text` block containing the complete prompt payload.
6. Uppercase `[SLOT]` placeholders for context the caller must supply.
7. A fixed output format and a summary of what the subagent returns.

## Template Rules

- Write runtime-neutral dispatch instructions. Do not name a harness-specific subagent tool.
- State that all slots must be filled before dispatch. Use an explicit value such as `none`
  or `not applicable` instead of leaving a slot unresolved.
- Keep user questions and approvals in `../SKILL.md`. A subagent cannot pause to ask the
  user; it must return `Status: Blocked` when a required decision is missing.
- Give the subagent only the context needed for its responsibility. Do not ask it to repeat
  requirement discovery or decisions already made by the calling skill.
- Keep all source-implementation instructions in `implementer-prompt.md` and all tooling and
  unit-testing instructions in `tester-prompt.md`. Do not mix them.
- Include calibration that defines when the work is complete and discourages scope growth.
- Make output formats concrete enough for the calling skill to decide the next dispatch.

## Shared Guardrails

- Require the subagent to read repository instructions applicable to every changed file.
- Use `../references/patterns/*.md` only when its dispatch description matches the task.
- Do not invent EdgeWorkers APIs, limits, configuration, commands, or URLs. Use a TODO when
  authoritative information is unavailable.
- Make the smallest correct change and preserve unrelated worktree changes.
- Never expose credentials, tokens, `.edgerc` contents, or secret Property Manager values.
- Keep implementation and unit testing in separate subagents, with testing dispatched only after user confirmation; keep deployment separate.
- Require new projects to follow `../references/project-layout.md`.
- Report commands and tools run, their results, and anything not verified.
