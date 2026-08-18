/**
 * Deterministic duration estimation — multi-signal ranges with explainability.
 *
 * @module duration/estimateDuration
 */

import { applyDurationCalibration } from './durationCalibration.js';
import {
  DEFAULT_DURATION_FALLBACK,
  DURATION_CATEGORIES,
  PARTIAL_MATCH_MIN_LENGTH,
} from './durationRules.js';
import {
  applyObjectModifierClamps,
  applyVerbBias,
  assessTitleComplexity,
  chosenMinutesFromRange,
  detectObjectModifiers,
  detectVerb,
} from './durationSignals.js';

/** @typedef {import('../models/DurationMeta.ts').DurationSourceType} DurationSourceType */
/** @typedef {import('../models/DurationMeta.ts').DurationConfidence} DurationConfidence */
/** @typedef {import('../models/DurationMeta.ts').ResolvedDuration} ResolvedDuration */
/** @typedef {import('../models/DurationMeta.ts').DurationEstimateComponents} DurationEstimateComponents */
/** @typedef {import('./durationRules.js').DurationCategory} DurationCategory */
/** @typedef {import('./durationCalibration.js').DurationCalibrationProfile} DurationCalibrationProfile */

const SOURCE_LABELS = {
  USER: 'User Provided',
  HEURISTIC: 'Keyword Estimate',
  DEFAULT: 'Default Estimate',
  HISTORY: 'History Estimate',
};

const SCORE = {
  PHRASE_BASE: 200,
  PHRASE_PER_CHAR: 2,
  EXACT_TOKEN: 80,
  PARTIAL_TOKEN: 40,
  PARTIAL_PER_CHAR: 1,
  PRIORITY_MULTIPLIER: 0.5,
};

const GLOBAL_MIN_MINUTES = 5;
const GLOBAL_MAX_MINUTES = 240;
const DEFAULT_RANGE_SPAN = 30;

/**
 * @param {DurationSourceType} source
 * @returns {string}
 */
export function formatDurationSourceLabel(source) {
  return SOURCE_LABELS[source] ?? 'Estimate';
}

/**
 * @param {DurationConfidence} confidence
 * @returns {string}
 */
export function formatDurationConfidenceLabel(confidence) {
  if (confidence === 'HIGH') return 'High';
  if (confidence === 'MEDIUM') return 'Medium';
  return 'Low';
}

/**
 * @param {number} min
 * @param {number} max
 * @returns {string}
 */
export function formatDurationRangeLabel(min, max) {
  if (min === max) return `${min} min`;
  return `${min}–${max} min`;
}

export function normalizeTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/[_/\\|]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string} normalized
 * @returns {string[]}
 */
