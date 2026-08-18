import type { ExecutionContext } from './ExecutionContext';
import type { ExecutionTimeline } from './ExecutionTimeline';
import type { ExecutionValidationResult } from './ExecutionValidation';
import type { TaskPriorityScore } from './TaskPriorityScore';
import type { TaskScheduleExplanation } from './TaskScheduleExplanation';
import type { ExecutionScore } from './ExecutionScore';

/**
 * Optimization decision summary for debug tooling.
 */
export interface OptimizationDecision {
  strategy: string;
  score: number;
  selected: boolean;
  dimensions?: ExecutionScore['dimensions'];
}

/**
 * Complete explainability bundle attached to a schedule run.
 */
export interface ScheduleExplainability {
  taskExplanations: Record<string, TaskScheduleExplanation>;
  validation: ExecutionValidationResult;
  priorityScores: Array<{ taskId: string; title: string; score: TaskPriorityScore }>;
  /** The final, post-optimization timeline these explanations describe. */
  timeline: ExecutionTimeline;
  /** Placement facts derived from `timeline` — the source of placement reasons. */
  placements?: unknown[];

  /**
   * The day read back as a sequence of work sessions and recovery, derived from
   * `timeline`. Shows how tasks were grouped rather than merely when they run.
   */
  sessions?: Array<{
    dateKey: string;
    indexInDay: number;
    kind: string | null;
    label: string | null;
    startMinutes: number;
    endMinutes: number;
    minutes: number;
    taskIds: string[];
    titles: string[];
    recovery: { kind: string; minutes: number } | null;
  }>;
  optimization?: {
    objective?: string;
    objectiveLabel?: string;
    strategy: string;
    originalScore: number;
    selectedScore: number;
    candidateCount: number;
    iterations?: number;
    decisions: OptimizationDecision[];
    heuristicDecisions?: Array<{
      pass: string;
      iteration: number;
      scoreBefore: number;
      scoreAfter: number;
      reasons: string[];
    }>;
  };
  debug: {
    context: ExecutionContext;
    executionWindowsByDay?: Record<string, import('./ExecutionWindow.ts').ExecutionWindow & {
      labels: Record<string, string>;
    }>;
    generatedAt: string;
    engineVersion: string;
    unusedWindows?: Array<{
      dateKey: string;
      startMinutes: number;
      endMinutes: number;
      minutes: number;
      startLabel: string;
      endLabel: string;
      dayLabel: string;
      status: string;
      intentional: boolean;
      reason: string;
      anyFeasible: boolean;
      candidateTasks: Array<{
        taskId: string;
        title: string;
        durationMinutes: number;
        feasible: boolean;
        rejectionType?: string;
        reason: string;
      }>;
    }>;
  };
}
