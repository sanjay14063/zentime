/**
 * Internal analytics for duration estimation accuracy.
 * Computes and stores error metrics — does not feed back into estimates yet.
 *
 * @module services/estimationAnalytics
 */

/**
 * @typedef {Object} EstimationAnalyticsRecord
 * @property {number|null} estimatedDuration
 * @property {number|null} actualDuration
 * @property {number|null} estimationErrorMinutes actual - estimated
 * @property {string|null} estimateSource
 * @property {string|null} estimateConfidence
 * @property {boolean} hasActualDuration
 * @property {boolean} hasEstimate
 */

/**
 * @param {number|null|undefined} actualDuration
 * @param {number|null|undefined} estimatedDuration
 * @returns {number|null}
 */
export function computeEstimationError(actualDuration, estimatedDuration) {
  if (actualDuration == null || estimatedDuration == null) return null;
  const actual = Number(actualDuration);
  const estimated = Number(estimatedDuration);
  if (!Number.isFinite(actual) || !Number.isFinite(estimated)) return null;
  return actual - estimated;
}

/**
 * @param {number|null|undefined} errorMinutes
 * @returns {string|null}
 */
export function formatEstimationError(errorMinutes) {
  if (errorMinutes == null || !Number.isFinite(Number(errorMinutes))) return null;
  const rounded = Math.round(Number(errorMinutes));
  if (rounded === 0) return '0 min';
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded} min`;
}

/**
 * @param {Object} task
 * @returns {EstimationAnalyticsRecord}
 */
export function buildEstimationAnalyticsRecord(task = {}) {
  const estimatedDuration = Number.isFinite(Number(task.estimatedDuration))
    ? Number(task.estimatedDuration)
    : null;
  const actualDuration = Number.isFinite(Number(task.actualDuration))
    ? Number(task.actualDuration)
    : null;
  const estimationErrorMinutes = computeEstimationError(actualDuration, estimatedDuration);

  return {
    estimatedDuration,
    actualDuration,
    estimationErrorMinutes,
    estimateSource: task.estimateSource ?? null,
    estimateConfidence: task.estimateConfidence ?? null,
    hasActualDuration: actualDuration != null,
    hasEstimate: estimatedDuration != null,
  };
}

/**
 * Persistable analytics fields derived from a task document.
 *
 * @param {Object} task
 * @returns {{ estimationErrorMinutes: number|null }}
 */
export function serializeEstimationAnalytics(task = {}) {
  const record = buildEstimationAnalyticsRecord(task);
  return {
    estimationErrorMinutes: record.estimationErrorMinutes,
  };
}
