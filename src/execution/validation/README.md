# Validation

## Responsibility

Validate **inputs and invariants** before and after scheduling. Validation should fail fast with structured errors/warnings rather than producing silently broken schedules.

## Planned checks

| Module | Checks |
|--------|--------|
| `validateScheduleInput.js` | Required fields, date ranges, non-negative durations, task ID uniqueness. |
| `validateConstraints.js` | Working hours sanity, weekly cap > 0, buffer ≤ slot size. |
| `validateScheduleOutput.js` | No overlapping hard commitments, blocks within day bounds, task references exist. |

## Output shape (intended)

```js
{
  valid: boolean,
  errors: [{ code: string, message: string, path?: string }],
  warnings: [{ code: string, message: string }],
}
```

## Current status

Implemented validation passes (see `passes/`). Run via `validateExecutionContext(context)`.

| Pass | Module | Purpose |
|------|--------|---------|
| Duplicate IDs | `duplicateIds.js` | Duplicate task/project/commitment IDs |
| Impossible constraints | `impossibleConstraints.js` | Invalid working hours, buffer, caps |
| Completed tasks | `completedTasks.js` | Info notes for completed tasks |
| Dependency integrity | `dependencyIntegrity.js` | Missing deps, cycles, unmet deps → blocked |
| Missing durations | `missingDurations.js` | Flag `needsDuration` + warn — never estimates |
| Invalid deadlines | `invalidDeadlines.js` | Clear/normalize bad due dates |

## Relationship to other stages

- Runs **before** `scheduling/` in the engine pipeline.
- May run **after** `optimization/` as a final integrity pass before `timeline/`.
