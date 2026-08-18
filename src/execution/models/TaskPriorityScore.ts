/**
 * Point contribution from a single priority scoring component.
 */
export interface TaskPriorityComponent {
  /** Machine-readable key. */
  key: string;

  /** Display label (e.g. `'Deadline'`, `'Priority'`). */
  label: string;

  /** Points contributed toward {@link TaskPriorityScore.total}. */
  points: number;

  /** Maximum points this component can contribute. */
  maxPoints: number;
}

/**
 * Deterministic priority score for a single task within an ExecutionContext.
 *
 * @example
 * ```ts
 * const result: TaskPriorityScore = {
 *   total: 82,
 *   components: [
 *     { key: 'deadlineUrgency', label: 'Deadline', points: 20, maxPoints: 25 },
 *     { key: 'priority', label: 'Priority', points: 15, maxPoints: 15 },
 *   ],
 *   confidence: 0.85,
 *   explanation: 'Deadline +20 · Priority +15 · Final Score = 82',
 *   blocked: false,
 * };
 * ```
 */
export interface TaskPriorityScore {
  /** Overall priority on a 0–100 scale. Higher = more urgent. */
  total: number;

  /** Per-component point breakdown. */
  components: TaskPriorityComponent[];

  /**
   * Confidence in the score based on input data completeness (0–1).
   * Higher when deadline, duration, and project context are known.
   */
  confidence: number;

  /** Human-readable summary of top contributors and final score. */
  explanation: string;

  /** Whether the task is blocked and received a reduced score. */
  blocked: boolean;
}

/**
 * Maximum points each component may contribute (sums to 100).
 */
export const PRIORITY_COMPONENT_MAX = {
  deadlineUrgency: 25,
  priority: 15,
  dependencyChain: 15,
  projectImportance: 10,
  estimatedDuration: 8,
  taskAge: 8,
  overduePenalty: 15,
  calendarPressure: 7,
  availableFocusTime: 7,
} as const;
