# Config — scheduling constants

Every tunable number the scheduler relies on lives in `schedulingConfig.js`.
Modules read them from a resolved config object rather than importing literals, so
behaviour can change per user (or per experiment) without editing the algorithms.

`buildExecutionContext()` calls `resolveSchedulingConfig()` and puts the result on
`context.schedulingConfig`, where it is always fully populated — consumers never
need to default a nested field.

```js
const context = buildExecutionContext({
  tasks,
  schedulingConfig: {
    session: { kinds: { deep: { targetMinutes: 75 } } },
  },
});
```

Overrides are deep-merged onto the defaults, so setting one field leaves the rest
intact. Each kind is then clamped so `min ≤ target ≤ max` holds and unknown names
are dropped from `session.order`; a bad override degrades to fewer session kinds
rather than crashing the planner.

## Why these defaults

| Setting | Default | Rationale |
|---------|---------|-----------|
| Deep session | 75–90 min | Focused attention declines after roughly this long — the ultradian rhythm literature (Kleitman) and deliberate-practice bout lengths (Ericsson) |
| Micro break | 10–15 min, after a session of 60+ min or 90 min of accumulated focus | Enough detachment to restore attention; a short session only gets a 5-minute transition, so a little work is not spread across hours |
| Medium recovery | 20–30 min after 2 deep sessions | Clears the cognitive fatigue that accumulates across repeated deep bouts |
| Long recovery | 30–45 min after 240 focus min | Final reset on a heavy day |
| Lunch | 45 min inside 11:30–14:00 | Preserved when the day's work would otherwise run through midday |
| First-session delay | 5 points/hour, capped at 30 | A peak window can justify waiting about two hours for demanding work, never leaving a light day idle until the afternoon |
| Max idle gap | 240 min | An unused stretch this long reads as a hole in the day, not a break |
| Isolated session | under 45 min | Work shorter than this, stranded between long empty stretches, reads as a marooned task |
| Edge band | 25% of the working span | Work only in these bands, with a hollow middle, is work pushed to the day's edges |
| Project variety | 2–3 projects | Enough variety to stay fresh without churning between contexts |

`resolveRecovery()` implements the escalation, so recovery length is a function of
the policy rather than a chain of literals at the call site.

The `day` section holds the optimizer's shape preferences rather than scheduler
rules. Nothing in it can make a schedule invalid; it only changes how days are
ranked against each other — see `optimization/PHILOSOPHY.md`.

## Gotcha: granularity must match the session lengths

`fill.granularityMinutes` (default 15) is the grid durations are rounded onto. A
25-minute session kind is unusable on a 15-minute grid, because a 25-minute task
snaps up to 30 and never fits. Set both together:

```js
{
  fill: { minTaskMinutes: 5, granularityMinutes: 5 },
  session: { minMinutes: 25, order: ['pomodoro'], kinds: { pomodoro: { /* 25/25/25 */ } } },
}
```
