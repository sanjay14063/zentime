import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from './schedulerV1.js';
import { insertCommitments } from './passes/insertCommitments.js';
import { computeFreeTime } from './passes/computeFreeTime.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import {
  enrichContextWithPlanningHorizon,
  isBlockBeforePlanningStart,
  resolvePlanningHorizon,
  trimFreeWindowsToPlanningStart,
} from './planningHorizon.js';

const MONDAY = '2026-08-03';
const WEDNESDAY = '2026-08-05';
const WED_1426 = 14 * 60 + 26;

/** @returns {import('../models/ExecutionContext.ts').ExecutionContext} */
function ctx(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${WEDNESDAY}T14:26:00.000Z`),
    timezone: 'UTC',
    planFromDate: MONDAY,
    horizonDays: 7,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    ...overrides,
  }));
}

describe('planningHorizon', () => {
  it('sets planningStart to current time on Wednesday 14:26', () => {
    const context = ctx();
    expect(context.planningStart?.dateKey).toBe(WEDNESDAY);
    expect(context.planningStart?.minutes).toBe(WED_1426);
  });

  it('sets planningStart to meeting end when inside an active commitment', () => {
    const context = ctx({
      googleCalendarEvents: [{
        id: 'meet',
        title: 'Meeting',
        start: `${WEDNESDAY}T14:00:00.000Z`,
        end: `${WEDNESDAY}T15:00:00.000Z`,
        eventDate: WEDNESDAY,
        startMinutes: 840,
        endMinutes: 900,
      }],
    });

    const pass1 = insertCommitments(enrichContextWithPlanningHorizon(context));
    const enriched = enrichContextWithPlanningHorizon(context, pass1.commitmentBlocks);

    expect(enriched.planningStart?.minutes).toBe(900);
  });

  it('trims a partial free slot to planningStart', () => {
    const diagnostics = {
      pastFreeTimeRemovedMinutes: 0,
      trimmedFreeSlots: [],
      rescheduledPastTasks: 0,
    };

    const trimmed = trimFreeWindowsToPlanningStart(
      [{ dateKey: WEDNESDAY, startMinutes: 780, endMinutes: 960 }],
      WEDNESDAY,
      { dateKey: WEDNESDAY, minutes: WED_1426 },
      diagnostics,
      15,
    );

    expect(trimmed).toHaveLength(1);
    expect(trimmed[0].startMinutes).toBe(WED_1426);
    expect(trimmed[0].endMinutes).toBe(960);
    expect(diagnostics.trimmedFreeSlots).toHaveLength(1);
  });

  it('does not schedule new tasks before Wednesday 14:26 when week starts Monday', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Task A', estimatedDuration: 30, priority: 5 },
        { id: 't2', title: 'Task B', estimatedDuration: 45, priority: 4 },
        { id: 't3', title: 'Task C', estimatedDuration: 60, priority: 3 },
      ],
    });

    const result = runSchedulerV1(context);
    const taskBlocks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);

    expect(taskBlocks.length).toBeGreaterThan(0);
    for (const block of taskBlocks) {
      expect(isBlockBeforePlanningStart(block, result.context.planningStart)).toBe(false);
    }

    const beforeHorizon = taskBlocks.filter((b) => b.dateKey < WEDNESDAY);
    expect(beforeHorizon).toHaveLength(0);
  });

  it('returns past incomplete stable blocks to the pool and reschedules after planningStart', () => {
    const context = ctx({
      tasks: [{ id: 'past-task', title: 'Monday carryover', estimatedDuration: 45, priority: 8 }],
      stableBlocks: [{
        id: 'old-block',
        type: ExecutionBlockType.TASK,
        taskId: 'past-task',
        dateKey: MONDAY,
        startMinutes: 540,
        endMinutes: 585,
        title: 'Monday carryover',
        isLocked: false,
      }],
    });

    const result = runSchedulerV1(context);
    const mondayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === MONDAY,
    );

    expect(mondayTasks).toHaveLength(0);

    const futurePlacement = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'past-task',
    );

    expect(futurePlacement).toBeTruthy();
    expect(isBlockBeforePlanningStart(futurePlacement, result.context.planningStart)).toBe(false);
  });

  it('removes past-day free time from Monday and Tuesday', () => {
    const context = ctx();
    const pass1 = insertCommitments(enrichContextWithPlanningHorizon(context));
    const enriched = enrichContextWithPlanningHorizon(context, pass1.commitmentBlocks);
    const pass2 = computeFreeTime(enriched, pass1.state);

    expect(pass2.freeWindowsByDay.get(MONDAY)).toEqual([]);
    expect(pass2.freeWindowsByDay.get('2026-08-04')).toEqual([]);
    expect((pass2.freeWindowsByDay.get(WEDNESDAY) ?? []).length).toBeGreaterThan(0);
  });

  it('resolvePlanningHorizon exposes planningEnd within the week horizon', () => {
    const horizon = resolvePlanningHorizon(ctx());
    expect(horizon.planningEnd.dateKey).toBe('2026-08-09');
  });
});
