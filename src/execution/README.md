# Execution Engine

Production scheduling for ZenTime. All schedule generation flows through **`runSchedule()`** in `engine/runSchedule.js`.

## Architecture

```
UI (Today's Plan, Timetable, Pomodoro)
        │
        ▼
 useExecutionSchedule / generateSchedule (facade)
        │
        ▼
   runSchedule()  ◄── single entry point
        │
        ├── buildExecutionContext + validateExecutionContext
        ├── runSchedulerV1 (work-session pipeline)
        ├── optimizeTimeline            (final ExecutionBlocks)
        ├── buildScheduleExplainability (reads the FINAL timeline)
        └── timelineAdapter → legacy UI shapes
```

### Pipeline order is fixed

```
ExecutionContext → Validation → Scoring → Initial placement
  → Optimization → FINAL ExecutionBlocks → Explanations → UI
```

Explanations are generated **last**, from the final timeline only. `explain/derivePlacements.js` rebuilds every placement fact — final day, start time, enclosing free window, neighbouring blocks, day load — by reading the optimized blocks, so an optimizer move automatically regenerates that task's reasons. Nothing between placement and optimization emits user-facing text, which makes the debug panel a truthful description of the schedule on screen.

`explain/movementFactors.js` is the one place that compares baseline to final, and it only answers "why did the optimizer move this?" — never "where is this task?".

## Public API

```js
import { runSchedule, createExecutionEngine } from './execution';

const result = runSchedule({
  tasks,
  projects,
  weekStart,
  targetDate,
  recurringAnchors,
  oneOffEvents,
  googleCalendarEvents,
  userBlocks,
  peakHours,
  startTime: '08:00',
  endTime: '20:00',
});

// result.timeline          — ExecutionTimeline
// result.explainability    — scores, reasons, validation, debug bundle
// result.unscheduledTasks  — tasks that could not be placed
```

Optional optimization pass:

```js
const result = runSchedule(input, { optimize: true });
```

## Pipeline stages

| Stage | Folder | Role |
|-------|--------|------|
| Config | `config/` | Session, recovery, lunch, utilization and day-shape constants |
| Input | `input/` | Normalize tasks, commitments, settings → `ExecutionContext` |
| Validation | `validation/` | Missing-duration flagging, dependency integrity, constraint checks |
| Priority | `priority/` | Deterministic task scoring (9 components) |
| Scheduling | `scheduling/` | Work-session planning with productivity heuristics |
| Optimization | `optimization/` | Optional timeline refinement scored by **Expected Execution** |
| Constraints | `constraints/` | Hard feasibility rules (separate from EES soft objectives) |
| Explain | `explain/` | Reasons derived from the final timeline (runs last) |

## The day is built from work sessions

The scheduler does not place tasks one at a time. It opens a work session, fills it
with compatible tasks, books recovery, and repeats — so the output reads as a
realistic working day instead of scattered isolated blocks.

Sessions come in kinds (deep, focused, admin by default). A session start is chosen
across all of a day's remaining free space rather than front to back, letting deep
work claim peak hours while short leftover windows collect admin work. Tasks that
share a project batch into the same session. Recovery escalates from a micro break
to a medium reset after repeated deep sessions and to a long reset on a heavy day,
and is only emitted when work actually follows it.

Every number behind this — session lengths, recovery bands, the lunch window, the
duration grid — is configurable via `config/schedulingConfig.js` and resolved onto
`context.schedulingConfig`. See `config/README.md` and `scheduling/README.md`.

```js
runSchedule({
  ...input,
  schedulingConfig: { session: { kinds: { deep: { targetMinutes: 75 } } } },
});
```

Sessions are also surfaced for explainability: `result.explainability.sessions`
summarizes the sessions present on the **final** timeline, and each task's reasons
name the session it belongs to and who it sits with.

Because a break only means something relative to the work around it, recovery is
re-derived whenever the optimizer moves work — see `optimization/README.md`.

Both reach the UI. Task blocks carry `sessionId`, `sessionKind`, `positionInSession`
and `sessionTaskCount`; recovery and lunch are adapted to legacy blocks with
`type: 'recovery'` and no `taskId`, which keeps them clear of everything the UI
gates on `type === 'scheduled'` — focus sessions, execution state, "Now" badges. See
`adapters/README.md`.

## Duration policy

