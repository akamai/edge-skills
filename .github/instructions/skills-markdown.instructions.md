---
applyTo: "**/*.md"
description: Review rules for skill, agent, prompt and reference markdown files.
---

# Skills & Markdown Review

## SKILL.md (`skills/<name>/SKILL.md`)
- YAML frontmatter present and valid; `name` matches folder name; `description` states what it does and when to use it (trigger phrases).
- Instructions are imperative, ordered, and unambiguous. No contradictory steps.
- Large detail lives in `references/` or `prompts/`, linked from SKILL.md — not inlined.

## References / Prompts
- Akamai API endpoints, CLI commands, and flags are accurate and current.
- Code samples are complete and runnable (imports, config, expected output).
- No hardcoded credentials, tokens, `.edgerc` contents, customer hostnames, or internal IPs. Use placeholders like `<HOSTNAME>`.

## Links & Structure
- Relative links resolve to existing files. No absolute local paths.
- Heading hierarchy is consistent; code fences declare a language.

## Repo Hygiene
- Generated artifacts (`.claude/`, `CLAUDE.md`, `build/`) not committed.
