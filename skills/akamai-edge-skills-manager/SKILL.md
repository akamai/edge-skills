---
name: akamai-edge-skills-manager
description: |
  Check and manage tagged releases of the Edge Compute skill pack. Use this skill when a user
  asks whether the pack has updates, what release tags are available, which tag each installed
  skill uses, whether installed skill content matches its recorded ref or default branch, how to
  update or roll back all or selected project or global skills, or which MCP version a release
  expects. This skill never targets a Git branch.
---

# Akamai Edge Skills Manager

Manage installed edge-skills skills by release tag. Project and global installations have separate
lockfiles and may contain the same skill at different refs. Do not use the MCP server to manage
this skill pack.

Follow [the release workflow](references/release-workflow.md) for status checks, tag validation,
release-note handling, selective updates and rollbacks, removals, and MCP version reporting.

## Rules

- Manage project and global skills as separate scopes. Never change MCP client configuration.
- Ask which scope to change when the user has not specified project, global, or both. Do not
  change both scopes implicitly.
- Only update or roll back to an existing Git tag. Never use `main`, `master`, `develop`, a branch,
  or a moving ref as the target of a pack operation.
- Ask before running any command that installs, removes, or changes skills. Show the exact skills,
  tag, and commands in the proposed plan first.
- Do not edit either lockfile by hand. Re-read the relevant lockfile(s) after changes and report
  the refs they record.
- Report each skill's recorded ref separately within its scope. Do not combine project and global
  installations or assume all installed skills share a version.
- Compare the recorded hash and installed content with the exact remote ref; when `ref` is absent,
  compare with the resolved default branch. Do not call a skill non-comparable only because it is
  unpinned, and do not treat a content hash as proof of a release tag.
- Use the pinned `skills@1.9.0` CLI and follow the release workflow's portable v2 Node.js hashing
  procedure. Sort paths by UTF-8 bytes with `Buffer.compare`, never `String.localeCompare()` or
  shell sorting. Distinguish legacy v1 hashes before comparing. Verify the procedure and report the
  recorded and recomputed hashes before declaring a lock mismatch; do not recommend reinstalling
  or repairing metadata based on an unverified mismatch.
- Missing release notes are informational only; they do not prevent status checks or updates.
- Include a `Needs update` column in the final per-skill summary, with an explicit target and
  reason. Distinguish verified updates from local changes, lock-only differences, and unavailable
  comparisons; never use a hash mismatch alone as proof that an update is needed.
- Leave MCP unchanged unless the user asks for update instructions. Never claim its running version
  from a configuration that only specifies an unpinned npm package.
