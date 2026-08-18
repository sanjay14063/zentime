# Engine orchestrator

Single entry point for scheduling.

## API

```js
import { runSchedule, createExecutionEngine } from './engine';

const result = runSchedule(input, { optimize: false });
```

| Export | Description |
|--------|-------------|
| `runSchedule` | Full pipeline: context → schedule → explainability |
| `createExecutionEngine` | Factory returning schedule, validate, and adapter helpers |
| `buildScheduleInputFromLegacy` | Normalize UI/Firestore input shapes |

## Pipeline

1. `buildScheduleInputFromLegacy(input)`
2. `validateExecutionContext(buildExecutionContext(...))`
3. `runSchedulerV1(context)`
4. `buildScheduleExplainability(...)` (+ optional `optimizeTimeline`)
