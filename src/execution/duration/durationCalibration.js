/**
 * Future hook for user-specific duration calibration.
 *
 * @module duration/durationCalibration
 */

/**
 * @typedef {Object} DurationCalibrationProfile
 * @property {string} [userId]
 * @property {Record<string, { minOffset?: number, maxOffset?: number, chosenOffset?: number }>} [categoryAdjustments]
 */

/**
 * @typedef {Object} CalibrationAdjustment
 * @property {number} minOffset
 * @property {number} maxOffset
 * @property {number} chosenOffset
 * @property {string[]} reasoning
 */

/**
 * @param {DurationCalibrationProfile|null|undefined} profile
 * @param {string} [categoryId]
 * @returns {CalibrationAdjustment}
 */
export function applyDurationCalibration(profile, categoryId) {
  /** @type {CalibrationAdjustment} */
  const neutral = { minOffset: 0, maxOffset: 0, chosenOffset: 0, reasoning: [] };

  if (!profile || !categoryId) return neutral;

  const categoryAdj = profile.categoryAdjustments?.[categoryId];
  if (!categoryAdj) return neutral;

  return {
    minOffset: Number(categoryAdj.minOffset ?? 0),
    maxOffset: Number(categoryAdj.maxOffset ?? 0),
    chosenOffset: Number(categoryAdj.chosenOffset ?? 0),
    reasoning: [`calibration profile applied for ${categoryId}`],
  };
}
