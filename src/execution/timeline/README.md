# Timeline output

Timeline materialization is handled by:

- **`scheduling/passes/generateExecutionBlocks.js`** — builds `ExecutionTimeline` from scheduler passes
- **`adapters/timelineAdapter.js`** — converts to legacy UI block shapes
- **`services/weeklyPlanUtils.js`** — slices weekly plan by day for grid views

There is no separate timeline builder module; the canonical type is `models/ExecutionTimeline.ts`.
