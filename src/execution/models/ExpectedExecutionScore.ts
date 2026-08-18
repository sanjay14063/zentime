import type { ExecutionScore, ExecutionScoreDimension } from './ExecutionScore';

/**
 * Classification of a scoring dimension within the Expected Execution model.
 *
 * - `reward` — actively maximized; higher is better.
 * - `constraint` — violation penalty; higher raw score means worse violation.
 */
export type ExpectedExecutionDimensionKind = 'reward' | 'constraint';

/**
 * Extended dimension metadata for Expected Execution scoring.
 */
export interface ExpectedExecutionDimension extends ExecutionScoreDimension {
  /** Whether this dimension contributes reward or constraint penalty. */
  kind: ExpectedExecutionDimensionKind;

  /** Philosophy-aligned description of what this dimension measures. */
  description?: string;

  /**
   * For constraints: penalty contribution (negative impact on total).
   * For rewards: same as weightedContribution.
   */
  penaltyContribution?: number;
}

/**
 * Score representing Expected Execution — the internal optimization objective.
 *
 * Optimizes for **Maximum Sustainable Execution**, not slot-filling or
 * burnout minimization as a primary goal.
 */
export interface ExpectedExecutionScore extends ExecutionScore {
  /** Always `maximum_sustainable_execution`. */
  objective: 'maximum_sustainable_execution';

  /** Human label: "Expected Execution". */
  objectiveLabel: string;

  /** Sum of reward dimension contributions before constraint penalties. */
  rewardSubtotal: number;

  /** Total constraint penalty subtracted from reward subtotal. */
  constraintPenalty: number;

  /** Reward-only dimensions. */
  rewards: ExpectedExecutionDimension[];

  /** Constraint violation dimensions. */
  constraints: ExpectedExecutionDimension[];

  /** Optional heuristic analysis snapshot from productivity passes. */
  heuristicAnalysis?: Record<string, unknown>;
}
