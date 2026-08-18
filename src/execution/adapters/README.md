# Adapters

Boundary between the Execution Engine and UI layers.

## Active

| File | Role |
|------|------|
| `timelineAdapter.js` | `ExecutionTimeline` → legacy day/weekly shapes for Today's Plan and Timetable |

Legacy facades in `src/services/dayPlanner.js` and `weeklyPlanner.js` delegate to `runSchedule()` then use this adapter.

## Block kinds crossing the boundary

| Engine block | Legacy shape | Where it lands |
|--------------|--------------|----------------|
| `COMMITMENT` | `type: 'scheduled'`, `layer: 'fixed'` | `day.fixedBlocks` |
| `TASK` | `type: 'scheduled'`, `sourceType: 'task'`, `layer: 'generated'` | `day.generatedBlocks` |
| `BREAK` / `BUFFER` | `type: 'recovery'`, `sourceType: `recovery`\|`lunch``, `taskId: null` | `day.recoveryBlocks` |

All three are merged into `day.timetable` in clock order, and into the week grid by
`getWeekBlocksFromPlan()`.

Recovery deliberately does **not** use `type: 'scheduled'`. That value is what the UI
keys on to decide something is startable work — focus sessions, execution state,
"Now" badges, `nextBestTask`. A break is time to protect, not a thing to do, so it
stays outside all of it and out of `focusMinutes`. Task blocks additionally carry
`sessionId`, `sessionKind`, `positionInSession` (from 1) and `sessionTaskCount`, so
the UI can present batched work as one stretch.

## Utilities

Weekly plan slicing helpers live in `src/services/weeklyPlanUtils.js` (no scheduling logic).
