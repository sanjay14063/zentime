# Optimization Philosophy

## Objective: Maximum Sustainable Execution

ZenTime's optimizer maximizes an internal score called **Expected Execution**.

> Generate the schedule that is expected to result in the greatest amount of
> completed meaningful work over the coming weeks while maintaining a high
> probability that the user actually follows the schedule.

This is **not** slot-filling.

## Hard constraints vs soft objectives

Operations-research style separation:

1. **Hard constraints** — must never be violated (feasibility)
2. **Soft objectives** — maximized through Expected Execution Score (EES)

The scheduler produces a **valid** schedule. The optimizer searches only among **valid** schedules and ranks them by EES.

See `constraints/README.md` for hard rules and `expectedExecutionScore.js` for soft scoring.

### Hard constraints (never violated)

| Rule | Enforced by |
|------|-------------|
| Commitments immutable | `validateScheduleHardConstraints` |
| Dependency ordering | same |
| No overlapping blocks | same |
| No scheduling in the past | same |
| Daily maximum work hours | same |
| Time windows (`earliestStart`, `latestFinish`) | same |

### Soft objectives (maximize via EES)

| Dimension | Role |
|-----------|------|
| **Execution density** | Productive minutes against each day's sustainable capacity |
| **Session continuity** | Work consolidated into coherent sessions, not scattered |
| **Break quality** | Gaps between sessions long enough, and marked, to be real breaks |
| **Recovery** | Rest scaled to the focus load the day actually carries |
| **Deadline progress** | How much of each deadline-bearing task lands before it is due |
| **Momentum** | Steady daily rhythm the user can maintain |
| **Cognitive load balancing** | Sustainable Hard→Medium/Easy sequencing |
| **Context switching** | Coherent themes; penalize excessive switching |
| **Workload distribution** | Healthy spread across days and projects |
| **Finishing work earlier** | Important tasks placed with enough runway |
| **Confidence** | Followability — realistic, buffered plans |

Idle holes, isolated work, overload and imbalance appear as **EES penalties**, not hard constraints.

## The day is the unit of optimization

A schedule is judged by the days it produces, not by its placements. Two candidates
can put every task in an equally good slot and still differ enormously as days to
live: one runs three sessions with breaks between them, the other splits the same
work either side of a four-hour hole.

`dayShape.js` measures each day and reports:

| Measurement | Meaning |
|-------------|---------|
| productive / available minutes | Work booked against working hours free of commitments |
| execution density | Productive minutes against that day's sustainable capacity |
| session continuity | Whether the work is in as few sessions as its length allows |
| project variety, context switching | Themes touched; churn within and between sessions |
| break quality | Are the gaps between sessions real recovery |
| recovery adequacy | Rest booked against what the focus load calls for |
| idle gaps, isolated work, edge clustering | Shape faults, each with whether it was avoidable |

### Faults are only faults when they were avoidable

A four-hour hole wedged between two commitments that nothing in the plan could
fill is not a bad schedule, it is a bad day; penalising it would only push the
optimizer to spoil some other day. Avoidability is judged against the work
actually on the plan — a gap is avoidable when some task booked on another day is
short enough to fit inside it, and edge clustering is forgiven when a commitment
owns the middle of the day.

Idle time is also not all equal. A hole between two work stretches delays
everything after it and is penalised; time left after the last task means the day
finished early, which is the goal, and is not.

### Density never buys out recovery

Execution density is measured against **sustainable** capacity, not against raw
free time, so cramming past what a day can carry earns nothing and picks up an
overload penalty. Recovery and break quality are scored separately, so a denser
day that ran its sessions together scores worse than a slightly lighter one that
kept its breaks. See the `does not buy density by removing recovery` case in
`dayShape.test.js`.

## Scoring formula

Expected Execution Score (EES) — internal objective function in `expectedExecutionScore.js`:

```
EES = rewardSubtotal − penaltyTotal   (normalized 0–100)
```

### Reward weights (95% budget)

| Component | Weight | Level |
|-----------|--------|-------|
| Execution Density | 20% | day |
| Work Value | 15% | schedule |
| Deadline Progress | 15% | schedule |
| Session Continuity | 11% | day |
| Recovery Quality | 9% | day |
| Momentum | 7% | day |
| Break Quality | 6% | day |
| Energy Alignment | 5% | placement |
| Dependency | 4% | schedule |
| Schedule Confidence | 3% | placement |

### Penalty weights (20% budget)

| Component | Weight | Level |
|-----------|--------|-------|
| Idle Fragmentation | 6% | day |
| Isolated Work | 4% | day |
| Context Switching | 4% | day |
| Overload | 3% | day |
| Imbalance | 2% | schedule |
| Energy Misalignment | 1% | placement |

Day-level components are aggregated across the horizon, weighting reward days by
how much work they hold and counting every day equally for penalties. A day that
cannot express a dimension — an empty day has no continuity, good or bad — is
skipped rather than scored zero.

EES is **not exposed in user-facing UI**. The optimizer accepts changes only when:

1. The candidate satisfies all **hard constraints**, and
2. EES improves by ≥ 0.25.

## Candidate strategies

The optimizer applies **thirteen heuristic passes** iteratively until Expected
Execution stops improving among valid schedules. Twelve of them move individual
tasks; `dayCompaction` is the one that acts on day shape, sliding whole sessions
back toward the earlier work to close holes that task-level moves cannot.

Implementation: `passes.js`, `plannerPasses.js`, `dayCompaction.js`, orchestrated
by `improveTimeline.js`.

## Architecture

```
runSchedule()
  └── validateExecutionContext()       ← input integrity
  └── runSchedulerV1()                 ← feasible schedule (hard constraints)
  └── optimizeTimeline()               ← search valid schedules; rank by EES
        └── validateScheduleHardConstraints()  ← baseline + output check
        └── improveTimelineIteratively()
              └── passes.js / plannerPasses.js / dayCompaction.js
              └── validateScheduleHardConstraints()  ← reject invalid candidates
              └── computeExpectedExecutionScore()    ← canonical EES
                    └── computeScheduleShape()       ← per-day measurements
```

## Future work

Additional soft signals can be added to EES without touching feasibility. New hard rules belong in `constraints/validateScheduleHardConstraints.js` only.
