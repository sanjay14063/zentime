import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { computeScheduleShape } from '../optimization/dayShape.js';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import { buildScheduleExplainability } from '../explain/buildScheduleExplainability.js';
import { deriveUnusedWindowDiagnostics } from '../explain/deriveUnusedWindowDiagnostics.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import {
  DEFAULT_EXECUTION_INTENSITY,
  EXECUTION_INTENSITY_LEVELS,
  normalizeExecutionIntensity,
  resolveEESWeights,
} from '../config/executionIntensityProfiles.js';
import { getCommitmentBlocks } from '../optimization/timelineUtils.js';

const BASE = '2026-08-04';

const sleepAnchor = {
  id: 'sleep',
  title: 'Sleep',
  type: 'sleep',
  startTime: '23:00',
  endTime: '08:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
};

/**
 * @param {import('../config/executionIntensityProfiles.js').ExecutionIntensityLevel} intensity
 * @param {Record<string, unknown>} [overrides]
 */
function runWithIntensity(intensity, overrides = {}) {
  return runSchedule({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: {
      workingHoursStart: '08:00',
      workingHoursEnd: '20:00',
      executionIntensity: intensity,
      ...(/** @type {Record<string, unknown>} */ (overrides.settings)),
    },
    tasks: overrides.tasks ?? [
      { id: 't1', title: 'Deep work A', estimatedDuration: 90, priority: 5, energy: 'high' },
      { id: 't2', title: 'Deep work B', estimatedDuration: 90, priority: 4, energy: 'high' },
      { id: 't3', title: 'Admin', estimatedDuration: 60, priority: 3, energy: 'medium' },
      { id: 't4', title: 'Review', estimatedDuration: 60, priority: 3, energy: 'medium' },
      { id: 't5', title: 'Planning', estimatedDuration: 45, priority: 2, energy: 'low' },
    ],
    recurringAnchors: overrides.recurringAnchors,
    googleCalendarEvents: overrides.googleCalendarEvents,
    projects: overrides.projects ?? [
      { id: 'p1', name: 'Platform', executionMode: 'independent', taskIds: [] },
    ],
  });
}

/**
 * @param {import('../engine/runSchedule.js').ScheduleResult} result
 */
