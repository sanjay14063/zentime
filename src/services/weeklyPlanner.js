/**
 * Weekly schedule facade — delegates to the Execution Engine.
 *
 * @see src/execution/engine/runSchedule.js
 */

import { runSchedule } from '../execution/engine/runSchedule.js';
import { toLegacyWeeklyPlan } from '../execution/adapters/timelineAdapter.js';

export {
  getDayScheduleFromWeekly,
  getWeekBlocksFromPlan,
  extractStableAllocations,
} from './weeklyPlanUtils.js';

/** @deprecated Use runSchedule() directly. Kept for API stability. */
export const generateWeeklySchedule = (input = {}) => {
  const result = runSchedule(input);
  return toLegacyWeeklyPlan(result, input);
};
