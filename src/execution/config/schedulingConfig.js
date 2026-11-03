/**
 * Configurable scheduling constants.
 *
 * Every tunable number the scheduler relies on lives here. Modules read values
 * from a resolved config object rather than importing literals, so behaviour can
 * be changed per user (or per experiment) without editing the algorithms.
 *
 * Defaults follow the research on sustained attention:
 *
 * - A focused work session runs ~75–90 minutes before returns drop off, which
 *   matches the ultradian rhythm literature (Kleitman; Ericsson on deliberate
 *   practice bouts).
 * - A short 10–15 minute detachment break restores attention between sessions.
 * - After roughly two deep sessions a longer 20–30 minute recovery is needed to
 *   clear accumulated cognitive fatigue.
 * - A midday meal break is preserved when the day naturally allows one.
 *
 * @module config/schedulingConfig
 */

import { CLOCK_GRANULARITY_MINUTES } from '../scheduling/utils.js';

/** @typedef {import('../models/WorkSession.ts').EnergyLevel} EnergyLevel */
/** @typedef {import('../models/SchedulingConfig.ts').SchedulingConfig} SchedulingConfig */
/** @typedef {import('../models/SchedulingConfig.ts').SessionKindConfig} SessionKindConfig */
/** @typedef {import('../models/SchedulingConfig.ts').ResolvedRecovery} ResolvedRecovery */

