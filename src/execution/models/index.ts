/**
 * Canonical domain models for the Execution Engine.
 *
 * Type-only exports — no runtime scheduling logic. Adapters and pipeline
 * stages will import from here once migration begins.
 */

export type {
  DateKey,
  MinutesSinceMidnight,
  EnergyLevel,
  ExecutionTaskStatus,
  TimeRange,
} from './common';

export type { ExecutionTask } from './ExecutionTask';

export type { Commitment, CommitmentRecurrence } from './Commitment';

export {
  ExecutionBlockType,
} from './ExecutionBlock';

export type {
  ExecutionBlock,
  ExecutionBlockBase,
  TaskExecutionBlock,
  CommitmentExecutionBlock,
  BreakExecutionBlock,
  FocusExecutionBlock,
  BufferExecutionBlock,
} from './ExecutionBlock';

export type {
  ExecutionTimeline,
  ExecutionTimelineDay,
} from './ExecutionTimeline';

export type {
  ExecutionContext,
  ExecutionConstraints,
} from './ExecutionContext';

export type {
  ExecutionScore,
  ExecutionScoreDimension,
} from './ExecutionScore';

export type {
  ExecutionExplanation,
  ExplanationSeverity,
} from './ExecutionExplanation';

export type {
  ExecutionStatistics,
  ExecutionBlockTypeCounts,
} from './ExecutionStatistics';

export type { ExecutionProject } from './ExecutionProject';

export type { ExecutionPreferences } from './ExecutionPreferences';

export type { ExecutionSettings } from './ExecutionSettings';

export type {
  TaskPriorityScore,
  TaskPriorityComponent,
} from './TaskPriorityScore';

export type { DailyCapacityModel } from './DailyCapacityModel';

export type {
  DurationSourceType,
  DurationConfidence,
  ResolvedDuration,
} from './DurationMeta';

export type {
  TaskScheduleExplanation,
  DurationSource,
  TaskScheduleStatus,
  SchedulingFactor,
} from './TaskScheduleExplanation';

export type {
  ScheduleExplainability,
  OptimizationDecision,
} from './ScheduleExplainability';

export { PRIORITY_COMPONENT_MAX } from './TaskPriorityScore';
