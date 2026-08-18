/**
 * Duration estimation signals — verb tiers, object modifiers, title complexity.
 *
 * @module duration/durationSignals
 */

/** @typedef {'quick'|'medium'|'heavy'|null} VerbTier */

/**
 * @typedef {Object} VerbMatch
 * @property {string} verb
 * @property {VerbTier} tier
 */

/**
 * @typedef {Object} ObjectModifier
 * @property {string} id
 * @property {string} label
 * @property {string[]} keywords
 * @property {string[]} [phrases]
 * @property {string} [categoryHint]
 * @property {'lower'|'mid'|'upper'|'mid-upper'} [rangeBias]
 * @property {number} [minFloor]
 * @property {number} [maxCeiling]
 * @property {string} [reason]
 */

export const QUICK_VERBS = [
  'send', 'reply', 'email', 'submit', 'upload', 'call', 'text', 'forward',
  'notify', 'dm', 'scan', 'print', 'share', 'post', 'ping', 'ack',
];

export const MEDIUM_VERBS = [
  'review', 'prepare', 'organize', 'organise', 'plan', 'study', 'practice',
  'practise', 'read', 'complete', 'finish', 'update', 'schedule', 'summarize',
  'summarise', 'outline', 'skim', 'check', 'verify', 'confirm', 'process',
];

export const HEAVY_VERBS = [
  'implement', 'build', 'debug', 'refactor', 'design', 'research', 'write',
  'develop', 'fix', 'create', 'draft', 'analyze', 'analyse', 'solve',
  'architect', 'engineer', 'program', 'code', 'compose', 'author',
];

export const OBJECT_MODIFIERS = /** @type {ObjectModifier[]} */ ([
  {
    id: 'forms-documents',
    label: 'forms / documents',
    keywords: ['form', 'forms', 'application', 'paperwork', 'registration', 'cas'],
    phrases: ['cas form', 'fill out', 'fill in', 'sign up'],
    categoryHint: 'admin',
    rangeBias: 'upper',
    minFloor: 45,
    maxCeiling: 60,
    reason: 'admin/document task',
  },
  {
    id: 'software-bug',
    label: 'bug fix',
    keywords: ['bug', 'bugs', 'debug', 'debugging', 'hotfix', 'regression'],
    categoryHint: 'programming',
    rangeBias: 'mid-upper',
    minFloor: 90,
    maxCeiling: 150,
    reason: 'software debugging',
  },
  {
    id: 'software-app',
    label: 'app / codebase',
    keywords: ['app', 'codebase', 'repo', 'repository', 'module'],
    categoryHint: 'programming',
    rangeBias: 'mid-upper',
    reason: 'existing software project',
  },
  {
    id: 'chapter-reading',
    label: 'chapter reading',
    keywords: ['chapter', 'chapters'],
    phrases: ['read chapter'],
    categoryHint: 'reading',
    rangeBias: 'mid',
    minFloor: 30,
    maxCeiling: 45,
    reason: 'chapter reading',
  },
  {
    id: 'email-quick',
    label: 'email thread',
    keywords: ['email', 'inbox', 'reply'],
    categoryHint: 'email-comms',
    rangeBias: 'lower',
    reason: 'quick communication',
  },
  {
    id: 'exam-prep-object',
    label: 'exam prep',
    keywords: ['exam', 'test', 'mock', 'past', 'paper'],
    phrases: ['practice test', 'past paper', 'mock exam'],
    categoryHint: 'exam-prep',
    rangeBias: 'upper',
    reason: 'exam preparation',
  },
]);

/**
 * @param {string[]} tokens
 * @param {string} normalized
 * @returns {VerbMatch|null}
 */
export function detectVerb(tokens, normalized) {
  /** @type {VerbMatch|null} */
  let best = null;

  const check = (verb, tier) => {
    const inTokens = tokens.includes(verb)
      || tokens.some((t) => t.startsWith(verb) && verb.length >= 4);
    const inPhrase = normalized.includes(` ${verb} `) || normalized.startsWith(`${verb} `);
    if (inTokens || inPhrase) {
      if (!best || tierWeight(tier) > tierWeight(best.tier)) {
        best = { verb, tier };
      }
    }
  };

  for (const verb of HEAVY_VERBS) check(verb, 'heavy');
  for (const verb of MEDIUM_VERBS) check(verb, 'medium');
  for (const verb of QUICK_VERBS) check(verb, 'quick');

  return best;
}

/**
 * @param {VerbTier|null|undefined} tier
 * @returns {number}
 */
function tierWeight(tier) {
  if (tier === 'heavy') return 3;
  if (tier === 'medium') return 2;
  if (tier === 'quick') return 1;
  return 0;
}

/**
 * @param {string} token
 * @param {string} keyword
 * @returns {boolean}
 */
