# Optimization Engine

## Responsibility

Refine an `ExecutionTimeline` using productivity heuristics and score by **Expected Execution**.

The unit of optimization is the **whole day**: candidates are ranked by the days they produce, measured by `dayShape.js`, not by their individual placements. Uses the shared **Daily Capacity Model** (`scheduling/dailyCapacity.js`) — continues scheduling until sustainable capacity is reached, not after 2–3 hours. **Hard constraints** are enforced separately in `constraints/`; EES ranks valid schedules.

See [PHILOSOPHY.md](./PHILOSOPHY.md) and [../constraints/README.md](../constraints/README.md).

## Whole-day measurement

`computeScheduleShape(timeline, { taskContext, executionContext })` returns a
`DayShape` per day: productive and available minutes, execution density against
sustainable capacity, session continuity, project variety and context switching,
break quality, recovery adequacy, and the shape faults — idle gaps, isolated work,
edge clustering — each tagged with whether it was **avoidable** given the work
actually on the plan.

Only avoidable faults are penalised. A hole nothing could fill, or a hollow middle
owned by a commitment, costs nothing; see PHILOSOPHY.md for the reasoning.

## Heuristic passes (human-planner order)

| Pass | Principle |
|------|-----------|
| `importantWorkEarly` | Finish priority work early without front-loading all hard tasks |
| `momentum` | Dependency unblockers placed early in the week |
| `weeklyFlow` | Intentional week rhythm; sparing weekends; no empty weekdays |
| `dayStarter` | Open days with achievable momentum-building tasks |
| `deepWorkProtection` | Large windows for deep work; admin in short gaps |
| `humanCognitiveOrder` | Sustainable cognitive sequencing after starter |
| `contextThemes` | 2–3 coherent work themes per day |
| `workloadVariance` | Rebalance heavy days vs neighbors |
| `dailyCapacity` | Fill underutilized days; trim only truly overloaded days |
| `intelligentSplitting` | Split long tasks only when cognitively demanding |
| `plannedRecovery` | Align recovery with the work either side of it |
| `capacityFill` | Pull work forward into days with remaining sustainable capacity |
| `dayCompaction` | Slide whole sessions back to close holes, marooned work and edge clustering |

`dayCompaction` is the only pass that reasons about a day rather than a task. It moves each session rigidly, so batching inside a session survives, and stops flush against whatever was in the way.

Each pass records structured **decisions**. Those decisions are turned into per-task text later, by `../explain/movementFactors.js`, which compares `baselineTimeline` to the final timeline to explain *why a task moved*. This module emits no user-facing placement text of its own — where a task ended up is described by `../explain/derivePlacements.js` after optimization finishes.

## Recovery is derived, never carried

A break only means something relative to the work on either side of it, so passes
must not move a task and keep its recovery where it was. `recoverySync.js` discards
engine-generated recovery and re-derives it from the resulting layout — every pass
goes through `assembleTimeline()`, and `optimizeTimeline()` re-derives once more at
the end using the run's own `schedulingConfig`.

The rules that keep it honest:

- Recovery is only emitted **between two task blocks on the same day**, so a day
  never ends on a break that leads nowhere.
- A gap longer than the longest configured recovery band is left as free time
  rather than being labelled a very long break.
- Gaps already explained by a commitment or a reserved lunch are not relabelled.
- Reserved breaks (lunch) and anything the engine did not generate are untouched.

Moves also respect the session policy's micro break: `canPlace()` takes a
`minGapMinutes`, supplied from config by `schedulingOptions.js`, so the optimizer
cannot pack two sessions back to back.

## API

| Export | Purpose |
|--------|---------|
| `optimizeTimeline(timeline, { tasks })` | Iterative heuristic optimization |
| `improveTimelineIteratively(...)` | Core loop |
| `scoreExpectedExecution(...)` | Heuristic-aware scoring |
| `computeScheduleShape(timeline, opts)` | Day-level measurements for a candidate |
| `computeDayShape({ timeline, dateKey, ... })` | Measure and score a single day |
| `aggregateDayScore(days, key, opts)` | Weighted mean over days that express a score |
| `analyzeTimeline(...)` | Full productivity analysis |
| `buildTaskContext(tasks)` | Task metadata for heuristics |
| `syncRecoveryBlocks(blocks, config)` | Re-derive recovery from a block layout |

## Scoring

**Expected Execution Score (EES)** — internal only, not user-facing.

`computeExpectedExecutionScore(schedule, context)` → `{ totalScore, breakdown, rewardSubtotal, penaltyTotal, shape }`

`shape` is the day-level measurement the components were derived from, so a debug
view can show *why* a day scored as it did without recomputing anything.

See `expectedExecutionScore.ts` for documented weights and PHILOSOPHY.md for how
day scores are aggregated.

## Output

```js
{
  timeline: ExecutionTimeline,
  score: ExpectedExecutionScore,
  strategy: 'heuristic' | 'baseline',
  decisions: [{ pass, iteration, scoreBefore, scoreAfter, reasons }],
  iterations: 2,
  rankings: [...],
}
```

## Status

Active post-schedule pass via `runSchedule(input, { optimize: true })`. Scheduler unchanged.