The engine never invents a duration.

1. `estimatedDuration` present → always used verbatim.
2. Absent → the task is flagged `needsDuration`, kept out of automatic scheduling, and surfaced as `status: 'needs_duration'` with the message *"This task needs an estimated duration before it can be scheduled."*

Task creation is never blocked. An unsized task simply stays unscheduled until a duration is supplied, and dependents are not blocked by the metadata gap (`resolveDependencies` treats them as satisfied without placing them). `resolveTaskDuration()` returns `0` rather than guessing, and there are no `estimateDuration()` calls anywhere in the scheduling path.

## Overnight commitments

A commitment whose end time is at or before its start time is read as crossing midnight (`23:00 → 08:00` is nine hours, not negative). `splitAcrossMidnight()` then cuts it into one segment per calendar day — `23:00–24:00` plus `00:00–08:00` — so every consumer keeps working in plain single-day minute ranges.

Segments carry `overnightGroupId`, `segmentIndex`, `segmentTotal`, `continuesNextDay` and `continuedFromPreviousDay` so the timetable can render the pair as one commitment. `normalizeAllCommitments()` expands recurring sources from one day *before* the horizon, otherwise the first planned morning would miss the block that started the previous evening.

`carveFreeWindows()` in `scheduling/utils.js` is the single source of free-window geometry, shared by the free-time pass and explainability. Hard-constraint validation applies working-hours checks to `TASK` blocks only, since commitments such as sleep legitimately sit outside them. None of this special-cases sleep — it holds for any overnight commitment.

## Optimization philosophy

The optimizer maximizes **Maximum Sustainable Execution** — expected completed meaningful work over the coming weeks with high schedule followability.

It optimizes **whole days, not placements**. Each candidate day is measured for execution density (productive minutes against sustainable capacity), session continuity, project variety, context switching, break quality, recovery adequacy and deadline progress, and penalised for the shapes nobody wants: four-hour holes, tasks marooned on their own, work shoved to both ends of the day. Faults are only penalised when the work on the plan could actually have avoided them, so a hole between two commitments costs nothing.

**Hard constraints** (commitments, dependency order, no overlaps, time windows, etc.) must never be violated. **Soft objectives** are maximized via EES. See `optimization/PHILOSOPHY.md` and `constraints/README.md`.

```js
const result = runSchedule(input, { optimize: true });
// result.optimization.score.objective === 'maximum_sustainable_execution'
// result.optimization.baselineTimeline — pre-optimization blocks, for movement factors only
```

## Legacy facades

| Module | Role |
|--------|------|
| `services/dayPlanner.js` | `generateSchedule()` → `runSchedule()` |
| `services/weeklyPlanner.js` | `generateWeeklySchedule()` → `runSchedule()` |
| `services/weeklyPlanUtils.js` | Slice weekly plan for UI (no scheduling logic) |

## Design principles

1. **Single scheduler** — All placement logic lives in `scheduling/`. No duplicate algorithms elsewhere.
2. **Deterministic** — Same inputs produce identical timelines and scores.
3. **Explainable** — Every task exposes scheduling reasons, score breakdown, and confidence.
4. **Pure pipeline** — Stages receive typed input and return typed output; side effects stay in UI/Firestore layers.
5. **Testable** — Unit tests per pass, integration tests, stress tests with performance budget.

## Testing

```bash
npm test
```

Key test files:
- `scheduling/schedulerV1.test.js` — pipeline constraints
- `scheduling/sessions/workSessions.test.js` — session grouping, recovery, lunch, custom policies
- `optimization/dayShape.test.js` — day-level metrics and which day the objective prefers
- `optimization/dayCompaction.test.js` — closing holes, marooned work and edge clustering
- `optimization/recoverySync.test.js` — recovery stays attached to real sessions after optimization
- `scheduling/heuristics.test.js` — productivity heuristics
- `engine/runSchedule.stress.test.js` — scale, edge cases, performance
- `explain/buildScheduleExplainability.test.js` — explanations describe the final schedule
- `input/normalizers/overnightCommitments.test.js` — midnight splitting, blocking, rendering
- `migration.test.js` — facade parity

## Dev tooling

In development mode, **Schedule debug** panel (Today's Plan, Timetable) exposes:
- ExecutionContext, Validation, Priority Scores, Timeline, Optimization, Explanations
