import { useMemo, useRef } from 'react';
import { startOfWeek } from 'date-fns';
import { runSchedule } from '../execution/engine/runSchedule.js';
import {
  toLegacyDaySchedule,
  toLegacyWeeklyPlan,
  toWeekBlocks,
  getNextTaskBlockFromTimeline,
} from '../execution/adapters/timelineAdapter.js';
import { toLocalDateKey } from '../services/dayPlanner.js';
import { calculateEnergyProfiles } from '../services/energyProfileLearning.js';
import { calculateExecutionWindowProfiles } from '../services/executionWindowLearning.js';

/**
 * React hook — single entry for ExecutionTimeline consumption.
 *
 * @param {Record<string, unknown>} input Legacy-compatible scheduler input
 * @returns {{
 *   timeline: import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline,
 *   daySchedule: Record<string, unknown>,
 *   weeklyPlan: Record<string, unknown>,
 *   weekBlocks: Record<number, unknown[]>,
 *   nextTaskBlock: import('../execution/models/ExecutionBlock.ts').ExecutionBlock | null,
 *   unscheduledTasks: import('../execution/models/ExecutionTask.ts').ExecutionTask[],
 *   result: import('../execution/engine/runSchedule.js').ScheduleResult,
 * } | null}
 */
export function useExecutionSchedule(input) {
  const tasks = input?.tasks ?? [];
  const projects = input?.projects;
  const recurringAnchors = input?.recurringAnchors ?? [];
  const oneOffEvents = input?.oneOffEvents ?? [];
  const googleCalendarEvents = input?.googleCalendarEvents ?? [];
  const userBlocks = input?.userBlocks ?? input?.timetableBlocks ?? [];
  const currentEnergy = input?.currentEnergy ?? '';
  const energyCheckIns = input?.energyCheckIns ?? [];
  const pomodoroSessions = input?.pomodoroSessions ?? input?.recentSessions ?? [];
  const targetDateKey = input?.targetDate
    ? toLocalDateKey(input.targetDate instanceof Date ? input.targetDate : new Date(String(input.targetDate)))
    : '';
  const weekStartKey = input?.weekStart
    ? toLocalDateKey(input.weekStart instanceof Date ? input.weekStart : new Date(String(input.weekStart)))
    : '';
  const settingsJson = JSON.stringify(input?.settings ?? {});
  const taskSignature = useMemo(
    () => tasks.map((task) => [
      task.id,
      task.status ?? '',
      task.priority ?? '',
      task.estimatedDuration ?? '',
      task.deadline ?? '',
      task.updatedAt ?? '',
    ].join(':')).join('|'),
    [tasks],
  );

  const signature = useMemo(() => {
    if (!input) return '';
    return [
      taskSignature,
      projects instanceof Map ? projects.size : (projects?.length ?? 0),
      recurringAnchors.length,
      oneOffEvents.length,
      googleCalendarEvents.length,
      userBlocks.length,
      currentEnergy,
      energyCheckIns.length,
      pomodoroSessions.length,
      targetDateKey,
      weekStartKey,
      settingsJson,
    ].join(':');
  }, [
    taskSignature,
    projects,
    recurringAnchors.length,
    oneOffEvents.length,
    googleCalendarEvents.length,
    userBlocks.length,
    currentEnergy,
    energyCheckIns.length,
    pomodoroSessions.length,
    targetDateKey,
    weekStartKey,
    settingsJson,
  ]);

  const inputRef = useRef(input);
  inputRef.current = input;

  return useMemo(() => {
    const currentInput = inputRef.current;
    if (!currentInput || !(currentInput.tasks?.length)) return null;

    const targetDate = currentInput.targetDate instanceof Date
      ? currentInput.targetDate
      : currentInput.targetDate
        ? new Date(String(currentInput.targetDate))
        : new Date();

    const weekStart = currentInput.weekStart instanceof Date
      ? currentInput.weekStart
      : currentInput.weekStart
        ? new Date(String(currentInput.weekStart))
        : startOfWeek(targetDate, { weekStartsOn: 1 });

    const userId = String(currentInput.userId ?? '');
    const energyProfiles = currentInput.energyProfiles
      ?? (currentInput.energyCheckIns?.length
        ? calculateEnergyProfiles(currentInput.energyCheckIns, userId)
        : []);
    const executionWindowProfiles = currentInput.executionWindowProfiles
      ?? calculateExecutionWindowProfiles({
        tasks: currentInput.tasks,
        pomodoroSessions: currentInput.pomodoroSessions ?? currentInput.recentSessions ?? [],
        userId,
      });

    const result = runSchedule({
      ...currentInput,
      targetDate,
      weekStart,
      energyProfiles,
      executionWindowProfiles,
    });
    const weeklyPlan = toLegacyWeeklyPlan(result, currentInput);
    const daySchedule = toLegacyDaySchedule(result, targetDate, currentInput);
    const weekBlocks = toWeekBlocks(result, currentInput);
    const nextTaskBlock = getNextTaskBlockFromTimeline(
      result.timeline,
      result.context.currentDate
    );

    return {
      timeline: result.timeline,
      daySchedule,
      weeklyPlan,
      weekBlocks,
      nextTaskBlock,
      unscheduledTasks: result.unscheduledTasks,
      explainability: result.explainability,
      result,
    };
  }, [signature]);
}
