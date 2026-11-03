import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { isDerivedRecoveryBlock, syncRecoveryBlocks } from './recoverySync.js';

const DATE = '2026-08-05';

/**
 * @param {Partial<import('../models/ExecutionBlock.ts').ExecutionBlock>} overrides
 */
const task = (overrides) => ({
  id: `t-${overrides.startMinutes}`,
  type: ExecutionBlockType.TASK,
  dateKey: DATE,
  isLocked: false,
  source: 'schedulerV1.sessions',
  taskId: 'task',
  ...overrides,
});

/**
 * @param {Partial<import('../models/ExecutionBlock.ts').ExecutionBlock>} overrides
 */
const recovery = (overrides) => ({
  id: `r-${overrides.startMinutes}`,
  type: ExecutionBlockType.BUFFER,
  dateKey: DATE,
  isLocked: true,
  source: 'schedulerV1.sessions',
  recoveryKind: 'micro',
  ...overrides,
});

describe('recovery classification', () => {
  it('treats session recovery as derived but leaves lunch alone', () => {
    expect(isDerivedRecoveryBlock(recovery({ startMinutes: 600, endMinutes: 615 }))).toBe(true);

    const lunch = recovery({
      startMinutes: 720,
      endMinutes: 765,
      type: ExecutionBlockType.BREAK,
      recoveryKind: 'lunch',
    });
    expect(isDerivedRecoveryBlock(lunch)).toBe(false);

    const userBreak = recovery({
      startMinutes: 600,
      endMinutes: 615,
      source: 'user',
      recoveryKind: undefined,
    });
    expect(isDerivedRecoveryBlock(userBreak)).toBe(false);
  });
});

describe('syncRecoveryBlocks', () => {
  it('drops recovery left behind when its session moved away', () => {
    const blocks = [
      task({ startMinutes: 480, endMinutes: 525 }),
      recovery({ startMinutes: 525, endMinutes: 540 }),
    ];

    const synced = syncRecoveryBlocks(blocks);

    expect(synced).toHaveLength(1);
    expect(synced[0].type).toBe(ExecutionBlockType.TASK);
  });

  it('emits recovery in a gap between two work blocks', () => {
    const blocks = [
      task({ startMinutes: 480, endMinutes: 570 }),
      task({ startMinutes: 585, endMinutes: 675 }),
    ];

    const synced = syncRecoveryBlocks(blocks);
    const emitted = synced.filter((b) => b.type === ExecutionBlockType.BUFFER);

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      startMinutes: 570,
      endMinutes: 585,
      recoveryKind: 'micro',
    });
  });

  it('escalates the label with the size of the gap', () => {
    const gapOf = (minutes) => {
      const synced = syncRecoveryBlocks([
        task({ startMinutes: 480, endMinutes: 570 }),
        task({ startMinutes: 570 + minutes, endMinutes: 660 + minutes }),
      ]);
      return synced.find((b) => b.recoveryKind != null);
    };

    expect(gapOf(12).recoveryKind).toBe('micro');
    expect(gapOf(25).recoveryKind).toBe('medium');
    expect(gapOf(40).recoveryKind).toBe('long');
  });

  it('labels a gap far longer than any recovery band as free time', () => {
    const blocks = [
      task({ startMinutes: 480, endMinutes: 570 }),
      task({ startMinutes: 900, endMinutes: 960 }),
    ];

    const synced = syncRecoveryBlocks(blocks);
    const free = synced.find((b) => b.recoveryKind === 'free');

    expect(free).toBeTruthy();
    expect(free.startMinutes).toBe(570);
    expect(free.endMinutes).toBe(900);
    expect(free.title).toBe('Recovery / Free time');
  });

  it('never emits recovery that overlaps the following task', () => {
    const blocks = [
      task({ startMinutes: 480, endMinutes: 570 }),
      task({ startMinutes: 582, endMinutes: 660 }),
    ];

    const synced = syncRecoveryBlocks(blocks);
    const extra = synced.filter((b) => b.type !== ExecutionBlockType.TASK);

    extra.forEach((block) => {
      expect(block.endMinutes).toBeLessThanOrEqual(582);
      expect(block.startMinutes).toBeGreaterThanOrEqual(570);
    });
  });

  it('does not label a gap that a reserved break already explains', () => {
    const lunch = recovery({
      startMinutes: 720,
      endMinutes: 765,
      type: ExecutionBlockType.BREAK,
      recoveryKind: 'lunch',
    });
    const blocks = [
      task({ startMinutes: 660, endMinutes: 720 }),
      lunch,
      task({ startMinutes: 765, endMinutes: 825 }),
    ];

    const synced = syncRecoveryBlocks(blocks);
    const breaks = synced.filter((b) => b.recoveryKind != null);

    expect(breaks).toHaveLength(1);
    expect(breaks[0].recoveryKind).toBe('lunch');
  });

  it('honours a custom recovery band', () => {
    const synced = syncRecoveryBlocks(
      [
        task({ startMinutes: 480, endMinutes: 505 }),
        task({ startMinutes: 510, endMinutes: 535 }),
      ],
      { recovery: { micro: { minMinutes: 5, maxMinutes: 5 }, minEmittedMinutes: 5 } }
    );

    expect(synced.find((b) => b.recoveryKind != null)).toMatchObject({
      startMinutes: 505,
      endMinutes: 510,
      recoveryKind: 'micro',
    });
  });
});

