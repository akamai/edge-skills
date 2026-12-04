---
applyTo: "**/*.py"
description: Python code style, error handling, logging, testing.
---

# Python Review

## Style
- PEP 8; type hints on public functions; f-strings over `%`/`.format()`.
- No unused imports/variables, wildcard imports, or mutable default arguments.

## Error Handling
- Catch specific exceptions; no bare `except:` or silent `pass`.
- Validate external input (CLI args, API responses, files) at boundaries.
- Set timeouts on network calls; handle non-2xx responses explicitly.

## Security
- No hardcoded secrets; read from env vars or `.edgerc`.
- No `shell=True` with untrusted input, no `eval`/`exec`, no `verify=False`.
- Use parameterized paths/queries; avoid path traversal.

## Logging
- Use `logging`, not `print`, in library code. Never log secrets or tokens.

## Testing
- New logic has tests (pytest). Mock network calls. Cover error paths.
