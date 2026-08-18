/**
 * Fill a work session with compatible tasks.
 *
 * This is the counterpart to the old "find a slot, insert one task" loop: a
 * session is opened first, then as much compatible work as fits is batched into
 * it. Batching is what makes a day read as a few substantial work periods rather
 * than a scatter of isolated blocks.
 *
 * @module scheduling/sessions/fillSession
 */

/** @typedef {import('../heuristics.js').WorkSegment} WorkSegment */
/** @typedef {import('../../config/schedulingConfig.js').SessionKindConfig} SessionKindConfig */
/** @typedef {import('../../models/WorkSession.ts').EnergyLevel} EnergyLevel */

/**
 * Can this segment go into a session of this kind?
 *
 * @param {WorkSegment} segment
 * @param {SessionKindConfig} kind
 * @param {boolean} relaxEnergy Ignore energy compatibility (leftover-work pass)
 * @returns {boolean}
 */
export function isCompatible(segment, kind, relaxEnergy = false) {
  if (relaxEnergy) return true;
  return kind.energies.includes(segment.energy);
}

/**
 * Rank candidates for the next slot in a session.
 *
 * Priority leads, but a task from the project already in the session wins ties
 * so related work stays together. Longer segments break remaining ties, which
 * keeps a deep session anchored by substantial work instead of filling up with
 * fragments.
 *
 * @param {WorkSegment[]} candidates
 * @param {Object} params
 * @param {string|null|undefined} params.sessionProjectId
 * @param {boolean} params.batchSameProject
 * @param {string} [params.kindName] Session kind key — admin packs small tasks first
 * @returns {WorkSegment[]}
 */
function rankCandidates(candidates, { sessionProjectId, batchSameProject, kindName }) {
  const sameProject = (segment) =>
    batchSameProject
    && sessionProjectId != null
    && segment.task.projectId === sessionProjectId;

  return [...candidates].sort((a, b) => {
    const projectDiff = Number(sameProject(b)) - Number(sameProject(a));
    if (projectDiff !== 0) return projectDiff;

    const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;

    const durationDiff = kindName === 'admin'
      ? a.duration - b.duration
      : b.duration - a.duration;
    if (durationDiff !== 0) return durationDiff;

    return String(a.task.id).localeCompare(String(b.task.id));
  });
}

/**
 * Dominant energy of a filled session — the highest demand present, since that
 * is what determines how much recovery is needed afterwards.
 *
 * @param {WorkSegment[]} segments
 * @returns {EnergyLevel}
 */
export function sessionEnergy(segments) {
  if (segments.some((s) => s.energy === 'high')) return 'high';
  if (segments.some((s) => s.energy === 'medium')) return 'medium';
  return 'low';
}

/**
 * @typedef {Object} FillResult
 * @property {WorkSegment[]} segments Chosen segments, in execution order
 * @property {number} minutes Total work minutes filled
 */

/**
 * Greedily fill a session of `kind` from `pool`.
 *
 * Never exceeds `availableMinutes`, the kind's `maxMinutes`, or the kind's task
 * cap. Returns however much it managed to fill — the caller decides whether that
 * clears the kind's `minMinutes` threshold.
 *
 * @param {Object} params
 * @param {WorkSegment[]} params.pool Eligible segments, highest priority first
 * @param {SessionKindConfig} params.kind
 * @param {string} [params.kindName] Config key — controls fill-to-window and sort
 * @param {number} params.availableMinutes Room left in the window and the day
 * @param {number} params.minTaskMinutes
 * @param {boolean} [params.batchSameProject=true]
 * @param {boolean} [params.relaxEnergy=false]
 * @returns {FillResult}
 */
export function fillSession({
  pool,
  kind,
  kindName,
  availableMinutes,
  minTaskMinutes,
  batchSameProject = true,
  relaxEnergy = false,
}) {
  const budget = Math.min(kind.maxMinutes, availableMinutes);
  if (budget < minTaskMinutes) return { segments: [], minutes: 0 };

  // Deep sessions stop at target — admin and focused consume the whole window
  // so a 60-minute gap gets three 15-minute tasks, not 45 minutes and a hole.
  const fillToWindow = kindName !== 'deep';

  /** @type {WorkSegment[]} */
  const chosen = [];
  /** @type {Set<string>} */
  const usedTaskIds = new Set();
  let filled = 0;
  /** @type {string|null|undefined} */
  let sessionProjectId;

  while (chosen.length < kind.maxTasks) {
    const remaining = budget - filled;
    if (remaining < minTaskMinutes) break;

    const candidates = pool.filter((segment) =>
      !usedTaskIds.has(segment.task.id)
      && segment.duration <= remaining
      && segment.duration >= minTaskMinutes
      && isCompatible(segment, kind, relaxEnergy)
    );
    if (candidates.length === 0) break;

    const [next] = rankCandidates(candidates, {
      sessionProjectId,
      batchSameProject,
      kindName,
    });

    chosen.push(next);
    usedTaskIds.add(next.task.id);
    filled += next.duration;

    if (sessionProjectId === undefined) sessionProjectId = next.task.projectId ?? null;

    if (!fillToWindow && filled >= kind.targetMinutes) break;
    if (fillToWindow && filled >= budget) break;
  }

  return { segments: chosen, minutes: filled };
}
