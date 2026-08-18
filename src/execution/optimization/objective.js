/**
 * ZenTime Optimization Philosophy
 *
 * @module optimization/objective
 *
 * ## Core principle: Maximum Sustainable Execution
 *
 * ZenTime does NOT optimize for:
 * - Maximum scheduled hours
 * - Minimum burnout (as a primary goal)
 * - Filling every available slot
 *
 * ZenTime optimizes for **Maximum Sustainable Execution**:
 *
 * > Generate the schedule expected to produce the greatest amount of
 * > completed meaningful work over the coming weeks while maintaining a
 * > high probability that the user actually follows the schedule.
 *
 * The unit of optimization is the **day**, not the placement: candidates are
 * ranked by the days they produce (see `dayShape.js`), because a set of
 * individually well-placed tasks can still add up to a day nobody would follow.
 *
 * Burnout prevention is enforced as a **soft penalty in EES**, not a hard constraint.
 * Hard feasibility rules live in `constraints/validateScheduleHardConstraints.js`.
 */

/** Stable identifier for the optimization objective. */
export const OPTIMIZATION_OBJECTIVE = 'maximum_sustainable_execution';

/** Human-readable name surfaced in debug UI and explainability. */
export const OPTIMIZATION_OBJECTIVE_LABEL = 'Expected Execution';

/**
 * What the internal score represents.
 * @readonly
 */
export const EXPECTED_EXECUTION_DEFINITION = {
  maximizes: [
    'Meaningful work completed',
    'Earlier completion of important tasks',
    'Consistent momentum',
    'High schedule confidence (followability)',
    'Healthy distribution of effort',
    'Productive use of viable capacity when meaningful work can fit',
  ],
  constrains: [
    'Burnout risk',
    'Excessive context switching',
    'Unrealistic daily workload',
    'Long chains of cognitively demanding work',
    'Impossible or incoherent schedules',
  ],
  explicitlyNot: [
    'Maximum scheduled hours',
    'Filling every free slot',
    'Minimizing idle time as a primary goal',
  ],
};

/**
 * Reward dimensions — components of Expected Execution we actively maximize.
 * Weights sum to 1.0.
 *
 * @type {Record<string, { key: string, label: string, weight: number, description: string }>}
 */
export const REWARD_DIMENSIONS = {
  meaningfulWork: {
    key: 'meaningfulWork',
    label: 'Meaningful work',
    weight: 0.22,
    description: 'Volume of meaningful work per day against sustainable capacity, without idle holes.',
  },
  importantTaskProgress: {
    key: 'importantTaskProgress',
    label: 'Important task progress',
    weight: 0.22,
    description: 'High-priority and deadline-driven tasks placed early enough to be completed.',
  },
  momentumConsistency: {
    key: 'momentumConsistency',
    label: 'Momentum consistency',
    weight: 0.18,
    description: 'Steady daily rhythm — coherent sessions with real breaks, not scattered work.',
  },
  scheduleConfidence: {
    key: 'scheduleConfidence',
    label: 'Schedule confidence',
    weight: 0.20,
    description: 'Likelihood the user follows the plan — buffers, recovery, realistic pacing.',
  },
  effortDistribution: {
    key: 'effortDistribution',
    label: 'Effort distribution',
    weight: 0.18,
    description: 'Work spread across days and projects without unhealthy concentration.',
  },
};

/**
 * EES soft-penalty dimensions — reduce score but do NOT invalidate schedules.
 * Hard constraints (commitments, overlaps, dependencies, etc.) are enforced separately.
 * Violations reduce Expected Execution; they are not optimization targets.
 * Penalty weights sum to 1.0 (max total penalty applied to raw reward score).
 *
 * @type {Record<string, { key: string, label: string, penaltyWeight: number, description: string }>}
 */
export const CONSTRAINT_DIMENSIONS = {
  burnoutRisk: {
    key: 'burnoutRisk',
    label: 'Burnout risk',
    penaltyWeight: 0.28,
    description: 'Overloaded days, unsustainable daily minutes, no recovery margin.',
  },
  contextSwitching: {
    key: 'contextSwitching',
    label: 'Context switching',
    penaltyWeight: 0.18,
    description: 'Excessive project or task switching within and across days.',
  },
  unrealisticWorkload: {
    key: 'unrealisticWorkload',
    label: 'Unrealistic workload',
    penaltyWeight: 0.20,
    description: 'Daily plans that exceed plausible follow-through capacity.',
  },
  cognitiveOverload: {
    key: 'cognitiveOverload',
    label: 'Cognitive overload',
    penaltyWeight: 0.20,
    description: 'Long uninterrupted blocks or chains of demanding work without recovery.',
  },
  scheduleFeasibility: {
    key: 'scheduleFeasibility',
    label: 'Schedule feasibility',
    penaltyWeight: 0.14,
    description: 'Structural impossibilities — missing buffers, incoherent placement.',
  },
};

/** @type {string[]} */
export const REWARD_KEYS = Object.values(REWARD_DIMENSIONS).map((d) => d.key);

/** @type {string[]} */
export const CONSTRAINT_KEYS = Object.values(CONSTRAINT_DIMENSIONS).map((d) => d.key);

/**
 * @param {'reward'|'constraint'} kind
 * @returns {number}
 */
export function totalWeightForKind(kind) {
  if (kind === 'reward') {
    return Object.values(REWARD_DIMENSIONS).reduce((s, d) => s + d.weight, 0);
  }
  return Object.values(CONSTRAINT_DIMENSIONS).reduce((s, d) => s + d.penaltyWeight, 0);
}
