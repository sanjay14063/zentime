# Priority Engine

## Responsibility

Deterministic **task-level priority scoring** within an `ExecutionContext`. Ranks which tasks deserve attention first — does not schedule or place blocks.

## API

| Export | Purpose |
|--------|---------|
| `scoreTask(task, context)` | Score one task |
| `scoreTasks(context)` | Score all incomplete tasks, sorted |

## Components (max points → 100 total)

| Component | Max | Signal |
|-----------|-----|--------|
| Deadline urgency | 25 | Days until due |
| Priority | 15 | User priority 1–5 |
| Dependency chain | 15 | Unblocks other tasks |
| Project importance | 10 | Project context |
| Estimated duration | 8 | Actionable duration fit |
| Task age | 8 | Avoid neglect |
| Overdue penalty | 15 | Days past due |
| Calendar pressure | 7 | Commitments vs working hours |
| Available focus | 7 | Fits remaining time today |

## Output

```js
{
  total: 82,
  components: [{ key, label, points, maxPoints }],
  confidence: 0.85,
  explanation: 'Deadline +20 · Priority +15 · Dependencies +12 · Final Score = 82',
  blocked: false,
}
```

Blocked tasks remain scoreable but total is capped at 25 (×0.2 multiplier).

## Determinism

Same `task` + `context` always yields the same score. Tie-breaks use lexicographic task ID.