/** @type {SchedulingConfig} */
export const DEFAULT_SCHEDULING_CONFIG = {
  session: {
    /** A session shorter than this is not worth creating. */
    minMinutes: 15,

    /** Kinds are tried in this order; the first that can be filled wins. */
    order: ['deep', 'focused', 'admin'],

    /**
     * How a session picks its start inside a window. Every feasible grid position
     * is scored on session quality, execution density, future flexibility, and
     * idle-gap cost — not simply the earliest or latest edge.
     */
    startSelection: {
      /** Also try peak boundaries as extra candidates. */
      seekPeakWindows: true,
      /** Session quality: energy fit versus raw slot quality (0–1). */
      qualityWeight: 0.35,
      /** Reward using available time without leaving large holes. */
      densityWeight: 0.25,
      /** Reward fragments large enough for follow-on sessions. */
      flexibilityWeight: 0.20,
      /** Penalise placements that create long idle stretches. */
      gapPenaltyWeight: 0.20,
      /** @deprecated Use qualityWeight. Kept for backward-compatible overrides. */
      energyFitWeight: 0.35,
      /**
       * Placement points (0–100 scale) the day's first session loses per hour it
       * opens after the earliest feasible start. Without it, gap shape (which
       * prefers splitting a window in half) and slot quality let a light day sit
       * idle until mid-afternoon. A full peak-window match is worth roughly 11–12
       * points to a high- or medium-energy session, so at 5/hour a peak can
       * justify waiting about two hours, never a whole morning or afternoon.
       * Later sessions are anchored to the previous session instead.
       */
      delayPenaltyPerHour: 5,
      /** Ceiling on the first-session delay penalty. */
      maxDelayPenalty: 30,
    },

    kinds: {
      /** Sustained cognitive work — the 75–90 minute attention bout. */
      deep: {
        minMinutes: 75,
        targetMinutes: 90,
        maxMinutes: 90,
        energies: ['high', 'medium'],
        maxTasks: 2,
        minSlotQuality: 50,
        label: 'Deep work',
      },

      /** Moderate focus for windows that cannot hold a full deep bout. */
      focused: {
        minMinutes: 40,
        targetMinutes: 75,
        maxMinutes: 90,
        energies: ['medium', 'high'],
        maxTasks: 3,
        minSlotQuality: 0,
        label: 'Focus',
      },

      /** Batches small errands so they fill short leftover windows. */
      admin: {
        minMinutes: 15,
        targetMinutes: 45,
        maxMinutes: 60,
        energies: ['low', 'medium'],
        maxTasks: 5,
        minSlotQuality: 0,
        label: 'Admin batch',
      },
    },
  },

  recovery: {
    /** Short detachment break after a normal session. */
    micro: { minMinutes: 10, maxMinutes: 15 },

    /** Longer reset once cognitive fatigue accumulates. */
    medium: {
      minMinutes: 20,
      maxMinutes: 30,
      /** Deep sessions completed before a medium recovery is required. */
      afterDeepSessions: 2,
    },

    /** Final reset for very long days. */
    long: {
      minMinutes: 30,
      maxMinutes: 45,
      /** Focus minutes accumulated before a long recovery is required. */
      afterFocusMinutes: 240,
    },

    /**
     * When a session earns an explicit recovery block. A short session does not
     * need its own break: booking one after every 25–45 minute session spreads a
     * small amount of work across hours. A break is booked once the session
     * itself reaches `breakAfterSessionMinutes`, or once back-to-back shorter
     * sessions accumulate `breakAfterFocusMinutes` since the last break. Medium
     * and long recovery (deep-session count, `long.afterFocusMinutes`) always
     * apply. Sessions that have not earned a break are separated by
     * `shortTransitionMinutes`.
     */
    breakAfterSessionMinutes: 60,
    breakAfterFocusMinutes: 90,
    shortTransitionMinutes: 5,

    /** Tasks batched inside one session run back to back by design. */
    withinSessionMinutes: 0,

    /** Do not emit a recovery block shorter than this. */
    minEmittedMinutes: 5,

    /** Recovery is pointless if no work can follow it in the window. */
    requireFollowingWorkMinutes: 15,

    /** Interior leftover time longer than a recovery band. */
    freeTimeTitle: 'Recovery / Free time',
  },

  lunch: {
    /**
     * Off unless opted in. Calendar or school lunch already occupies midday;
     * inventing another lunch block is incorrect.
     */
    enabled: false,
    /** Band the break may fall inside (minutes since midnight). */
    earliestMinutes: 11 * 60 + 30,
    latestMinutes: 14 * 60,
    targetMinutes: 45,
    minMinutes: 30,
    /** Only reserve when the window is at least this much larger than lunch. */
    minSurroundingWorkMinutes: 30,
    title: 'Lunch',
  },

  fill: {
    /** Shortest block the scheduler will emit for a task. */
    minTaskMinutes: 15,
    /**
     * Grid durations are rounded onto. Must divide the session lengths in use —
     * a 25-minute session kind needs a 5-minute grid, since a 25-minute task
     * snapped onto a 15-minute grid becomes 30 and would never fit.
     */
    granularityMinutes: 5,
    /** Prefer batching tasks from the project already in the session. */
    batchSameProject: true,
    /** Allow a second pass that ignores energy compatibility. */
    allowEnergyRelaxation: true,
  },

  utilization: {
    /** Soft planning target as a fraction of a day's sustainable capacity. */
    plannedTarget: 0.82,
    /** Absolute ceiling before burnout risk. */
    plannedMax: 0.92,
    /**
     * A leftover fragment longer than this, but shorter than a deep session,
     * reads as wasted window space rather than useful recovery.
     */
    maxFragmentMinutes: 30,
  },

  /**
   * Daily Capacity Model — how much sustainable work belongs on each day.
   *
   * The scheduler works toward `targetWorkloadMinutes` (derived from utilization
   * targets), then continues into meaningful remaining capacity up to the hard
   * ceiling without sacrificing recovery.
   */
  capacity: {
    /** Deep-work share of target workload by day type. */
    deepWorkShare: {
      heavy: 0.45,
      normal: 0.65,
      weekend: 0.55,
      monday: 0.58,
      holiday: 0.70,
    },

    /** Maximum deep sessions worth planning per day. */
    maxDeepSessions: 3,

    /**
     * After the sustainable target is met, keep scheduling if at least this
     * many minutes of meaningful capacity remain below the hard ceiling.
     */
    meaningfulRemainingMinutes: 25,

    /** Recovery time cannot exceed this fraction of available minutes. */
    maxRecoveryRatio: 0.35,
  },

  /**
   * What a well-shaped day looks like to the optimizer. These describe
   * preferences over whole days, not feasibility — a day that violates them is
   * still valid, it just scores worse when a better-shaped day was reachable.
   */
  day: {
    /**
     * An unused stretch at least this long reads as a hole in the day rather
     * than recovery, and is penalised when other work could have filled it.
     */
    maxIdleGapMinutes: 90,

    /**
     * When unscheduled work exists, interior gaps at least this long are treated
     * as avoidable unused capacity (not legitimate recovery) during placement.
     */
    interiorGapWarnMinutes: 45,

    /** Report unexplained gaps at least this long in scheduler debug output. */
    unusedWindowReportMinutes: 30,

    /**
     * Work shorter than this, stranded between long idle stretches, reads as an
     * isolated task rather than a session.
     */
    isolatedSessionMinutes: 45,

    /**
     * Fraction of the working span at each end treated as a day edge. Work that
     * sits only in these bands, with a hollow middle, is penalised.
     */
    edgeBandRatio: 0.25,

    /** Distinct projects a day is expected to touch. */
    projectVariety: { min: 2, max: 3 },
  },

  /** Light day-to-day start variety so every day is not identical. */
  dayStartOffsets: [0, 15, 20, 10, 25, 15, 20],
};

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively merge `overrides` onto `base`, preserving unspecified defaults.
 *
 * @template T
 * @param {T} base
 * @param {unknown} overrides
 * @returns {T}
 */
