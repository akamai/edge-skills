---
description: Git commands for local code review.
---

# Git Commands for Local Review

Read-only commands only. Never commit, reset, checkout, stash, or push during review.

- Current branch: `git rev-parse --abbrev-ref HEAD`
- Base branch: `git merge-base HEAD origin/develop`
- Commits to review: `git log --oneline <base>..HEAD`
- Changed files: `git diff --name-status <base>..HEAD`
- Full diff: `git diff <base>..HEAD`
- Single file diff: `git diff <base>..HEAD -- <path>`
- File at base: `git show <base>:<path>`