export function tokenizeTitle(normalized) {
  if (!normalized) return [];

  return normalized
    .split(/[\s'-]+/)
    .map((token) => token.replace(/^['"]+|['"]+$/g, ''))
    .filter((token) => token.length > 0);
}

/**
 * @param {string} token
 * @param {string} keyword
 * @returns {'exact'|'partial'|null}
 */
export function matchTokenToKeyword(token, keyword) {
  if (!token || !keyword) return null;
  if (token === keyword) return 'exact';

  const minLen = PARTIAL_MATCH_MIN_LENGTH;
  if (token.length >= minLen && keyword.length >= minLen) {
    if (token.includes(keyword) || keyword.includes(token)) return 'partial';
    if (token.length >= minLen + 2 && token.startsWith(keyword)) return 'partial';
    if (keyword.length >= minLen + 2 && keyword.startsWith(token)) return 'partial';
  }

  return null;
}

/**
 * @param {string} normalized
 * @param {string} phrase
 * @returns {boolean}
 */
export function titleContainsPhrase(normalized, phrase) {
  if (!normalized || !phrase) return false;
  const needle = phrase.trim().toLowerCase();
  if (!needle) return false;

  if (normalized.includes(needle)) return true;

  const flexible = needle.replace(/\s+/g, '\\s+');
  return new RegExp(`\\b${flexible}\\b`, 'i').test(normalized);
}

/**
 * @param {string} normalized
 * @param {string[]} tokens
 * @param {DurationCategory} category
 * @returns {{ score: number, matches: string[] }}
 */
export function scoreCategoryMatch(normalized, tokens, category) {
  let score = 0;
  /** @type {string[]} */
  const matches = [];

  for (const phrase of category.phrases ?? []) {
    if (!titleContainsPhrase(normalized, phrase)) continue;
    score += SCORE.PHRASE_BASE + phrase.length * SCORE.PHRASE_PER_CHAR;
    matches.push(`phrase:${phrase}`);
  }

  for (const keyword of category.keywords) {
    let best = 0;
    let bestLabel = '';

    for (const token of tokens) {
      const kind = matchTokenToKeyword(token, keyword);
      if (!kind) continue;

      const tokenScore = kind === 'exact'
        ? SCORE.EXACT_TOKEN + keyword.length
        : SCORE.PARTIAL_TOKEN + Math.min(token.length, keyword.length) * SCORE.PARTIAL_PER_CHAR;

      if (tokenScore > best) {
        best = tokenScore;
        bestLabel = `${kind}:${keyword}`;
      }
    }

    if (best > 0) {
      score += best;
      matches.push(bestLabel);
    }
  }

  if (score > 0) {
    score += category.priority * SCORE.PRIORITY_MULTIPLIER;
  }

  return { score, matches };
}

/**
 * @param {string} title
 * @returns {{ category: DurationCategory, score: number, matches: string[] } | null}
 */
export function matchDurationCategory(title) {
  const normalized = normalizeTitle(title);
  if (!normalized) return null;

  const tokens = tokenizeTitle(normalized);

  /** @type {{ category: DurationCategory, score: number, matches: string[] } | null} */
  let best = null;
  /** @type {{ category: DurationCategory, score: number, matches: string[] } | null} */
  let runnerUp = null;

  for (const category of DURATION_CATEGORIES) {
    const { score, matches } = scoreCategoryMatch(normalized, tokens, category);
    if (score <= 0) continue;

    if (
      !best
      || score > best.score
      || (score === best.score && category.priority > best.category.priority)
    ) {
      runnerUp = best;
      best = { category, score, matches };
    } else if (!runnerUp || score > runnerUp.score) {
      runnerUp = { category, score, matches };
    }
  }

  if (!best) return null;

  return {
    ...best,
    runnerUpScore: runnerUp?.score ?? 0,
    runnerUpCategoryId: runnerUp?.category.id,
  };
}

/**
 * @param {Object} params
 * @param {string} params.title
 * @param {string|null|undefined} [params.projectId]
 * @returns {{
 *   normalized: string,
 *   tokens: string[],
 *   categoryMatch: ReturnType<typeof matchDurationCategory>,
 *   verb: ReturnType<typeof detectVerb>,
 *   objectModifiers: ReturnType<typeof detectObjectModifiers>,
 *   titleComplexity: ReturnType<typeof assessTitleComplexity>,
 *   projectContext: boolean,
 * }}
 */
export function analyzeDurationSignals({ title, projectId }) {
  const normalized = normalizeTitle(title);
  const tokens = tokenizeTitle(normalized);
  const categoryMatch = matchDurationCategory(title);

  return {
    normalized,
    tokens,
    categoryMatch,
    verb: detectVerb(tokens, normalized),
    objectModifiers: detectObjectModifiers(
      tokens,
      normalized,
      categoryMatch?.category.id
    ),
    titleComplexity: assessTitleComplexity(tokens, normalized),
    projectContext: Boolean(projectId),
  };
}

/**
 * @param {Object} signals
 * @param {number} [signals.runnerUpScore]
 * @param {number} categoryScore
 * @param {boolean} hasPhraseMatch
 * @param {boolean} hasConflictingObjects
 * @returns {DurationConfidence}
 */
function computeEstimateConfidence(signals, categoryScore, hasPhraseMatch, hasConflictingObjects) {
  if (!signals.categoryMatch) return 'LOW';
  if (hasConflictingObjects) return 'LOW';

  const margin = categoryScore - (signals.categoryMatch.runnerUpScore ?? 0);
  const alignedVerb = Boolean(signals.verb);
  const alignedObject = signals.objectModifiers.length > 0;

  if (hasPhraseMatch && margin >= 40) return 'HIGH';
  if (margin >= 25 && alignedVerb && alignedObject) return 'HIGH';
  if (margin >= 25 && alignedVerb) return 'HIGH';
  if (margin >= 15 || alignedObject) return 'MEDIUM';
  return 'LOW';
}

/**
 * @param {ReturnType<typeof analyzeDurationSignals>} signals
 * @param {DurationCategory} category
 * @param {DurationCalibrationProfile|null|undefined} calibration
 * @returns {ResolvedDuration}
 */
function buildRangeEstimate(signals, category, calibration) {
  const { verb, objectModifiers, titleComplexity, projectContext, categoryMatch } = signals;

  let min = category.minMinutes;
  let max = category.maxMinutes;

  /** @type {string[]} */
  const reasoning = [];

  for (const match of categoryMatch?.matches ?? []) {
    reasoning.push(`+ matched "${match.replace(/^(phrase|exact|partial):/, '')}"`);
  }

  if (verb) {
    reasoning.push(`+ verb "${verb.verb}" (${verb.tier})`);
    ({ min, max } = applyVerbBias(min, max, verb.tier));
  }

  let objectCeiling = category.maxMinutes;
  let objectFloor = category.minMinutes;

  if (objectModifiers.length > 0) {
    for (const modifier of objectModifiers) {
      reasoning.push(`+ ${modifier.reason ?? modifier.label}`);
    }
    const clamped = applyObjectModifierClamps(min, max, objectModifiers, {
      minMinutes: category.minMinutes,
      maxMinutes: category.maxMinutes,
    });
    min = clamped.min;
    max = clamped.max;
    objectCeiling = clamped.ceiling;
    objectFloor = clamped.floor;
  }

  if (titleComplexity === 'long') {
    min += 10;
    max += 15;
    reasoning.push('+ longer task title');
  } else if (titleComplexity === 'medium') {
    max += 5;
  }

  if (projectContext && category.id === 'programming') {
    const bumpMax = objectCeiling ?? category.maxMinutes;
    min = Math.min(bumpMax - 15, min + 5);
    max = Math.min(bumpMax, max + 10);
    reasoning.push('+ existing project context');
  }

  const calibrationAdj = applyDurationCalibration(calibration, category.id);
  min += calibrationAdj.minOffset;
  max += calibrationAdj.maxOffset;
  reasoning.push(...calibrationAdj.reasoning);

  const hardMin = objectFloor;
  const hardMax = objectCeiling;

  min = Math.max(GLOBAL_MIN_MINUTES, hardMin, Math.min(min, hardMax));
  max = Math.min(GLOBAL_MAX_MINUTES, hardMax, Math.max(max, min));

  if (max <= min) {
    max = Math.min(hardMax, min + 15);
  }

  if (max - min < 15) {
    max = Math.min(hardMax, min + 15);
  }

  const chosen = chosenMinutesFromRange(min, max) + calibrationAdj.chosenOffset;
  const clampedChosen = Math.max(min, Math.min(max, chosen));

  reasoning.push(`+ ${category.label.toLowerCase()} category`);

  const hasPhraseMatch = (categoryMatch?.matches ?? []).some((m) => m.startsWith('phrase:'));
  const conflictingObjects = new Set(objectModifiers.map((m) => m.categoryHint).filter(Boolean)).size > 1;

  /** @type {DurationEstimateComponents} */
  const components = {
    verb: verb?.verb,
    verbTier: verb?.tier ?? undefined,
    categoryId: category.id,
    categoryLabel: category.label,
    objectHints: objectModifiers.map((m) => m.label),
    titleComplexity,
    projectContext,
  };

  return {
    minutes: clampedChosen,
    minMinutes: min,
    maxMinutes: max,
    durationSource: category.source ?? 'HEURISTIC',
    durationConfidence: computeEstimateConfidence(
      signals,
      categoryMatch?.score ?? 0,
      hasPhraseMatch,
      conflictingObjects
    ),
    sourceLabel: formatDurationSourceLabel('HEURISTIC'),
    ruleId: category.id,
    matchedKeywords: categoryMatch?.matches,
    reasoning,
    components,
  };
}

/**
 * @param {ReturnType<typeof analyzeDurationSignals>} signals
 * @returns {ResolvedDuration}
 */
function buildFallbackEstimate(signals) {
  const min = Math.max(GLOBAL_MIN_MINUTES, DEFAULT_DURATION_FALLBACK.minutes - 15);
  const max = DEFAULT_DURATION_FALLBACK.minutes + 15;

  return {
    minutes: DEFAULT_DURATION_FALLBACK.minutes,
    minMinutes: min,
    maxMinutes: max,
    durationSource: DEFAULT_DURATION_FALLBACK.source,
    durationConfidence: DEFAULT_DURATION_FALLBACK.confidence,
    sourceLabel: formatDurationSourceLabel(DEFAULT_DURATION_FALLBACK.source),
    reasoning: ['+ no strong keyword match', '+ historical default'],
    components: {
      titleComplexity: signals.titleComplexity,
    },
  };
}

/**
 * Estimate a duration range from a task title using multi-signal heuristics.
 *
 * @param {string} title
 * @param {Object} [options]
 * @param {number} [options.meetingMinutes]
 * @param {string|null} [options.projectId]
 * @param {DurationCalibrationProfile} [options.calibration]
 * @returns {ResolvedDuration}
 */
export function estimateDurationFromTitle(title, options = {}) {
  const signals = analyzeDurationSignals({
    title,
    projectId: options.projectId,
  });

  if (!signals.categoryMatch) {
    return buildFallbackEstimate(signals);
  }

  const result = buildRangeEstimate(
    signals,
    signals.categoryMatch.category,
    options.calibration
  );

  if (
    signals.categoryMatch.category.id === 'meetings'
    && Number.isFinite(options.meetingMinutes)
    && options.meetingMinutes > 0
  ) {
    const m = options.meetingMinutes;
    return {
      ...result,
      minutes: m,
      minMinutes: m,
      maxMinutes: m,
    };
  }

  return result;
}

/**
 * @param {Object} task
 * @returns {ResolvedDuration}
 */
export function resolveTaskDurationMeta(task) {
  const explicit = Number(
    task.estimatedMinutes ??
    task.estimatedDuration ??
    0
  );

  if (task.durationSource === 'USER' && Number.isFinite(explicit) && explicit > 0) {
    return {
      minutes: explicit,
      minMinutes: explicit,
      maxMinutes: explicit,
      durationSource: 'USER',
      durationConfidence: task.durationConfidence ?? 'HIGH',
      sourceLabel: formatDurationSourceLabel('USER'),
      reasoning: ['+ user provided duration'],
    };
  }

  if (Number.isFinite(explicit) && explicit > 0 && task.durationSource && task.durationSource !== 'USER') {
    return {
      minutes: explicit,
      minMinutes: explicit,
      maxMinutes: explicit,
      durationSource: task.durationSource,
      durationConfidence: task.durationConfidence ?? 'MEDIUM',
      sourceLabel: formatDurationSourceLabel(task.durationSource),
    };
  }

  if (Number.isFinite(explicit) && explicit > 0) {
    return {
      minutes: explicit,
      minMinutes: explicit,
      maxMinutes: explicit,
      durationSource: 'USER',
      durationConfidence: 'HIGH',
      sourceLabel: formatDurationSourceLabel('USER'),
    };
  }

  return estimateDurationFromTitle(task.title ?? '', {
    meetingMinutes: task.meetingMinutes,
    projectId: task.projectId,
    calibration: task.durationCalibration,
  });
}

/**
 * @param {ResolvedDuration} meta
 * @returns {boolean}
 */
export function isUserProvidedDuration(meta) {
  return meta.durationSource === 'USER' && meta.durationConfidence === 'HIGH';
}
