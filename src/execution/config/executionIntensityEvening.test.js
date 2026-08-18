import { describe, expect, it } from 'vitest';
import { addWeeks, startOfWeek } from 'date-fns';
import { runSchedule } from '../engine/runSchedule.js';
import { buildScheduleInputFromLegacy } from '../engine/scheduleInput.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { EXECUTION_INTENSITY_LEVELS } from './executionIntensityProfiles.js';

const MONDAY = '2026-08-03';
const TUESDAY = '2026-08-04';
const WEDNESDAY = '2026-08-05';
const TUE_1948 = 19 * 60 + 48;

const sleepAnchor = {
  id: 'sleep',
  title: 'Sleep',
  type: 'sleep',
  startTime: '23:00',
  endTime: '08:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
};

const eveningTasks = [
  { id: 't60', title: 'Task 60', estimatedDuration: 60, priority: 5 },
  { id: 't90', title: 'Task 90', estimatedDuration: 90, priority: 4 },
];

/**
 * @param {import('./executionIntensityProfiles.js').ExecutionIntensityLevel} intensity
 * @param {number} [nowMinutes]
 * @param {Record<string, unknown>} [overrides]
 */
function runEveningScenario(intensity, nowMinutes = TUE_1948, overrides = {}) {
  const hh = String(Math.floor(nowMinutes / 60)).padStart(2, '0');
  const mm = String(nowMinutes % 60).padStart(2, '0');
  const targetDate = new Date(`${TUESDAY}T${hh}:${mm}:00.000Z`);

  return runSchedule({
    now: targetDate,
    targetDate,
    timezone: 'UTC',
    weekStart: overrides.weekStart ?? new Date(`${MONDAY}T08:00:00.000Z`),
    settings: {
      workingHoursStart: '08:00',
      workingHoursEnd: '23:00',
      windDownMinutes: 60,
      enableWindDown: true,
      executionIntensity: intensity,
    },
    tasks: eveningTasks,
    recurringAnchors: [sleepAnchor],
    ...overrides,
  });
}

function taskMinutesOnDay(result, dateKey) {
  return result.timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK && block.dateKey === dateKey)
    .reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0);
}

describe('execution intensity profile change preserves today evening', () => {
  it('keeps today in the horizon when weekStart is in the future', () => {
    const futureWeekStart = startOfWeek(addWeeks(new Date(`${TUESDAY}T19:48:00.000Z`), 1), {
      weekStartsOn: 1,
    });

    const normalized = buildScheduleInputFromLegacy({
      targetDate: new Date(`${TUESDAY}T19:48:00.000Z`),
      weekStart: futureWeekStart,
      timezone: 'UTC',
      tasks: eveningTasks,
    });

    expect(normalized.planFromDate).toBe(TUESDAY);
  });

  it('schedules Tuesday evening work at 19:48 across intensity profiles', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runEveningScenario(intensity);

      expect(result.context.planningStart?.dateKey).toBe(TUESDAY);
      expect(result.context.planningStart?.minutes).toBe(TUE_1948);
      expect(taskMinutesOnDay(result, TUESDAY)).toBeGreaterThan(0);
    }
  });

  it('PRODUCTIVE → BEAST keeps Tuesday evening eligible', () => {
    const productive = runEveningScenario('PRODUCTIVE');
    const beast = runEveningScenario('BEAST');

    expect(taskMinutesOnDay(productive, TUESDAY)).toBeGreaterThan(0);
    expect(taskMinutesOnDay(beast, TUESDAY)).toBeGreaterThan(0);

    const beastOnlyFutureDays = beast.timeline.blocks
      .filter((block) => block.type === ExecutionBlockType.TASK)
      .every((block) => block.dateKey >= WEDNESDAY);
    expect(beastOnlyFutureDays).toBe(false);
  });

  it('BEAST → LAX keeps Tuesday evening eligible', () => {
    const beast = runEveningScenario('BEAST');
    const lax = runEveningScenario('LAX');

    expect(taskMinutesOnDay(beast, TUESDAY)).toBeGreaterThan(0);
    expect(taskMinutesOnDay(lax, TUESDAY)).toBeGreaterThan(0);
  });

  it('includes today when weekStart is next week', () => {
    const futureWeekStart = startOfWeek(addWeeks(new Date(`${TUESDAY}T19:48:00.000Z`), 1), {
      weekStartsOn: 1,
    });

    const result = runEveningScenario('PRODUCTIVE', TUE_1948, { weekStart: futureWeekStart });

    expect(result.context.planFromDate).toBe(TUESDAY);
    expect(taskMinutesOnDay(result, TUESDAY)).toBeGreaterThan(0);
  });

  it.each([
    ['08:00', 8 * 60],
    ['12:00', 12 * 60],
    ['16:00', 16 * 60],
    ['19:48', TUE_1948],
  ])('respects current time at %s when switching PRODUCTIVE → BEAST', (_label, nowMinutes) => {
    const productive = runEveningScenario('PRODUCTIVE', nowMinutes);
    const beast = runEveningScenario('BEAST', nowMinutes);

    expect(beast.context.planningStart?.dateKey).toBe(TUESDAY);
    expect(beast.context.planningStart?.minutes).toBe(nowMinutes);

    for (const block of beast.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK)) {
      expect(block.dateKey >= TUESDAY).toBe(true);
      if (block.dateKey === TUESDAY) {
        expect(block.startMinutes).toBeGreaterThanOrEqual(nowMinutes);
      }
    }

    if (taskMinutesOnDay(productive, TUESDAY) > 0) {
      expect(taskMinutesOnDay(beast, TUESDAY)).toBeGreaterThan(0);
    }
  });
});
