# Constraints — Hard vs Soft

Operations-research style separation: **valid schedules first**, then **optimize among valid schedules**.

## Hard constraints (must never be violated)

Enforced by `validateScheduleHardConstraints()`. Optimizer rejects any candidate that fails.

| Code | Rule |
|------|------|
| `hard.commitment_modified` | Commitment blocks unchanged from scheduler baseline |
| `hard.commitment_missing` | All commitments present |
| `hard.block_overlap` | No overlapping blocks on the same day |
| `hard.scheduled_in_past` | No tasks before today or before current time |
| `hard.outside_working_hours` | All blocks within working hours |
| `hard.daily_max_exceeded` | Daily task minutes ≤ `dailyMaxMinutes` (or workday span) |
| `hard.dependency_order` | Dependencies scheduled before dependents |
| `hard.time_window` | `earliestStart` / `latestFinish` respected |
| `hard.locked_block_moved` | `isLocked` blocks not repositioned |

The **scheduler** (`runSchedulerV1`) produces an initial feasible schedule. The **optimizer** only accepts moves that preserve feasibility.

## Soft objectives (maximize via EES)

See `softObjectives.js` and `optimization/expectedExecutionScore.js`.

- Momentum, recovery, cognitive load, context switching
- Workload distribution, finishing work earlier, confidence

Violations reduce Expected Execution Score but do **not** invalidate a schedule.

## Pipeline

```
validateExecutionContext(context)     ← input integrity
        ↓
runSchedulerV1(context)               ← feasible schedule (hard constraints)
        ↓
validateScheduleHardConstraints()     ← verify baseline
        ↓
improveTimelineIteratively()          ← search valid schedules; rank by EES
        ↓
validateScheduleHardConstraints()     ← verify output
```
