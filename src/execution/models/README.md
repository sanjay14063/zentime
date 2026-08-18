# Models

Canonical TypeScript types for the Execution Engine pipeline.

All scheduling stages import from here. Key types:

| Model | Purpose |
|-------|---------|
| `ExecutionContext` | Full scheduling input (tasks, commitments, constraints) |
| `ExecutionTask` | Normalized task with duration, energy, dependencies |
| `ExecutionTimeline` | Scheduler output (blocks + per-day summaries) |
| `WorkSession` | A filled work session: kind, tasks, energy, recovery booked |
| `SchedulingConfig` | Session/recovery/lunch constants resolved per run |
| `TaskPriorityScore` | Priority component breakdown |
| `TaskScheduleExplanation` | Per-task scheduling reasons and confidence |
| `ScheduleExplainability` | Full debug/explanation bundle |
| `ExecutionValidationResult` | Validation pass results |

Types are in `.ts` files; runtime code imports them via JSDoc `@typedef` references.
