# Utils

## Responsibility

Shared **pure utility functions** used across execution modules. No domain-specific scheduling logic belongs here.

## Planned modules

| Module | Purpose |
|--------|---------|
| `dates.js` | Local date keys, week boundaries, add days (timezone-safe). |
| `time.js` | Minutes ↔ time strings, overlap detection, window math. |
| `clone.js` | Deep clone for immutable pipeline stages. |

## Design rules

- Functions must be side-effect free.
- Prefer mirroring proven helpers from `src/services/normalization.js` and `src/services/dayPlanner.js` during migration, then consolidate here.
- Utils must not import from `scheduling/`, `scoring/`, or `engine/`.

## Current status

Minimal implementations sufficient for future internal use. No imports from legacy services yet.
