/**
 * Execution intensity profiles — soft optimization preferences for ONE engine.
 *
 * BEAST / PRODUCTIVE / LAX adjust workload targets, recovery bands, optimizer
 * weights, and placement preferences. Hard constraints (sleep, commitments,
 * dependencies, deadlines, overlaps) are never bypassed.
 *
 * @module config/executionIntensityProfiles
 */

import { EES_WEIGHTS } from '../optimization/expectedExecutionScore.ts';

/** @typedef {'BEAST' | 'PRODUCTIVE' | 'LAX'} ExecutionIntensityLevel */

export const EXECUTION_INTENSITY_LEVELS = /** @type {const} */ ([
  'BEAST',
  'PRODUCTIVE',
  'LAX',
]);

export const DEFAULT_EXECUTION_INTENSITY = /** @type {ExecutionIntensityLevel} */ ('PRODUCTIVE');

/**
 * @typedef {Object} ExecutionIntensityPreferences
 * @property {ExecutionIntensityLevel} level
 * @property {string} label
 * @property {string} description
 * @property {number} utilizationPreference Scale sustainable target (soft)
 * @property {number} recoveryPreference Scale recovery duration within bands
 * @property {number} maxDailyWorkPreference Scale daily workload target
 * @property {number} maxConsecutiveFocusPreference Scale session length appetite
 * @property {number} transitionPreference Scale micro-break / transition time
 * @property {number} whitespacePreference Higher = more tolerance for idle (optimizer)
 * @property {number} workloadConservatism Higher = more conservative daily load
 * @property {number} contextSwitchPenalty Scale context-switch EES penalty
 * @property {number} futureCapacityPreference Preserve capacity for later days
 */

/**
 * @typedef {Object} ExecutionIntensityProfile
 * @property {ExecutionIntensityPreferences} preferences
 * @property {Record<string, unknown>} configOverrides Partial scheduling config
 * @property {{ rewards?: Record<string, number>, penalties?: Record<string, number> }} eesAdjustments
 */

/** @type {Record<ExecutionIntensityLevel, ExecutionIntensityProfile>} */
export const EXECUTION_INTENSITY_PROFILES = {
  BEAST: {
    preferences: {
      level: 'BEAST',
      label: 'Beast',
      description: 'Maximum realistic output with minimal unnecessary downtime.',
      utilizationPreference: 1.1,
      recoveryPreference: 0.88,
      maxDailyWorkPreference: 1.08,
      maxConsecutiveFocusPreference: 1.05,
      transitionPreference: 0.9,
      whitespacePreference: 0.72,
      workloadConservatism: 0.82,
      contextSwitchPenalty: 0.92,
      futureCapacityPreference: 0.88,
    },
    configOverrides: {
      utilization: { plannedTarget: 0.88, plannedMax: 0.94 },
      capacity: {
        maxDeepSessions: 4,
        meaningfulRemainingMinutes: 20,
        maxRecoveryRatio: 0.30,
      },
      day: {
        interiorGapWarnMinutes: 35,
        maxIdleGapMinutes: 180,
      },
      fill: { allowEnergyRelaxation: true },
      recovery: {
        micro: { minMinutes: 10, maxMinutes: 12 },
        medium: { minMinutes: 18, maxMinutes: 25 },
        long: { minMinutes: 30, maxMinutes: 40 },
        breakAfterSessionMinutes: 75,
        breakAfterFocusMinutes: 120,
      },
      session: {
        startSelection: {
          gapPenaltyWeight: 0.28,
          densityWeight: 0.30,
        },
      },
    },
    eesAdjustments: {
      rewards: {
        executionDensity: 0.02,
        workValue: 0.02,
        deadlineProgress: 0.01,
        recovery: -0.02,
        breakQuality: -0.01,
      },
      penalties: {
        capacityUnderutilization: 0.015,
        idleFragmentation: 0.01,
        overload: -0.005,
        contextSwitching: -0.005,
      },
    },
  },

  PRODUCTIVE: {
    preferences: {
      level: 'PRODUCTIVE',
      label: 'Productive',
      description: 'High output with sustainable recovery.',
      utilizationPreference: 1,
      recoveryPreference: 1,
      maxDailyWorkPreference: 1,
      maxConsecutiveFocusPreference: 1,
      transitionPreference: 1,
      whitespacePreference: 1,
      workloadConservatism: 1,
      contextSwitchPenalty: 1,
      futureCapacityPreference: 1,
    },
    configOverrides: {},
    eesAdjustments: { rewards: {}, penalties: {} },
  },

  LAX: {
    preferences: {
      level: 'LAX',
      label: 'Lax',
      description: 'More breathing room and recovery with a lighter workload.',
      utilizationPreference: 0.88,
      recoveryPreference: 1.15,
      maxDailyWorkPreference: 0.86,
      maxConsecutiveFocusPreference: 0.92,
      transitionPreference: 1.12,
      whitespacePreference: 1.25,
      workloadConservatism: 1.18,
      contextSwitchPenalty: 1.08,
      futureCapacityPreference: 1.12,
    },
    configOverrides: {
      utilization: { plannedTarget: 0.72, plannedMax: 0.84 },
      capacity: {
        maxDeepSessions: 2,
        meaningfulRemainingMinutes: 35,
        maxRecoveryRatio: 0.40,
      },
      day: {
        interiorGapWarnMinutes: 60,
        maxIdleGapMinutes: 300,
      },
      fill: { allowEnergyRelaxation: false },
      recovery: {
        micro: { minMinutes: 12, maxMinutes: 18 },
        medium: { minMinutes: 25, maxMinutes: 35 },
        long: { minMinutes: 35, maxMinutes: 50 },
        breakAfterSessionMinutes: 45,
        breakAfterFocusMinutes: 60,
        shortTransitionMinutes: 10,
      },
      session: {
        startSelection: {
          gapPenaltyWeight: 0.14,
          densityWeight: 0.18,
        },
      },
    },
    eesAdjustments: {
      rewards: {
        executionDensity: -0.02,
        workValue: -0.01,
        recovery: 0.03,
        breakQuality: 0.02,
        scheduleConfidence: 0.01,
      },
      penalties: {
        capacityUnderutilization: -0.015,
        idleFragmentation: -0.01,
        overload: 0.01,
        imbalance: 0.005,
      },
    },
  },
};