describe('optimized schedules keep recovery meaningful', () => {
  const tasks = [
    { id: 'a', title: 'Write architecture spec', estimatedDuration: 90, priority: 'high', energy: 'high', projectId: 'p1' },
    { id: 'b', title: 'Refactor billing module', estimatedDuration: 120, priority: 'high', energy: 'high', projectId: 'p1' },
    { id: 'c', title: 'Review PR queue', estimatedDuration: 45, priority: 'medium', energy: 'medium', projectId: 'p2' },
    { id: 'd', title: 'Reply to emails', estimatedDuration: 20, priority: 'low', energy: 'low' },
    { id: 'e', title: 'Update expense report', estimatedDuration: 15, priority: 'low', energy: 'low' },
    { id: 'f', title: 'File invoices', estimatedDuration: 15, priority: 'low', energy: 'low' },
    { id: 'g', title: 'Design review notes', estimatedDuration: 60, priority: 'medium', energy: 'medium', projectId: 'p2' },
  ];

  const optimized = () => runSchedule({
    tasks,
    projects: [{ id: 'p1', name: 'Platform' }, { id: 'p2', name: 'Design' }],
    targetDate: DATE,
    planFromDate: DATE,
    now: new Date(`${DATE}T07:00:00`),
    userBlocks: [{ id: 'standup', title: 'Standup', dateKey: DATE, startTime: '09:30', endTime: '09:45' }],
    peakHours: ['09:00-12:00'],
    startTime: '08:00',
    endTime: '18:00',
  }, { optimize: true });

  it('never leaves a break that no work leads into or out of', () => {
    const { timeline } = optimized();

    for (const day of timeline.days) {
      const tasksOnDay = day.blocks
        .filter((b) => b.type === ExecutionBlockType.TASK)
        .sort((a, b) => a.startMinutes - b.startMinutes);
      const breaks = day.blocks.filter(
        (b) => (b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER)
          && b.recoveryKind !== 'lunch'
          && b.recoveryKind !== 'free'
      );

      for (const block of breaks) {
        const workBefore = tasksOnDay.some((t) => t.endMinutes <= block.startMinutes);
        const workAfter = tasksOnDay.some((t) => t.startMinutes >= block.endMinutes);
        expect(
          workBefore && workAfter,
          `${block.recoveryKind} break at ${block.startMinutes} on ${day.dateKey} sits outside any session`
        ).toBe(true);
      }
    }
  });

  it('keeps separate sessions far enough apart for the break they earned', () => {
    const { timeline } = optimized();
    const { micro, breakAfterSessionMinutes, shortTransitionMinutes } = DEFAULT_SCHEDULING_CONFIG.recovery;

    for (const day of timeline.days) {
      const tasksOnDay = day.blocks
        .filter((b) => b.type === ExecutionBlockType.TASK)
        .sort((a, b) => a.startMinutes - b.startMinutes);

      for (let i = 1; i < tasksOnDay.length; i += 1) {
        const prev = tasksOnDay[i - 1];
        const next = tasksOnDay[i];
        const gap = next.startMinutes - prev.endMinutes;

        if (prev.sessionId && prev.sessionId === next.sessionId) {
          // Batched tasks run straight on: the break belongs after the session.
          expect(gap).toBe(DEFAULT_SCHEDULING_CONFIG.recovery.withinSessionMinutes);
          continue;
        }

        const sessionBlocks = tasksOnDay.filter((b) => prev.sessionId && b.sessionId === prev.sessionId);
        const sessionMinutes = sessionBlocks.length > 0
          ? sessionBlocks.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0)
          : prev.endMinutes - prev.startMinutes;
        const required = sessionMinutes >= breakAfterSessionMinutes
          ? micro.minMinutes
          : shortTransitionMinutes;

        expect(
          gap,
          `only ${gap}m between sessions at ${prev.endMinutes} on ${day.dateKey}`
        ).toBeGreaterThanOrEqual(required);
      }
    }
  });

  it('reports sessions that match the blocks actually on the timeline', () => {
    const { timeline, explainability } = optimized();

    for (const session of explainability.sessions) {
      const day = timeline.days.find((d) => d.dateKey === session.dateKey);
      const covered = day.blocks.filter(
        (b) => b.type === ExecutionBlockType.TASK
          && b.startMinutes >= session.startMinutes
          && b.endMinutes <= session.endMinutes
      );
      expect(covered.map((b) => b.taskId)).toEqual(session.taskIds);
    }
  });
});
