# Scheduling — Scheduler v1

Deterministic pipeline (`runSchedulerV1`):

| Pass | Module | Role |
|------|--------|------|
| 1 | `insertCommitments` | Lock calendar/anchor commitments (already split at midnight) |
| 2 | `computeFreeTime` | Free windows (`carveFreeWindows`) + daily capacity budgets |
| 3 | `sortTasksByScore` | Priority ordering |
| 4 | `resolveDependencies` | Dependency-aware order; splits out `tasksNeedingDuration` |
| 4b | `prepareWorkSegments` | Split long tasks at the deep-session maximum |
| 5 | `buildWorkSessions` | Open sessions, fill with compatible tasks, book recovery |
| 6 | `generateExecutionBlocks` | Assemble and group the timeline |

Placement text is **not** produced here. Reasons are derived from the final timeline after optimization — see `../explain/derivePlacements.js`.

Tasks without an `estimatedDuration` are never placed: `resolveTaskDuration()` returns `0` rather than guessing, and `resolveDependencies` routes them to `tasksNeedingDuration` while still marking them satisfied so dependents aren't blocked by the missing metadata.

## The day is planned in work sessions

Pass 5 does not search for a slot per task. It repeats:

```
create session → fill with compatible tasks → insert recovery → next session
```

- **`sessions/planDaySessions.js`** — the loop for one day. Each session evaluates
  **every feasible grid position** inside each free window via
  `sessions/scoreSessionPlacement.js` — session quality, execution density, future
  flexibility, and idle-gap cost — rather than defaulting to the earliest or latest
  edge. A demanding session can still claim a peak hour while lighter work fills
  the windows it leaves behind.
- **`sessions/scoreSessionPlacement.js`** — placement scorer. Penalises placements
  that leave multi-hour holes when remaining work (or other free windows) could
  absorb them; rewards balanced fragments and peak-hour fit for high-energy work.
- **`sessions/fillSession.js`** — decides which tasks belong together. Energy must
  match the kind, priority leads, and a task from the project already in the
  session wins ties so related work stays batched.
- **`sessions/reserveLunch.js`** — protects a midday break, but only when the
  day's workload would otherwise run straight through it.

Session kinds are tried in configured order (deep first) and the first that can be
filled to its own minimum wins. When nothing reaches its minimum the largest
partial fill is used — this is what lets small admin tasks mop up short leftover
windows instead of being scattered through the day.

Three rounds run over the horizon, each reusing the previous round's leftover
windows: sustainable capacity, then hard ceiling, then hard ceiling with energy
compatibility relaxed so nothing is stranded.

A session earns a recovery block only when it runs at least
`recovery.breakAfterSessionMinutes` (60), or when back-to-back shorter sessions
reach `recovery.breakAfterFocusMinutes` (90) since the last break; otherwise the
next session follows after `recovery.shortTransitionMinutes` (5). LAX books breaks
sooner (45/60, 10-minute transitions), BEAST later (75/120). Recovery escalates
from a micro break to a medium reset after the configured number of deep
sessions, and to a long reset on a heavy day. Fatigue is counted since the last
real recovery, not since morning, so a long break discharges it. A recovery block
is only emitted when work will actually follow it, so a day never ends on a
dangling break.

The day's first session pays `startSelection.delayPenaltyPerHour` for every hour
it opens after the earliest feasible start; later sessions stay anchored to the
previous one. Peak hours and learned energy profiles can still justify a short
wait, but commitments, availability, and the planning start are hard limits.

## Nothing here is hardcoded

Session lengths, recovery bands, the lunch window, utilization targets, and the
duration grid all come from `../config/schedulingConfig.js`, resolved per run onto
`context.schedulingConfig`. A deployment can redefine the kinds entirely — see the
Pomodoro case in `sessions/workSessions.test.js`.

Constants still exported from `heuristics.js` (`MAX_DEEP_WORK_MINUTES` and
friends) are mirrors of the defaults, kept for callers without a resolved config.
Code on the scheduling path should read the config instead.

## Productivity heuristics (`heuristics.js`)

Placement heuristics encode **constraints** (capacity caps, recovery buffers, energy limits) — not the optimization objective. The optimizer scores timelines by **Expected Execution** in a separate post-pass. See `optimization/PHILOSOPHY.md`.

- Dynamic daily capacity (`dailyCapacity.js`) — sustainable focus budgets by day type
- **Slot quality** (`slotQuality.js`) — peak-hour-aware window scoring; high-energy tasks prefer peak windows; optional learned profile blend (Phase 2–3)
- **Execution window learning** (`executionWindowLearning.js`) — completion rate, slip rate, duration accuracy by day/time window
- **EES energy alignment** — optimizer rewards task–window energy fit and penalizes misalignment
- Adaptive recovery buffers between sessions, derived from the recovery config

## Entry point

Production scheduling uses `runSchedule()` in `engine/runSchedule.js`, not this module directly.

```js
import { runSchedulerV1 } from './scheduling/schedulerV1.js';
// Prefer runSchedule() for full explainability bundle
```
