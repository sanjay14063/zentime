import { describe, expect, it } from 'vitest';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import { validateScheduleHardConstraints } from './validateScheduleHardConstraints.js';
import { HARD_CONSTRAINT_CODES } from './hardConstraintCodes.js';
import { buildTaskContext } from '../optimization/buildTaskContext.js';

const BASE = '2026-08-04';

/** @param {Record<string, unknown>} [overrides] */
function makeContext(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [
      { id: 't1', title: 'Alpha', priority: 5, estimatedDuration: 60 },
      { id: 't2', title: 'Beta', priority: 4, estimatedDuration: 45, dependsOn: ['t1'] },
    ],
    ...overrides,
  }));
}

/** @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline */
function cloneTimeline(timeline) {
  return JSON.parse(JSON.stringify(timeline));
}

describe('validateScheduleHardConstraints', () => {
  it('accepts a scheduler-produced timeline', () => {
    const context = makeContext();
    const { timeline } = runSchedulerV1(context);
    const result = validateScheduleHardConstraints(timeline, context, {
      commitmentReference: timeline,
      taskContext: buildTaskContext(context.tasks),
    });

    expect(result.valid).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it('rejects overlapping blocks on the same day', () => {
    const context = makeContext();
    const { timeline } = runSchedulerV1(context);
    const invalid = cloneTimeline(timeline);
    const tasks = invalid.blocks.filter((b) => b.type === ExecutionBlockType.TASK);
    if (tasks.length >= 2 && tasks[0].dateKey === tasks[1].dateKey) {
      tasks[1].startMinutes = tasks[0].startMinutes + 5;
      tasks[1].endMinutes = tasks[0].endMinutes + 5;
    } else {
      invalid.blocks.push({
        id: 'overlap-test',
        type: ExecutionBlockType.TASK,
        taskId: 't1',
        title: 'Overlap',
        dateKey: BASE,
        startMinutes: 480,
        endMinutes: 540,
      });
      invalid.blocks.push({
        id: 'overlap-test-2',
        type: ExecutionBlockType.TASK,
        taskId: 't2',
        title: 'Overlap 2',
        dateKey: BASE,
        startMinutes: 510,
        endMinutes: 570,
      });
    }

    const result = validateScheduleHardConstraints(invalid, context);

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.BLOCK_OVERLAP)).toBe(true);
  });

  it('rejects tasks scheduled before current time today', () => {
    const context = makeContext();
    const invalid = {
      horizonDays: 7,
      planFromDate: BASE,
      days: [],
      blocks: [{
        id: 'past',
        type: ExecutionBlockType.TASK,
        taskId: 't1',
        title: 'Past',
        dateKey: BASE,
        startMinutes: 480,
        endMinutes: 540,
      }],
    };

    const result = validateScheduleHardConstraints(invalid, context);

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.SCHEDULED_IN_PAST)).toBe(true);
  });

  it('rejects dependency order violations', () => {
    const context = makeContext();
    const invalid = {
      horizonDays: 7,
      planFromDate: BASE,
      days: [],
      blocks: [
        {
          id: 'dep',
          type: ExecutionBlockType.TASK,
          taskId: 't2',
          title: 'Dependent first',
          dateKey: BASE,
          startMinutes: 600,
          endMinutes: 645,
        },
        {
          id: 'blocker',
          type: ExecutionBlockType.TASK,
          taskId: 't1',
          title: 'Blocker second',
          dateKey: BASE,
          startMinutes: 660,
          endMinutes: 720,
        },
      ],
    };

    const result = validateScheduleHardConstraints(invalid, context, {
      taskContext: buildTaskContext(context.tasks),
    });

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.DEPENDENCY_ORDER)).toBe(true);
  });

  it('rejects tasks outside earliestStart / latestFinish windows', () => {
    const context = makeContext({
      tasks: [
        {
          id: 'windowed',
          title: 'Windowed',
          priority: 5,
          estimatedDuration: 60,
          earliestStartDate: '2026-08-06',
          latestFinishDate: '2026-08-07',
        },
      ],
    });
    const invalid = {
      horizonDays: 7,
      planFromDate: BASE,
      days: [],
      blocks: [{
        id: 'early',
        type: ExecutionBlockType.TASK,
        taskId: 'windowed',
        title: 'Too early',
        dateKey: BASE,
        startMinutes: 600,
        endMinutes: 660,
      }],
    };

    const result = validateScheduleHardConstraints(invalid, context, {
      taskContext: buildTaskContext(context.tasks),
    });

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.TIME_WINDOW)).toBe(true);
  });

  it('rejects modified commitment blocks', () => {
    const context = makeContext({
      googleCalendarEvents: [{
        id: 'evt',
        title: 'Meeting',
        start: `${BASE}T14:00:00.000Z`,
        end: `${BASE}T15:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 840,
        endMinutes: 900,
      }],
    });
    const { timeline } = runSchedulerV1(context);
    const invalid = cloneTimeline(timeline);
    const commitment = invalid.blocks.find((b) => b.type === ExecutionBlockType.COMMITMENT);
    expect(commitment).toBeTruthy();
    commitment.startMinutes += 15;
    commitment.endMinutes += 15;

    const result = validateScheduleHardConstraints(invalid, context, {
      commitmentReference: timeline,
    });

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.COMMITMENT_MODIFIED)).toBe(true);
  });

  it('rejects moved locked blocks', () => {
    const context = makeContext();
    const { timeline } = runSchedulerV1(context);
    const locked = cloneTimeline(timeline);
    const taskBlock = locked.blocks.find((b) => b.type === ExecutionBlockType.TASK);
    expect(taskBlock).toBeTruthy();
    taskBlock.isLocked = true;

    const moved = cloneTimeline(locked);
    const movedBlock = moved.blocks.find((b) => b.id === taskBlock.id);
    movedBlock.startMinutes += 30;
    movedBlock.endMinutes += 30;

    const result = validateScheduleHardConstraints(moved, context, {
      lockedReference: locked,
    });

    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.code === HARD_CONSTRAINT_CODES.LOCKED_BLOCK_MOVED)).toBe(true);
  });
});
