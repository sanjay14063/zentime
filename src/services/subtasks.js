/**
 * Subtask utilities — normalization, progress, and scheduler extension point.
 *
 * @module services/subtasks
 */

/**
 * @typedef {Object} Subtask
 * @property {string} id
 * @property {string} title
 * @property {boolean} completed
 * @property {number} order
 * @property {number|null} [estimatedDuration] minutes
 * @property {string} [createdAt] ISO string
 */

let subtaskIdCounter = 0;

/**
 * Generate a stable-enough subtask id for client-side creation.
 * @returns {string}
 */
export function createSubtaskId() {
  subtaskIdCounter += 1;
  return `st_${Date.now().toString(36)}_${subtaskIdCounter.toString(36)}`;
}

/**
 * Normalize raw subtask array from Firestore or legacy formats.
 * Handles legacy `{ id, text, completed }` from unused TaskForm.tsx.
 *
 * @param {unknown} raw
 * @returns {Subtask[]}
 */
export function normalizeSubtasks(raw) {
  if (!Array.isArray(raw)) return [];

  return raw
    .map((item, index) => {
      if (!item || typeof item !== 'object') return null;
      const rawTitle = item.title ?? item.text ?? '';
      const title = String(rawTitle);
      const id = String(item.id || '');
      if (!id && !title.trim()) return null;

      const estimated = Number(item.estimatedDuration ?? item.estimated_duration);
      return {
        id: String(item.id || createSubtaskId()),
        title,
        completed: Boolean(item.completed),
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
        estimatedDuration: Number.isFinite(estimated) && estimated > 0 ? estimated : null,
        createdAt: item.createdAt ? String(item.createdAt) : undefined,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
}

/**
 * @param {string} title
 * @param {Object} [options]
 * @param {number|null} [options.estimatedDuration]
 * @param {number} [options.order]
 * @returns {Subtask}
 */
export function createSubtask(title, options = {}) {
  return {
    id: createSubtaskId(),
    title: String(title ?? ''),
    completed: false,
    order: Number.isFinite(Number(options.order)) ? Number(options.order) : 0,
    estimatedDuration: Number.isFinite(Number(options.estimatedDuration)) && options.estimatedDuration > 0
      ? Number(options.estimatedDuration)
      : null,
    createdAt: new Date().toISOString(),
  };
}

/**
 * @param {Subtask[]} subtasks
 * @returns {{ completed: number, total: number, allComplete: boolean, label: string|null }}
 */
export function getSubtaskProgress(subtasks = []) {
  const normalized = normalizeSubtasks(subtasks);
  const total = normalized.length;
  if (total === 0) {
    return { completed: 0, total: 0, allComplete: false, label: null };
  }
  const completed = normalized.filter((s) => s.completed).length;
  return {
    completed,
    total,
    allComplete: completed === total,
    label: `${completed} / ${total}`,
  };
}

/**
 * Mark all subtasks complete (preserves items, does not delete).
 *
 * @param {Subtask[]} subtasks
 * @returns {Subtask[]}
 */
export function completeAllSubtasks(subtasks = []) {
  return normalizeSubtasks(subtasks).map((s) => ({ ...s, completed: true }));
}

/**
 * Toggle a subtask by id.
 *
 * @param {Subtask[]} subtasks
 * @param {string} subtaskId
 * @param {boolean} [completed]
 * @returns {Subtask[]}
 */
export function toggleSubtask(subtasks, subtaskId, completed) {
  return normalizeSubtasks(subtasks).map((s) => {
    if (s.id !== subtaskId) return s;
    const next = completed !== undefined ? completed : !s.completed;
    return { ...s, completed: next };
  });
}

/**
 * Update a subtask field.
 *
 * @param {Subtask[]} subtasks
 * @param {string} subtaskId
 * @param {Partial<Subtask>} patch
 * @returns {Subtask[]}
 */
export function updateSubtask(subtasks, subtaskId, patch = {}) {
  return normalizeSubtasks(subtasks).map((s) => {
    if (s.id !== subtaskId) return s;
    const next = { ...s, ...patch };
    if (patch.title !== undefined) next.title = String(patch.title);
    if (patch.estimatedDuration !== undefined) {
      const est = Number(patch.estimatedDuration);
      next.estimatedDuration = Number.isFinite(est) && est > 0 ? est : null;
    }
    return next;
  });
}

/**
 * Remove a subtask by id.
 *
 * @param {Subtask[]} subtasks
 * @param {string} subtaskId
 * @returns {Subtask[]}
 */
export function removeSubtask(subtasks, subtaskId) {
  return normalizeSubtasks(subtasks)
    .filter((s) => s.id !== subtaskId)
    .map((s, index) => ({ ...s, order: index }));
}

/**
 * Reorder subtasks by id array.
 *
 * @param {Subtask[]} subtasks
 * @param {string[]} orderedIds
 * @returns {Subtask[]}
 */
export function reorderSubtasks(subtasks, orderedIds) {
  const byId = new Map(normalizeSubtasks(subtasks).map((s) => [s.id, s]));
  return orderedIds
    .map((id, index) => {
      const item = byId.get(id);
      return item ? { ...item, order: index } : null;
    })
    .filter(Boolean);
}

/**
 * Serialize subtasks for Firestore.
 *
 * @param {Subtask[]} subtasks
 * @returns {Object[]}
 */
export function serializeSubtasks(subtasks) {
  return normalizeSubtasks(subtasks).map((s) => ({
    id: s.id,
    title: String(s.title ?? ''),
    completed: Boolean(s.completed),
    order: s.order,
    ...(s.estimatedDuration != null ? { estimatedDuration: s.estimatedDuration } : {}),
    ...(s.createdAt ? { createdAt: s.createdAt } : {}),
  }));
}

/**
 * Scheduler extension point: derive effective duration from incomplete subtasks
 * that have explicit durations. Falls back to parent estimatedDuration.
 *
 * @param {Object} task
 * @returns {number|null}
 */
export function getEffectiveTaskDuration(task = {}) {
  const subtasks = normalizeSubtasks(task.subtasks);
  if (subtasks.length === 0) {
    return Number.isFinite(Number(task.estimatedDuration)) ? Number(task.estimatedDuration) : null;
  }

  const incompleteWithDuration = subtasks.filter(
    (s) => !s.completed && Number.isFinite(Number(s.estimatedDuration)) && s.estimatedDuration > 0
  );

  if (incompleteWithDuration.length === 0) {
    return Number.isFinite(Number(task.estimatedDuration)) ? Number(task.estimatedDuration) : null;
  }

  const sum = incompleteWithDuration.reduce((acc, s) => acc + Number(s.estimatedDuration), 0);
  return sum > 0 ? sum : null;
}

/**
 * Normalize description HTML — empty paragraphs become empty string.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeDescription(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '<p></p>' || trimmed === '<p><br></p>') return '';
  return trimmed;
}
