/**
 * Severity level for an explanation entry.
 *
 * - `info` — neutral observation (e.g. batching applied).
 * - `warning` — non-fatal issue (e.g. task deferred to backlog).
 * - `decision` — explicit trade-off the engine made (e.g. stability vs variety).
 */
export type ExplanationSeverity = 'info' | 'warning' | 'decision';

/**
 * A single human- and machine-readable reason explaining a scheduling outcome.
 *
 * Explanations form an audit trail: why a task was placed, deferred, batched,
 * or why a particular candidate beat alternatives. Intended for debug panels,
 * weekly review, and future "why did ZenTime schedule this?" UX.
 *
 * @example
 * ```ts
 * const explanation: ExecutionExplanation = {
 *   id: 'exp_001',
 *   code: 'backlog.weekly_cap',
 *   message: 'Task deferred — weekly target of 18 h reached.',
 *   severity: 'warning',
 *   taskId: 'task_abc',
 *   dimension: 'capacity',
 * };
 * ```
 */
export interface ExecutionExplanation {
  /** Unique explanation entry ID. */
  id: string;

  /** Stable machine code for grouping and i18n lookup. */
  code: string;

  /** Human-readable description of what happened and why. */
  message: string;

  /** How prominently this explanation should surface. */
  severity: ExplanationSeverity;

  /** Related task, if applicable. */
  taskId?: string;

  /** Related timeline block, if applicable. */
  blockId?: string;

  /** Related commitment, if applicable. */
  commitmentId?: string;

  /** Scoring dimension this explanation relates to, if any. */
  dimension?: string;

  /** Arbitrary structured metadata for tooling (slot candidates, scores, etc.). */
  metadata?: Record<string, unknown>;
}