/** @type {Record<ExecutionIntensityLevel, { title: string, subtitle: string }>} */
export const EXECUTION_INTENSITY_UI = {
  BEAST: {
    title: 'BEAST',
    subtitle: 'Maximum realistic output with minimal unnecessary downtime.',
  },
  PRODUCTIVE: {
    title: 'PRODUCTIVE',
    subtitle: 'High output with sustainable recovery.',
  },
  LAX: {
    title: 'LAX',
    subtitle: 'More breathing room and recovery with a lighter workload.',
  },
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * @param {unknown} value
 * @returns {ExecutionIntensityLevel}
 */
export function normalizeExecutionIntensity(value) {
  const normalized = String(value ?? DEFAULT_EXECUTION_INTENSITY).toUpperCase();
  if (EXECUTION_INTENSITY_LEVELS.includes(/** @type {ExecutionIntensityLevel} */ (normalized))) {
    return /** @type {ExecutionIntensityLevel} */ (normalized);
  }
  return DEFAULT_EXECUTION_INTENSITY;
}

/**
 * @param {ExecutionIntensityLevel} [intensity]
 * @returns {ExecutionIntensityProfile}
 */
export function getExecutionIntensityProfile(intensity = DEFAULT_EXECUTION_INTENSITY) {
  const level = normalizeExecutionIntensity(intensity);
  return EXECUTION_INTENSITY_PROFILES[level];
}

/**
 * Resolve partial scheduling config + profile metadata for an intensity level.
 *
 * @param {ExecutionIntensityLevel} [intensity]
 * @returns {{ profile: ExecutionIntensityPreferences, configOverrides: Record<string, unknown> }}
 */
export function resolveIntensitySchedulingConfig(intensity = DEFAULT_EXECUTION_INTENSITY) {
  const bundle = getExecutionIntensityProfile(intensity);
  return {
    profile: bundle.preferences,
    configOverrides: bundle.configOverrides,
  };
}

/**
 * Apply intensity-scaled EES weights (soft optimization only).
 *
 * @param {ExecutionIntensityLevel} [intensity]
 * @returns {typeof EES_WEIGHTS}
 */
export function resolveEESWeights(intensity = DEFAULT_EXECUTION_INTENSITY) {
  const bundle = getExecutionIntensityProfile(intensity);
  const { rewards = {}, penalties = {} } = bundle.eesAdjustments;

  /** @type {typeof EES_WEIGHTS} */
  const weights = {
    ...EES_WEIGHTS,
    penalties: { ...EES_WEIGHTS.penalties },
  };

  for (const [key, delta] of Object.entries(rewards)) {
    if (key in weights && typeof weights[key] === 'number') {
      weights[key] = clamp(weights[key] + delta, 0, 0.35);
    }
  }

  for (const [key, delta] of Object.entries(penalties)) {
    if (key in weights.penalties) {
      weights.penalties[key] = clamp(weights.penalties[key] + delta, 0, 0.12);
    }
  }

  return weights;
}

/**
 * Scale recovery minutes within configured bands — never below required minimums.
 *
 * @param {number} minutes
 * @param {{ minMinutes: number, maxMinutes: number }} band
 * @param {number} scale
 * @returns {number}
 */
export function scaleRecoveryMinutes(minutes, band, scale) {
  const scaled = Math.round(minutes * scale);
  return clamp(scaled, band.minMinutes, band.maxMinutes);
}

/**
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {ExecutionIntensityPreferences}
 */
export function activeExecutionIntensity(config) {
  return config.executionIntensity ?? EXECUTION_INTENSITY_PROFILES.PRODUCTIVE.preferences;
}
