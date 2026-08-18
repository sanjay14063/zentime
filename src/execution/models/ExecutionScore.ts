/**
 * Classification within the Expected Execution scoring model.
 * @see ExpectedExecutionScore
 */
export type ExecutionScoreDimensionKind = 'reward' | 'constraint';

/**
 * A single scored dimension contributing to Expected Execution.
 *
 * Reward dimensions are maximized; constraint dimensions represent violations
 * that reduce the total (burnout risk, context switching, etc.).
 */
export interface ExecutionScoreDimension {
  /** Machine-readable key (e.g. `'meaningfulWork'`, `'burnoutRisk'`). */
  key: string;

  /** Human-readable label for explanations and debug UI. */
  label: string;

  /** Raw dimension score on a 0–100 scale. */
  score: number;

  /** Relative weight or penalty weight applied during aggregation. */
  weight: number;

  /** Net contribution toward {@link ExecutionScore.total}. Constraints are negative. */
  weightedContribution: number;

  /** Reward vs constraint classification. */
  kind?: ExecutionScoreDimensionKind;

  /** Philosophy-aligned description of what this dimension measures. */
  description?: string;
}

/**
 * Aggregated Expected Execution score for a candidate or finalized schedule.
 *
 * Represents **Maximum Sustainable Execution** — not slot-filling or burnout
 * minimization as a primary goal. Attached after optimization and surfaced in
 * explainability for transparency.
 *
 * @see ExpectedExecutionScore for the full objective breakdown.
 */
export interface ExecutionScore {
  /** Expected Execution total on a 0–100 scale. Higher is better. */
  total: number;

  /** Optimization objective identifier when scored by the optimizer. */
  objective?: 'maximum_sustainable_execution';

  /** Human label: "Expected Execution". */
  objectiveLabel?: string;

  /** Winning strategy name when scoring a multi-candidate run. */
  strategy?: string;

  /** Reward + constraint dimension breakdown. */
  dimensions: ExecutionScoreDimension[];
}
