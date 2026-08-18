# Explain

Turns a finished schedule into human-readable reasons.

## The invariant

This stage runs **last**, after optimization has produced the final `ExecutionBlocks`. Nothing earlier in the pipeline emits user-facing scheduling text. That is what lets the debug panel be a truthful description of the timetable the user is looking at.

```
Initial placement → Optimization → FINAL ExecutionBlocks → explain/ → UI
```

## Modules

| Module | Role |
|--------|------|
| `derivePlacements.js` | Rebuilds every placement fact by reading the **final** timeline |
| `reasons.js` | Turns placement facts and priority scores into messages |
| `movementFactors.js` | Compares baseline vs final to explain *why the optimizer moved* a task |
| `durationSource.js` | Reports whether a duration came from the user or is missing |
| `placementFactors.js` | `PlacementRecord` / `SchedulingFactor` type definitions |
| `buildScheduleExplainability.js` | Assembles the full bundle consumed by UI + debug panel |

## Why placements are derived, not recorded

The scheduler used to hand its placement records forward, but the optimizer then moved blocks, leaving reasons that described a slot the task no longer occupied.

`derivePlacementsFromTimeline(timeline, context)` instead recomputes, from the final blocks alone:

- final `dateKey`, `startMinutes`, `endMinutes`
- the enclosing commitment-free window (`windowStartMinutes` / `windowEndMinutes`), via the shared `carveFreeWindows()`
- `previousBlock` / `nextBlock` on the final day
- `dayPlannedMinutes` / `dayCapacityMinutes` for the final day

Because these are read from the timeline, an optimizer move regenerates the task's reasons automatically — there is no separate "refresh explanations" step that could be forgotten.

`movementFactors.js` is the only module that looks at the pre-optimization timeline, and it answers strictly *why did this move?*, never *where is this?*.

## Statuses

`scheduled` · `unscheduled` · `blocked` · `deferred` · `needs_duration`

`needs_duration` covers tasks with no `estimatedDuration`. They are excluded from automatic scheduling and carry the message *"This task needs an estimated duration before it can be scheduled."* The engine never invents a duration.
