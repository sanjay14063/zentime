import { describe, expect, it } from 'vitest';
import { runSchedule } from '../engine/runSchedule.js';
import { toLegacyWeeklyPlan } from '../adapters/timelineAdapter.js';
import { deriveExecutionBlockAwareness } from '../adapters/executionBlockAwareness.js';
import { blockAllowsExecutionActions } from '../adapters/blockSemantics.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { isBlockBeforePlanningStart } from './planningHorizon.js';
import { makeTasks } from '../__fixtures__/scheduleInputs.js';

const SUNDAY = '2026-08-09';
const MONDAY = '2026-08-10';
const TUESDAY = '2026-08-11';

const SLEEP_ANCHOR = {
  id: 'sleep',
  title: 'Sleep',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  startTime: '23:00',
  endTime: '08:00',
  rigidityLevel: 'hard',
  category: 'sleep',
};

function scheduleAt(nowIso, overrides = {}) {
  return runSchedule({
    now: new Date(nowIso),
    timezone: 'UTC',
    planFromDate: nowIso.slice(0, 10),
    startTime: '08:00',
    endTime: '22:00',
    recurringAnchors: [SLEEP_ANCHOR],
    tasks: makeTasks(4, { estimatedDuration: 45 }),
    ...overrides,
  });
}

describe('schedulingSleepAndHorizon', () => {
  it('CASE 1: late Sunday schedules into Monday, not false no-capacity', () => {
    const result = scheduleAt(`${SUNDAY}T23:44:00.000Z`);
    const taskBlocks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);
    const legacy = toLegacyWeeklyPlan(result);

    expect(taskBlocks.length).toBeGreaterThan(0);

    const sundayTasks = taskBlocks.filter((b) => b.dateKey === SUNDAY);
    expect(sundayTasks).toHaveLength(0);

    const mondayTasks = taskBlocks.filter((b) => b.dateKey === MONDAY);
    expect(mondayTasks.length).toBeGreaterThan(0);

    for (const block of taskBlocks) {
      expect(isBlockBeforePlanningStart(block, result.context.planningStart)).toBe(false);
    }

    const falseCapacityMsg = legacy.unscheduledTasks.every(
      (t) => !/no availability this week/i.test(t.reason),
    );
    expect(falseCapacityMsg).toBe(true);
  });

  it('CASE 2: Tuesday 14:30 never schedules a 60m task before 14:30', () => {
    const result = scheduleAt(`${TUESDAY}T14:30:00.000Z`, {
      tasks: [{ id: 'focus-task', title: 'Deep work', estimatedDuration: 60, priority: 5 }],
    });

    const taskBlocks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'focus-task',
    );

    expect(taskBlocks.length).toBeGreaterThan(0);
    for (const block of taskBlocks) {
      if (block.dateKey === TUESDAY) {
        expect(block.startMinutes).toBeGreaterThanOrEqual(14 * 60 + 30);
      }
    }
  });

  it('CASE 3: tasks never overlap overnight sleep', () => {
    const result = scheduleAt(`${MONDAY}T10:00:00.000Z`);
    const commitments = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
    const tasks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);

    expect(commitments.some((b) => /sleep/i.test(String(b.title)))).toBe(true);
    expect(tasks.length).toBeGreaterThan(0);

    for (const task of tasks) {
      for (const commitment of commitments) {
        if (commitment.dateKey !== task.dateKey) continue;
        const overlaps = task.startMinutes < commitment.endMinutes
          && commitment.startMinutes < task.endMinutes;
        expect(overlaps, `${task.title} overlaps sleep on ${task.dateKey}`).toBe(false);
      }
    }
  });

  it('CASE 4: sleep block is not executable and yields no current task', () => {
    const timeline = {
      blocks: [
        {
          id: 'sleep-seg',
          type: 'COMMITMENT',
          category: 'sleep',
          title: 'Sleep',
          dateKey: SUNDAY,
          startMinutes: 1380,
          endMinutes: 1440,
        },
      ],
    };

    const awareness = deriveExecutionBlockAwareness({
      timeline,
      dateKey: SUNDAY,
      nowMinutes: 23 * 60 + 15,
    });

    expect(awareness.inSleepWindow).toBe(true);
    expect(awareness.currentBlock).toBeNull();
    expect(blockAllowsExecutionActions({
      type: 'scheduled',
      category: 'sleep',
      name: 'Sleep',
      sourceType: 'commitment',
    })).toBe(false);
  });

  it('CASE 5: a 120m task can split across two windows when capacity allows', () => {
    const result = runSchedule({
      now: new Date(`${MONDAY}T09:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: MONDAY,
      startTime: '08:00',
      endTime: '22:00',
      recurringAnchors: [SLEEP_ANCHOR],
      tasks: [{ id: 'long-task', title: 'Long report', estimatedDuration: 120, priority: 5 }],
    });

    const blocks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'long-task',
    );

    expect(blocks.length).toBeGreaterThan(0);
    const totalMinutes = blocks.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);
    expect(totalMinutes).toBeGreaterThanOrEqual(120);
  });

  it('CASE 6: Monday school 08:00–16:00 leaves afternoon schedulable', () => {
    const result = runSchedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: MONDAY,
      startTime: '08:00',
      endTime: '22:00',
      recurringAnchors: [
        SLEEP_ANCHOR,
        {
          id: 'school',
          title: 'School',
          daysOfWeek: [1],
          startTime: '08:00',
          endTime: '16:00',
          rigidityLevel: 'hard',
        },
      ],
      tasks: makeTasks(3, { estimatedDuration: 60 }),
    });

    const mondayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === MONDAY,
    );

    expect(mondayTasks.length).toBeGreaterThan(0);
    for (const block of mondayTasks) {
      expect(block.startMinutes).toBeGreaterThanOrEqual(16 * 60);
    }
  });

  it('CASE 7: dependency-blocked only when dependency genuinely prevents scheduling', () => {
    const result = runSchedule({
      now: new Date(`${MONDAY}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: MONDAY,
      startTime: '08:00',
      endTime: '22:00',
      tasks: [
        { id: 'dep-a', title: 'Step A', estimatedDuration: 30, dependsOn: ['dep-b'], priority: 5 },
        { id: 'dep-b', title: 'Step B', estimatedDuration: 30, dependsOn: ['dep-a'], priority: 4 },
      ],
    });

    const legacy = toLegacyWeeklyPlan(result);
    const blockedA = legacy.unscheduledTasks.find((t) => t.taskId === 'dep-a');
    const blockedB = legacy.unscheduledTasks.find((t) => t.taskId === 'dep-b');
    const scheduledEither = result.timeline.blocks.some(
      (b) => b.type === ExecutionBlockType.TASK && (b.taskId === 'dep-a' || b.taskId === 'dep-b'),
    );

    expect(scheduledEither).toBe(false);
    expect(blockedA?.bucket).toBe('blocked');
    expect(blockedB?.bucket).toBe('blocked');
    expect(blockedA?.reason.toLowerCase()).toMatch(/depend|blocked/);
  });
});