function deepMerge(base, overrides) {
  if (!isPlainObject(overrides)) return base;

  /** @type {Record<string, unknown>} */
  const result = { ...(/** @type {Record<string, unknown>} */ (base)) };

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] = isPlainObject(current) && isPlainObject(value)
      ? deepMerge(current, value)
      : value;
  }

  return /** @type {T} */ (result);
}

/**
 * Clamp a session kind so `min ≤ target ≤ max` always holds.
 *
 * A user override of a single field (say `targetMinutes: 120`) must not produce
 * an incoherent kind, since the planner trusts these bounds.
 *
 * @param {SessionKindConfig} kind
 * @param {number} sessionMinMinutes
 * @returns {SessionKindConfig}
 */
function normalizeKind(kind, sessionMinMinutes) {
  const maxMinutes = Math.max(sessionMinMinutes, Math.round(kind.maxMinutes));
  const minMinutes = Math.min(
    maxMinutes,
    Math.max(sessionMinMinutes, Math.round(kind.minMinutes))
  );
  const targetMinutes = Math.min(maxMinutes, Math.max(minMinutes, Math.round(kind.targetMinutes)));

  return {
    ...kind,
    minMinutes,
    targetMinutes,
    maxMinutes,
    maxTasks: Math.max(1, Math.round(kind.maxTasks)),
    energies: kind.energies?.length ? kind.energies : ['low', 'medium', 'high'],
  };
}

/**
 * Resolve the effective config for a run.
 *
 * @param {unknown} [overrides] Partial config, typically from user settings
 * @returns {SchedulingConfig}
 */
export function resolveSchedulingConfig(overrides) {
  const merged = deepMerge(DEFAULT_SCHEDULING_CONFIG, overrides);

  const sessionMin = Math.max(5, Math.round(merged.session.minMinutes));

  /** @type {Record<string, SessionKindConfig>} */
  const kinds = {};
  for (const [name, kind] of Object.entries(merged.session.kinds)) {
    kinds[name] = normalizeKind(kind, sessionMin);
  }

  // Only keep ordered names that actually exist, so a bad override degrades to
  // "fewer session kinds" rather than crashing the planner.
  const order = merged.session.order.filter((name) => kinds[name]);

  return {
    ...merged,
    session: {
      ...merged.session,
      minMinutes: sessionMin,
      order: order.length > 0 ? order : Object.keys(kinds),
      kinds,
    },
    fill: {
      ...merged.fill,
      minTaskMinutes: Math.max(5, Math.round(merged.fill.minTaskMinutes)),
      granularityMinutes: CLOCK_GRANULARITY_MINUTES,
    },
  };
}

/**
 * Recovery length for a completed session, in minutes.
 *
 * Escalates from a micro break to medium recovery once the configured number of
 * deep sessions has elapsed, and to long recovery on very long days.
 *
 * @param {Object} params
 * @param {SchedulingConfig} params.config
 * @param {number} params.deepSessionsSinceRecovery
 * @param {number} params.accumulatedFocusMinutes
 * @param {number} params.sessionMinutes
 * @param {EnergyLevel} [params.sessionEnergy]
 * @returns {ResolvedRecovery}
 */
export function resolveRecovery({
  config,
  deepSessionsSinceRecovery,
  accumulatedFocusMinutes,
  sessionMinutes,
  sessionEnergy = 'medium',
}) {
  const { micro, medium, long } = config.recovery;
  const recoveryScale = config.executionIntensity?.recoveryPreference ?? 1;
  const clampBand = (minutes, band) => {
    const scaled = Math.round(minutes * recoveryScale);
    return Math.max(band.minMinutes, Math.min(band.maxMinutes, scaled));
  };

  if (accumulatedFocusMinutes >= long.afterFocusMinutes) {
    return { minutes: clampBand(long.minMinutes, long), kind: 'long' };
  }

  if (deepSessionsSinceRecovery >= medium.afterDeepSessions) {
    return { minutes: clampBand(medium.minMinutes, medium), kind: 'medium' };
  }

  // Within the micro band, scale with how demanding the session was.
  const span = micro.maxMinutes - micro.minMinutes;
  const demand = sessionEnergy === 'high' ? 1 : sessionEnergy === 'medium' ? 0.5 : 0;
  const lengthBonus = sessionMinutes >= 75 ? 1 : sessionMinutes >= 45 ? 0.5 : 0;
  const scale = Math.min(1, (demand + lengthBonus) / 2);
  const microMinutes = Math.round(micro.minMinutes + span * scale);

  return { minutes: clampBand(microMinutes, micro), kind: 'micro' };
}