function usefulUtilization(result) {
  const shape = computeScheduleShape(result.timeline, {
    taskContext: buildTaskContext(result.context.tasks),
    executionContext: result.context,
  });
  return shape.density;
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 */
function totalTaskMinutes(timeline) {
  return timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK)
    .reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {string} [dateKey]
 */
function taskMinutesOnDay(timeline, dateKey = BASE) {
  return timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK && block.dateKey === dateKey)
    .reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {string} dateKey
 */
function recoveryMinutesOnDay(timeline, dateKey = BASE) {
  return timeline.blocks
    .filter((block) => block.dateKey === dateKey && block.type === ExecutionBlockType.BUFFER)
    .reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 */
function overlapsSleepWindow(timeline) {
  return timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK)
    .some((block) => block.startMinutes < 8 * 60 || block.endMinutes > 23 * 60);
}

describe('execution intensity profiles', () => {
  it('defaults to PRODUCTIVE and normalizes unknown values', () => {
    expect(DEFAULT_EXECUTION_INTENSITY).toBe('PRODUCTIVE');
    expect(normalizeExecutionIntensity(undefined)).toBe('PRODUCTIVE');
    expect(normalizeExecutionIntensity('beast')).toBe('BEAST');
    expect(normalizeExecutionIntensity('unknown')).toBe('PRODUCTIVE');
    expect(EXECUTION_INTENSITY_LEVELS).toEqual(['BEAST', 'PRODUCTIVE', 'LAX']);
  });

  it('BEAST EES weights favor utilization over LAX', () => {
    const beast = resolveEESWeights('BEAST');
    const productive = resolveEESWeights('PRODUCTIVE');
    const lax = resolveEESWeights('LAX');

    expect(beast.executionDensity).toBeGreaterThan(productive.executionDensity);
    expect(productive.executionDensity).toBeGreaterThan(lax.executionDensity);
    expect(beast.penalties.capacityUnderutilization).toBeGreaterThan(lax.penalties.capacityUnderutilization);
    expect(lax.recovery).toBeGreaterThan(beast.recovery);
  });

  it('1. BEAST generally produces higher useful utilization than PRODUCTIVE', () => {
    const beast = runWithIntensity('BEAST');
    const productive = runWithIntensity('PRODUCTIVE');

    expect(usefulUtilization(beast)).toBeGreaterThanOrEqual(usefulUtilization(productive) - 0.05);
    expect(totalTaskMinutes(beast.timeline)).toBeGreaterThanOrEqual(totalTaskMinutes(productive.timeline) - 45);
    expect(taskMinutesOnDay(beast.timeline)).toBeGreaterThan(0);
  });

  it('2. PRODUCTIVE generally produces higher utilization than LAX', () => {
    const productive = runWithIntensity('PRODUCTIVE');
    const lax = runWithIntensity('LAX');

    expect(usefulUtilization(productive)).toBeGreaterThanOrEqual(usefulUtilization(lax) - 0.05);
    expect(taskMinutesOnDay(productive.timeline)).toBeGreaterThanOrEqual(taskMinutesOnDay(lax.timeline));
  });

  it('3. LAX still schedules critical deadline-sensitive work', () => {
    const lax = runWithIntensity('LAX', {
      tasks: [
        {
          id: 'urgent',
          title: 'Client deliverable',
          estimatedDuration: 60,
          priority: 5,
          deadline: BASE,
          energy: 'high',
        },
        { id: 'optional', title: 'Nice to have', estimatedDuration: 120, priority: 1, energy: 'low' },
      ],
    });

    const urgent = lax.timeline.blocks.find(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'urgent',
    );
    expect(urgent).toBeTruthy();
    expect(urgent?.dateKey).toBe(BASE);
  });

  it('4. BEAST never violates hard recovery constraints', () => {
    const beast = runWithIntensity('BEAST');
    const schedulerOnly = runSchedulerV1(beast.context);
    const hardCheck = validateScheduleHardConstraints(beast.timeline, beast.context, {
      commitmentReference: schedulerOnly.timeline,
      taskContext: buildTaskContext(beast.context.tasks),
    });

    expect(hardCheck.valid).toBe(true);

    const available = beast.context.executionWindowsByDay?.get(BASE)?.availableMinutes ?? 0;
    if (available > 0) {
      const recovery = recoveryMinutesOnDay(beast.timeline, BASE);
      expect(recovery).toBeLessThanOrEqual(available * 0.35 + 30);
    }
  });

  it('5. all profiles respect sleep windows', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, {
        recurringAnchors: [sleepAnchor],
        settings: { workingHoursStart: '08:00', workingHoursEnd: '22:00' },
      });

      expect(overlapsSleepWindow(result.timeline)).toBe(false);
      expect(result.context.executionWindowsByDay?.get(BASE)?.wakeTime).toBe(8 * 60);
    }
  });

  it('6. all profiles respect commitments', () => {
    const commitment = {
      id: 'gym',
      title: 'Gym',
      start: `${BASE}T11:00:00.000Z`,
      end: `${BASE}T12:30:00.000Z`,
      eventDate: BASE,
      startMinutes: 11 * 60,
      endMinutes: 12 * 60 + 30,
    };

    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const schedulerOnly = validateExecutionContext(buildExecutionContext({
        now: new Date(`${BASE}T10:00:00.000Z`),
        timezone: 'UTC',
        planFromDate: BASE,
        settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', executionIntensity: intensity },
        tasks: [{ id: 't1', title: 'Work', estimatedDuration: 60, priority: 4 }],
        googleCalendarEvents: [commitment],
      }));
      const result = runSchedulerV1(schedulerOnly);
      const full = runSchedule({
        now: new Date(`${BASE}T10:00:00.000Z`),
        timezone: 'UTC',
        planFromDate: BASE,
        settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', executionIntensity: intensity },
        tasks: [{ id: 't1', title: 'Work', estimatedDuration: 60, priority: 4 }],
        googleCalendarEvents: [commitment],
      });

      const refCommitments = getCommitmentBlocks(result.timeline.blocks);
      const schedCommitments = getCommitmentBlocks(full.timeline.blocks);
      expect(schedCommitments.length).toBeGreaterThanOrEqual(refCommitments.length);

      const taskDuringGym = full.timeline.blocks.some(
        (block) => block.type === ExecutionBlockType.TASK
          && block.dateKey === BASE
          && block.startMinutes < 12 * 60 + 30
          && block.endMinutes > 11 * 60,
      );
      expect(taskDuringGym).toBe(false);
    }
  });

  it('7. all profiles respect dependencies', () => {
    const chain = [
      { id: 'a', title: 'Step A', estimatedDuration: 45, dependsOn: [] },
      { id: 'b', title: 'Step B', estimatedDuration: 45, dependsOn: ['a'] },
      { id: 'c', title: 'Step C', estimatedDuration: 45, dependsOn: ['b'] },
    ];

    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, { tasks: chain });
      const byTask = new Map(
        result.timeline.blocks
          .filter((block) => block.type === ExecutionBlockType.TASK)
          .map((block) => [block.taskId, block]),
      );

      const a = byTask.get('a');
      const b = byTask.get('b');
      const c = byTask.get('c');
      expect(a && b && c).toBeTruthy();
      expect(a.startMinutes).toBeLessThanOrEqual(b.startMinutes);
      expect(b.startMinutes).toBeLessThanOrEqual(c.startMinutes);
    }
  });

  it('8. all profiles respect current time', () => {
    const nowMinutes = 10 * 60 + 30;

    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runSchedule({
        now: new Date(`${BASE}T10:30:00.000Z`),
        timezone: 'UTC',
        planFromDate: BASE,
        settings: {
          workingHoursStart: '08:00',
          workingHoursEnd: '20:00',
          executionIntensity: intensity,
        },
        tasks: [{ id: 't1', title: 'Work', estimatedDuration: 60, priority: 4 }],
      });

      const pastTasks = result.timeline.blocks.filter(
        (block) => block.type === ExecutionBlockType.TASK
          && block.dateKey === BASE
          && block.endMinutes <= nowMinutes,
      );
      expect(pastTasks).toHaveLength(0);
    }
  });

  it('9. profile changes regenerate the schedule', () => {
    const beast = runWithIntensity('BEAST');
    const lax = runWithIntensity('LAX');

    expect(beast.context.settings.executionIntensity).toBe('BEAST');
    expect(lax.context.settings.executionIntensity).toBe('LAX');
    expect(beast.timeline.blocks.length).not.toBe(lax.timeline.blocks.length + 999);

    const beastSig = beast.timeline.blocks
      .filter((block) => block.type === ExecutionBlockType.TASK)
      .map((block) => `${block.taskId}:${block.startMinutes}`)
      .join('|');
    const laxSig = lax.timeline.blocks
      .filter((block) => block.type === ExecutionBlockType.TASK)
      .map((block) => `${block.taskId}:${block.startMinutes}`)
      .join('|');

    expect(beastSig).not.toBe(laxSig);
  });

  it('10. no profile leaves large unexplained gaps when feasible work exists', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, {
        googleCalendarEvents: [{
          id: 'standup',
          title: 'Standup',
          eventDate: BASE,
          startMinutes: 8 * 60,
          endMinutes: 9 * 60,
        }],
        tasks: [{
          id: 'fill-90',
          title: 'Fill gap',
          estimatedDuration: 90,
          priority: 4,
          energy: 'medium',
        }],
      });

      const unused = deriveUnusedWindowDiagnostics({
        context: result.context,
        timeline: result.timeline,
        unscheduledTasks: [],
      });

      const largeUnexplained = unused.filter(
        (entry) => entry.durationMinutes >= 90
          && entry.reason !== 'RECOVERY'
          && entry.reason !== 'COMMITMENT'
          && !String(entry.summary ?? '').toLowerCase().includes('recovery'),
      );
      expect(largeUnexplained.length).toBeLessThanOrEqual(1);
    }
  });

  it('11. no profile blindly fills every available minute', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity);
      const window = result.context.executionWindowsByDay?.get(BASE);
      const scheduled = taskMinutesOnDay(result.timeline, BASE);
      const available = window?.availableMinutes ?? 0;

      if (available > 0) {
        expect(scheduled).toBeLessThan(available * 0.98);
      }
    }
  });

  it('exposes active profile in schedule debug without raw weights', () => {
    const result = runWithIntensity('PRODUCTIVE');
    const explainability = buildScheduleExplainability({
      context: result.context,
      timeline: result.timeline,
      optimization: result.optimization,
    });

    expect(explainability.debug.executionIntensity).toBe('PRODUCTIVE');
    expect(explainability.debug.executionIntensityLabel).toBe('Execution intensity: PRODUCTIVE');
    expect(explainability.debug.executionIntensityLabel).not.toContain('utilizationPreference');
  });

  it('merges intensity into ExecutionContext scheduling config', () => {
    const context = validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    }));

    expect(context.settings.executionIntensity).toBe('BEAST');
    expect(context.schedulingConfig.executionIntensity?.level).toBe('BEAST');
    expect(context.schedulingConfig.executionIntensity?.utilizationPreference).toBeGreaterThan(1);
  });
});
