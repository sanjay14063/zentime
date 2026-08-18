/**
 * Execution Engine orchestrator.
 */

import { EXECUTION_ENGINE_VERSION } from './version.js';
import { runSchedule } from './runSchedule.js';
import { buildScheduleInputFromLegacy } from './scheduleInput.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import {
  toLegacyDaySchedule,
  toLegacyWeeklyPlan,
  toWeekBlocks,
  toTimelineViewModel,
} from '../adapters/timelineAdapter.js';

export { EXECUTION_ENGINE_VERSION } from './version.js';
export { runSchedule } from './runSchedule.js';
export { buildScheduleInputFromLegacy } from './scheduleInput.js';

/**
 * Create an execution engine instance.
 * @returns {{
 *   schedule: typeof runSchedule,
 *   validate: typeof validateExecutionContext,
 *   toLegacyDaySchedule: typeof toLegacyDaySchedule,
 *   toLegacyWeeklyPlan: typeof toLegacyWeeklyPlan,
 *   toWeekBlocks: typeof toWeekBlocks,
 *   toTimelineViewModel: typeof toTimelineViewModel,
 *   version: string
 * }}
 */
export function createExecutionEngine() {
  return {
    version: EXECUTION_ENGINE_VERSION,
    schedule: runSchedule,
    validate: validateExecutionContext,
    buildContext: buildExecutionContext,
    buildInput: buildScheduleInputFromLegacy,
    toLegacyDaySchedule,
    toLegacyWeeklyPlan,
    toWeekBlocks,
    toTimelineViewModel,
  };
}
