/**
 * Soft optimization objectives — maximized via Expected Execution Score (EES).
 *
 * These are NOT hard constraints. Violations reduce EES but never invalidate
 * a schedule. See {@link ../optimization/expectedExecutionScore.ts}.
 *
 * @module constraints/softObjectives
 */

/** @typedef {import('./softObjectives.ts').SoftObjectiveDefinition} SoftObjectiveDefinition */

/**
 * Soft objectives mapped to EES components.
 * @type {SoftObjectiveDefinition[]}
 */
export const SOFT_OBJECTIVES = [
  {
    key: 'executionDensity',
    label: 'Execution density',
    eesKeys: ['executionDensity', 'idleFragmentation', 'capacityUnderutilization'],
    description: 'Productive minutes against each day\'s sustainable capacity, without unexplained holes.',
  },
  {
    key: 'dayShape',
    label: 'Day shape',
    eesKeys: ['sessionContinuity', 'isolation'],
    description: 'Work consolidated into coherent sessions rather than scattered or marooned.',
  },
  {
    key: 'momentum',
    label: 'Momentum',
    eesKeys: ['momentum'],
    description: 'Achievable day starters, small unblockers, low activation energy.',
  },
  {
    key: 'recovery',
    label: 'Recovery',
    eesKeys: ['recovery', 'breakQuality'],
    description: 'Breaks between sessions long enough to rest, scaled to the day\'s focus load.',
  },
  {
    key: 'cognitiveLoad',
    label: 'Cognitive load balancing',
    eesKeys: ['scheduleConfidence'],
    description: 'Sustainable cognitive sequencing; penalized via the overload EES signal.',
  },
  {
    key: 'contextSwitching',
    label: 'Context switching',
    eesKeys: ['contextSwitching'],
    description: 'Coherent work themes; minimal unnecessary project fragmentation.',
  },
  {
    key: 'workloadDistribution',
    label: 'Workload distribution',
    eesKeys: ['imbalance', 'workValue'],
    description: 'Balanced week without forcing identical days.',
  },
  {
    key: 'finishEarlier',
    label: 'Finishing tasks earlier',
    eesKeys: ['deadlineProgress', 'workValue'],
    description: 'Important and deadline-driven work placed with comfortable lead time.',
  },
  {
    key: 'confidence',
    label: 'Schedule confidence',
    eesKeys: ['scheduleConfidence'],
    description: 'Placements likely to be completed — realistic duration and timing.',
  },
];

export const SOFT_OBJECTIVE_KEYS = SOFT_OBJECTIVES.map((o) => o.key);