function tokenMatchesObjectKeyword(token, keyword) {
  if (!token || !keyword) return false;
  if (token === keyword) return true;
  const minLen = 4;
  if (token.length >= minLen && keyword.length >= minLen) {
    if (token.includes(keyword) || keyword.includes(token)) return true;
  }
  return false;
}

/**
 * @param {string[]} tokens
 * @param {string} normalized
 * @param {string|null|undefined} [categoryId]
 * @returns {ObjectModifier[]}
 */
export function detectObjectModifiers(tokens, normalized, categoryId) {
  /** @type {ObjectModifier[]} */
  const matched = [];

  for (const modifier of OBJECT_MODIFIERS) {
    let hit = false;
    for (const phrase of modifier.phrases ?? []) {
      if (normalized.includes(phrase)) hit = true;
    }
    if (!hit) {
      for (const keyword of modifier.keywords) {
        if (tokens.includes(keyword)) {
          hit = true;
          break;
        }
        if (tokens.some((token) => tokenMatchesObjectKeyword(token, keyword))) {
          hit = true;
          break;
        }
      }
    }

    if (!hit) continue;

    if (
      categoryId
      && modifier.categoryHint
      && modifier.categoryHint !== categoryId
      && !(modifier.phrases ?? []).some((phrase) => normalized.includes(phrase))
    ) {
      continue;
    }

    matched.push(modifier);
  }

  return matched;
}

/**
 * @param {string[]} tokens
 * @param {string} normalized
 * @returns {'short'|'medium'|'long'}
 */
export function assessTitleComplexity(tokens, normalized) {
  const words = tokens.length;
  const chars = normalized.length;
  if (words >= 8 || chars >= 48) return 'long';
  if (words >= 5 || chars >= 28) return 'medium';
  return 'short';
}

/**
 * @param {number} min
 * @param {number} max
 * @param {VerbTier|null} tier
 * @returns {{ min: number, max: number }}
 */
export function applyVerbBias(min, max, tier) {
  const categoryMin = min;
  const categoryMax = max;
  const span = Math.max(0, categoryMax - categoryMin);
  if (span <= 0 || !tier) return { min: categoryMin, max: categoryMax };

  /** @type {{ min: number, max: number }} */
  let biased;

  if (tier === 'quick') {
    biased = {
      min: categoryMin,
      max: categoryMin + Math.max(10, Math.round(span * 0.45)),
    };
  } else if (tier === 'heavy') {
    biased = {
      min: categoryMin + Math.round(span * 0.35),
      max: categoryMax,
    };
  } else {
    const centre = categoryMin + span / 2;
    const halfWidth = Math.max(10, Math.round(span * 0.35));
    biased = {
      min: Math.max(categoryMin, Math.round(centre - halfWidth)),
      max: Math.min(categoryMax, Math.round(centre + halfWidth)),
    };
  }

  if (biased.max <= biased.min) biased.max = Math.min(categoryMax, biased.min + 15);

  return {
    min: Math.max(categoryMin, biased.min),
    max: Math.min(categoryMax, biased.max),
  };
}

/**
 * @param {number} min
 * @param {number} max
 * @param {ObjectModifier[]} modifiers
 * @param {{ minMinutes?: number, maxMinutes?: number }} [categoryBounds]
 * @returns {{ min: number, max: number, floor: number, ceiling: number }}
 */
export function applyObjectModifierClamps(min, max, modifiers, categoryBounds = {}) {
  let nextMin = min;
  let nextMax = max;
  let floor = categoryBounds.minMinutes ?? min;
  let ceiling = categoryBounds.maxMinutes ?? max;
  let hasExplicitFloor = false;
  let hasExplicitCeiling = false;

  for (const modifier of modifiers) {
    if (modifier.minFloor != null) {
      floor = Math.max(floor, modifier.minFloor);
      hasExplicitFloor = true;
    }
    if (modifier.maxCeiling != null) {
      ceiling = hasExplicitCeiling
        ? Math.min(ceiling, modifier.maxCeiling)
        : modifier.maxCeiling;
      hasExplicitCeiling = true;
    }

    if (modifier.rangeBias === 'upper') {
      nextMin = Math.max(nextMin, min + Math.round((max - min) * 0.45));
    } else if (modifier.rangeBias === 'lower') {
      nextMax = Math.min(nextMax, min + Math.round((max - min) * 0.55));
    } else if (modifier.rangeBias === 'mid-upper') {
      nextMin = Math.max(nextMin, min + Math.round((max - min) * 0.25));
      nextMax = Math.min(nextMax, min + Math.round((max - min) * 0.85));
    }
  }

  nextMin = Math.max(nextMin, floor);
  nextMax = Math.min(nextMax, ceiling);

  if (nextMax <= nextMin) nextMax = Math.min(ceiling, nextMin + 15);
  return { min: nextMin, max: nextMax, floor, ceiling };
}

/**
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function chosenMinutesFromRange(min, max) {
  const mid = (min + max) / 2;
  return Math.round(mid / 5) * 5;
}
