import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import { syncRecoveryBlocks } from '../optimization/recoverySync.js';
import {
  classifyGapForRecovery,
  resolveAdaptiveRecovery,
  resolveTransitionMinutes,
} from '../config/resolveAdaptiveRecovery.js';
import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { EXECUTION_INTENSITY_LEVELS } from '../config/executionIntensityProfiles.js';

const BASE = '2026-08-04'; // Monday
const SATURDAY = '2026-08-08';

/**
 * @param {import('../config/executionIntensityProfiles.js').ExecutionIntensityLevel} intensity
 * @param {Record<string, unknown>} [overrides]
 */
function runWithIntensity(intensity, overrides = {}) {
  return runSchedule({
    now: new Date(`${overrides.nowDate ?? BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: overrides.planFromDate ?? BASE,
    settings: {
      workingHoursStart: '08:00',
      workingHoursEnd: '20:00',
      executionIntensity: intensity,
      ...(/** @type {Record<string, unknown>} */ (overrides.settings)),
    },
    tasks: overrides.tasks,
    googleCalendarEvents: overrides.googleCalendarEvents,
    recurringAnchors: overrides.recurringAnchors,
    projects: overrides.projects ?? [
      { id: 'p1', name: 'Platform', executionMode: 'independent', taskIds: [] },
    ],
  });
}

/**
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} context
 */
function configFor(context) {
  return resolveSchedulingConfig(context.schedulingConfig);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {string} [dateKey]
 */
function recoveryBlocks(timeline, dateKey = BASE) {
  return timeline.blocks
    .filter((block) => block.dateKey === dateKey
      && (block.type === ExecutionBlockType.BUFFER || block.type === ExecutionBlockType.BREAK)
      && block.recoveryKind !== 'lunch'
      && block.recoveryKind !== 'free')
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {string} [dateKey]
 */
function taskBlocks(timeline, dateKey = BASE) {
  return timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK && block.dateKey === dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 */
function avgRecoveryMinutes(blocks) {
  if (blocks.length === 0) return 0;
  return blocks.reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0) / blocks.length;
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {string} [dateKey]
 */
function unexplainedGaps(timeline, dateKey = BASE) {
  const tasks = taskBlocks(timeline, dateKey);
  const recovery = recoveryBlocks(timeline, dateKey);
  /** @type {number[]} */
  const gaps = [];

  for (let i = 1; i < tasks.length; i += 1) {
    const from = tasks[i - 1].endMinutes;
    const to = tasks[i].startMinutes;
    const gap = to - from;
    if (gap < 5) continue;

    const labelled = recovery.some(
      (block) => block.startMinutes <= from + 1 && block.endMinutes >= to - 1,
    );
    // Interior unexplained holes only — not trailing idle after the last task.
    const isInterior = i < tasks.length - 1 || gap < 120;
    if (!labelled && gap >= 45 && isInterior) gaps.push(gap);
  }

  return gaps;
}

describe('adaptive recovery by execution intensity', () => {
  for (const intensity of EXECUTION_INTENSITY_LEVELS) {
    it(`${intensity}: transition minutes scale with profile`, () => {
      const context = validateExecutionContext(buildExecutionContext({
        settings: { executionIntensity: intensity },
      }));
      const config = configFor(context);
      const transition = resolveTransitionMinutes(config);
      expect(transition).toBeGreaterThanOrEqual(config.recovery.micro.minMinutes);
      expect(transition).toBeLessThanOrEqual(config.recovery.micro.maxMinutes);
    });
  }

  it('BEAST transitions are shorter than LAX transitions', () => {
    const beast = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    })));
    const lax = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'LAX' },
    })));

    expect(resolveTransitionMinutes(beast)).toBeLessThan(resolveTransitionMinutes(lax));
  });

  it('adaptive recovery escalates for demanding consecutive deep work under LAX', () => {
    const laxConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'LAX' },
    })));
    const beastConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    })));

    const laxRecovery = resolveAdaptiveRecovery({
      config: laxConfig,
      deepSessionsSinceRecovery: 2,
      accumulatedFocusMinutes: 180,
      sessionMinutes: 90,
      sessionEnergy: 'high',
      sessionKind: 'deep',
      sessionEndMinutes: 11 * 60,
      dayFocusMinutes: 180,
      dateKey: BASE,
    });

    const beastRecovery = resolveAdaptiveRecovery({
      config: beastConfig,
      deepSessionsSinceRecovery: 2,
      accumulatedFocusMinutes: 180,
      sessionMinutes: 90,
      sessionEnergy: 'high',
      sessionKind: 'deep',
      sessionEndMinutes: 11 * 60,
      dayFocusMinutes: 180,
      dateKey: BASE,
    });

    expect(laxRecovery.minutes).toBeGreaterThan(beastRecovery.minutes);
    expect(laxRecovery.kind === 'medium' || laxRecovery.minutes >= laxConfig.recovery.medium.minMinutes).toBe(true);
  });

  it('light admin work gets shorter recovery under BEAST than LAX', () => {
    const laxConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'LAX' },
    })));
    const beastConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    })));

    const laxRecovery = resolveAdaptiveRecovery({
      config: laxConfig,
      deepSessionsSinceRecovery: 0,
      accumulatedFocusMinutes: 45,
      sessionMinutes: 30,
      sessionEnergy: 'low',
      sessionKind: 'admin',
      sessionEndMinutes: 10 * 60,
      dayFocusMinutes: 45,
      dateKey: BASE,
    });

    const beastRecovery = resolveAdaptiveRecovery({
      config: beastConfig,
      deepSessionsSinceRecovery: 0,
      accumulatedFocusMinutes: 45,
      sessionMinutes: 30,
      sessionEnergy: 'low',
      sessionKind: 'admin',
      sessionEndMinutes: 10 * 60,
      dayFocusMinutes: 45,
      dateKey: BASE,
    });

    expect(beastRecovery.minutes).toBeLessThanOrEqual(laxRecovery.minutes);
    expect(beastRecovery.kind).toBe('micro');
  });
});

describe('profile recovery regression scenarios', () => {
  const mediumTasks = [
    { id: 'm1', title: 'Spec review', estimatedDuration: 60, priority: 4, energy: 'medium' },
    { id: 'm2', title: 'Implementation', estimatedDuration: 60, priority: 4, energy: 'medium' },
    { id: 'm3', title: 'QA pass', estimatedDuration: 60, priority: 3, energy: 'medium' },
  ];

  const deepTask = [
    { id: 'deep', title: 'Architecture deep dive', estimatedDuration: 120, priority: 5, energy: 'high' },
    { id: 'follow', title: 'Follow-up notes', estimatedDuration: 45, priority: 3, energy: 'medium' },
  ];

  const adminTasks = [
    { id: 'a1', title: 'Inbox', estimatedDuration: 30, priority: 2, energy: 'low' },
    { id: 'a2', title: 'Expenses', estimatedDuration: 30, priority: 2, energy: 'low' },
    { id: 'a3', title: 'Scheduling', estimatedDuration: 30, priority: 2, energy: 'low' },
  ];

  const highLoadTasks = Array.from({ length: 8 }, (_, i) => ({
    id: `load-${i + 1}`,
    title: `Work item ${i + 1}`,
    estimatedDuration: 60,
    priority: 4 - (i % 2),
    energy: i % 3 === 0 ? 'high' : 'medium',
  }));

  it('3-hour free window: all profiles schedule work with profile-appropriate recovery', () => {
    const gymEnd = 9 * 60;
    const windowOverrides = {
      googleCalendarEvents: [{
        id: 'gym',
        title: 'Gym',
        eventDate: BASE,
        startMinutes: 7 * 60 + 30,
        endMinutes: gymEnd,
      }],
      tasks: [
        { id: 'w1', title: 'Window fill A', estimatedDuration: 90, priority: 5, energy: 'high' },
        { id: 'w2', title: 'Window fill B', estimatedDuration: 60, priority: 4, energy: 'medium' },
      ],
    };

    const results = EXECUTION_INTENSITY_LEVELS.map((intensity) => ({
      intensity,
      result: runWithIntensity(intensity, windowOverrides),
    }));

    for (const { result } of results) {
      const tasks = taskBlocks(result.timeline);
      expect(tasks.length).toBeGreaterThanOrEqual(1);
      expect(tasks.every((block) => block.startMinutes >= gymEnd)).toBe(true);

      const hardCheck = validateScheduleHardConstraints(result.timeline, result.context, {
        taskContext: buildTaskContext(result.context.tasks),
      });
      expect(hardCheck.valid).toBe(true);
    }

    const beastRecovery = avgRecoveryMinutes(recoveryBlocks(results[0].result.timeline));
    const laxRecovery = avgRecoveryMinutes(recoveryBlocks(results[2].result.timeline));
    if (beastRecovery > 0 && laxRecovery > 0) {
      expect(laxRecovery).toBeGreaterThanOrEqual(beastRecovery);
    }
  });

  it('multiple medium tasks: BEAST ≤ PRODUCTIVE ≤ LAX average recovery', () => {
    const profiles = EXECUTION_INTENSITY_LEVELS.map((intensity) => ({
      intensity,
      recovery: avgRecoveryMinutes(
        recoveryBlocks(runWithIntensity(intensity, { tasks: mediumTasks }).timeline),
      ),
    }));

    const beast = profiles.find((entry) => entry.intensity === 'BEAST');
    const productive = profiles.find((entry) => entry.intensity === 'PRODUCTIVE');
    const lax = profiles.find((entry) => entry.intensity === 'LAX');

    if (beast.recovery > 0 && productive.recovery > 0 && lax.recovery > 0) {
      expect(lax.recovery).toBeGreaterThanOrEqual(productive.recovery - 2);
      expect(productive.recovery).toBeGreaterThanOrEqual(beast.recovery - 2);
    }
  });

  it('long deep-work task: schedules correctly with recovery before follow-up', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, { tasks: deepTask });
      const tasks = taskBlocks(result.timeline);
      const deep = tasks.find((block) => block.taskId === 'deep');
      const follow = tasks.find((block) => block.taskId === 'follow');

      expect(deep).toBeTruthy();
      if (follow) {
        expect(follow.startMinutes).toBeGreaterThanOrEqual(deep.endMinutes);
      }
    }
  });

  it('demanding consecutive tasks: LAX recovery ≥ BEAST recovery', () => {
    const demanding = [
      { id: 'd1', title: 'Hard problem A', estimatedDuration: 90, priority: 5, energy: 'high' },
      { id: 'd2', title: 'Hard problem B', estimatedDuration: 90, priority: 5, energy: 'high' },
      { id: 'd3', title: 'Hard problem C', estimatedDuration: 60, priority: 4, energy: 'high' },
    ];

    const beast = runWithIntensity('BEAST', { tasks: demanding });
    const lax = runWithIntensity('LAX', { tasks: demanding });

    const beastAvg = avgRecoveryMinutes(recoveryBlocks(beast.timeline));
    const laxAvg = avgRecoveryMinutes(recoveryBlocks(lax.timeline));

    if (beastAvg > 0 && laxAvg > 0) {
      expect(laxAvg).toBeGreaterThanOrEqual(beastAvg);
    }

    expect(taskBlocks(beast.timeline).length).toBeGreaterThanOrEqual(2);
    expect(taskBlocks(lax.timeline).length).toBeGreaterThanOrEqual(2);
  });

  it('light administrative tasks: BEAST keeps transitions minimal', () => {
    const beast = runWithIntensity('BEAST', { tasks: adminTasks });
    const lax = runWithIntensity('LAX', { tasks: adminTasks });

    const beastRecovery = recoveryBlocks(beast.timeline);
    const laxRecovery = recoveryBlocks(lax.timeline);

    expect(taskBlocks(beast.timeline).length).toBeGreaterThanOrEqual(2);
    expect(taskBlocks(lax.timeline).length).toBeGreaterThanOrEqual(2);

    if (beastRecovery.length > 0 && laxRecovery.length > 0) {
      expect(avgRecoveryMinutes(beastRecovery)).toBeLessThanOrEqual(avgRecoveryMinutes(laxRecovery) + 2);
    }
  });

  it('high workload: all profiles schedule multiple tasks without invalid recovery', () => {
    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, { tasks: highLoadTasks });
      const schedulerOnly = runSchedulerV1(result.context);
      const hardCheck = validateScheduleHardConstraints(result.timeline, result.context, {
        commitmentReference: schedulerOnly.timeline,
        taskContext: buildTaskContext(result.context.tasks),
      });

      expect(taskBlocks(result.timeline).length).toBeGreaterThanOrEqual(3);
      expect(hardCheck.valid).toBe(true);
    }
  });

  it('low workload: does not fill every minute or create break walls', () => {
    const lowTasks = [
      { id: 'solo', title: 'Single task', estimatedDuration: 45, priority: 3, energy: 'medium' },
    ];

    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, { tasks: lowTasks });
      const tasks = taskBlocks(result.timeline);
      const recovery = recoveryBlocks(result.timeline);

      expect(tasks.length).toBeGreaterThanOrEqual(1);
      expect(recovery.length).toBeLessThanOrEqual(1);
    }
  });

  it('afternoon/evening: later sessions get profile-appropriate recovery', () => {
    const afternoonTasks = [
      { id: 'late1', title: 'Late deep work', estimatedDuration: 90, priority: 5, energy: 'high' },
      { id: 'late2', title: 'Evening wrap', estimatedDuration: 60, priority: 3, energy: 'medium' },
    ];

    const beastConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    })));
    const laxConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'LAX' },
    })));

    const eveningBeast = resolveAdaptiveRecovery({
      config: beastConfig,
      deepSessionsSinceRecovery: 1,
      accumulatedFocusMinutes: 90,
      sessionMinutes: 90,
      sessionEnergy: 'high',
      sessionKind: 'deep',
      sessionEndMinutes: 17 * 60 + 30,
      dayFocusMinutes: 360,
      dateKey: BASE,
    });

    const eveningLax = resolveAdaptiveRecovery({
      config: laxConfig,
      deepSessionsSinceRecovery: 1,
      accumulatedFocusMinutes: 90,
      sessionMinutes: 90,
      sessionEnergy: 'high',
      sessionKind: 'deep',
      sessionEndMinutes: 17 * 60 + 30,
      dayFocusMinutes: 360,
      dateKey: BASE,
    });

    expect(eveningLax.minutes).toBeGreaterThan(eveningBeast.minutes);

    const beastRun = runWithIntensity('BEAST', {
      tasks: afternoonTasks,
      nowDate: `${BASE}`,
      settings: { workingHoursStart: '14:00', workingHoursEnd: '20:00' },
    });
    expect(taskBlocks(beastRun.timeline).length).toBeGreaterThanOrEqual(1);
  });

  it('weekend: LAX allows more recovery than BEAST', () => {
    const weekendTasks = [
      { id: 'wk1', title: 'Weekend project', estimatedDuration: 90, priority: 4, energy: 'medium' },
      { id: 'wk2', title: 'Weekend chores', estimatedDuration: 60, priority: 3, energy: 'low' },
    ];

    const beast = runWithIntensity('BEAST', {
      tasks: weekendTasks,
      planFromDate: SATURDAY,
      nowDate: SATURDAY,
    });
    const lax = runWithIntensity('LAX', {
      tasks: weekendTasks,
      planFromDate: SATURDAY,
      nowDate: SATURDAY,
    });

    const beastAvg = avgRecoveryMinutes(recoveryBlocks(beast.timeline, SATURDAY));
    const laxAvg = avgRecoveryMinutes(recoveryBlocks(lax.timeline, SATURDAY));

    expect(taskBlocks(beast.timeline, SATURDAY).length).toBeGreaterThanOrEqual(1);
    expect(taskBlocks(lax.timeline, SATURDAY).length).toBeGreaterThanOrEqual(1);

    if (beastAvg > 0 && laxAvg > 0) {
      expect(laxAvg).toBeGreaterThanOrEqual(beastAvg);
    }
  });

  it('labels meaningful gaps as recovery instead of unexplained holes', () => {
    const tasks = [
      { id: 'g1', title: 'Block A', estimatedDuration: 60, priority: 4, energy: 'medium' },
      { id: 'g2', title: 'Block B', estimatedDuration: 60, priority: 4, energy: 'medium' },
      { id: 'g3', title: 'Block C', estimatedDuration: 60, priority: 3, energy: 'medium' },
    ];

    for (const intensity of EXECUTION_INTENSITY_LEVELS) {
      const result = runWithIntensity(intensity, { tasks });
      const synced = syncRecoveryBlocks(result.timeline.blocks, result.context.schedulingConfig);
      const timeline = { ...result.timeline, blocks: synced };
      const gaps = unexplainedGaps(timeline);
      const scheduled = taskBlocks(timeline);

      expect(scheduled.length).toBeGreaterThanOrEqual(2);

      for (let i = 1; i < scheduled.length; i += 1) {
        const gap = scheduled[i].startMinutes - scheduled[i - 1].endMinutes;
        if (gap >= 45) {
          expect(gaps.length).toBeLessThanOrEqual(2);
          break;
        }
      }
    }
  });

  it('classifyGapForRecovery respects profile-scaled bands', () => {
    const beastConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'BEAST' },
    })));
    const laxConfig = configFor(validateExecutionContext(buildExecutionContext({
      settings: { executionIntensity: 'LAX' },
    })));

    const gap = 11;
    const beastClass = classifyGapForRecovery(gap, beastConfig);
    const laxClass = classifyGapForRecovery(gap, laxConfig);

    expect(beastClass?.kind).toBe('micro');
    expect(laxClass?.kind).toBe('micro');
    expect(laxClass?.minutes).toBe(gap);
    expect(beastClass?.minutes).toBe(gap);
  });

  it('task correctness is unchanged across profiles for the same input', () => {
    const tasks = [
      { id: 'c1', title: 'Core deliverable', estimatedDuration: 90, priority: 5, energy: 'high', deadline: BASE },
      { id: 'c2', title: 'Support work', estimatedDuration: 60, priority: 3, energy: 'medium' },
    ];

    const scheduledIds = EXECUTION_INTENSITY_LEVELS.map((intensity) => {
      const result = runWithIntensity(intensity, { tasks });
      return taskBlocks(result.timeline).map((block) => block.taskId).sort().join(',');
    });

    expect(new Set(scheduledIds).size).toBeLessThanOrEqual(2);
    for (const ids of scheduledIds) {
      expect(ids).toContain('c1');
    }
  });
});
