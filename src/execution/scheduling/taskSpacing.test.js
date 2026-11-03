/**
 * Task spacing: when work starts, how it is spaced, and whether the optimizer
 * closes avoidable leading idle time.
 *
 * These assert scheduling properties rather than exact timestamps, so they keep
 * holding when weights are tuned, but fail if a light day drifts back toward
 * an unexplained afternoon start or a break after every short task.
 */
import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import { passDayCompaction } from '../optimization/dayCompaction.js';
import { computeScheduleShape } from '../optimization/dayShape.js';
import { optimizeTimeline } from '../optimization/optimizeTimeline.js';
import { rebuildTimeline } from '../optimization/timelineUtils.js';

const BASE = '2026-08-04';
const at = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** App defaults (schedulingPreferencesToEngineSettings), no sleep schedule. */
const APP_SETTINGS = {
  workingHoursStart: '08:00',
  workingHoursEnd: '20:00',
  morningBufferMinutes: 45,
  windDownMinutes: 60,
  enableWindDown: true,
  executionIntensity: 'PRODUCTIVE',
};

/** Peak ranges the app derives from a 'medium' energy check-in. */
const MEDIUM_CHECK_IN_PEAKS = ['10:00-12:00', '15:00-17:00'];

const task = (id, minutes, energy, priority = 3, extra = {}) => ({
  id,
  title: id,
  estimatedDuration: minutes,
  energy,
  priority,
  deadline: '2026-08-10',
  status: 'todo',
  ...extra,
});

const ESSAY = task('essay', 60, 'high', 5);
const EMAIL = task('email', 30, 'low', 2);
const REVIEW = task('review', 45, 'medium', 3);
const THREE = [ESSAY, EMAIL, REVIEW];

/**
 * @param {Object} params
 * @param {string} params.now HH:MM on BASE
 * @param {Array<Record<string, unknown>>} params.tasks
 * @param {string[]} [params.peakHours]
 * @param {Record<string, unknown>} [params.settings]
 * @param {Record<string, unknown>} [params.extra]
 */
function plan({ now, tasks, peakHours = [], settings = {}, extra = {} }) {
  const result = runSchedule({
    now: new Date(`${BASE}T${now}:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { ...APP_SETTINGS, ...settings },
    peakHours,
    tasks,
    ...extra,
  });
  const dayBlocks = result.timeline.blocks
    .filter((b) => b.dateKey === BASE)
    .sort((a, b) => a.startMinutes - b.startMinutes);
  const today = dayBlocks.filter((b) => b.type === ExecutionBlockType.TASK);
  const recovery = dayBlocks.filter(
    (b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER
  );
  return { result, dayBlocks, today, recovery };
}

const workMinutes = (blocks) => blocks.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);

/** No two occupying blocks overlap on any day. */
function expectNoOverlaps(timeline) {
  const byDay = new Map();
  for (const block of timeline.blocks) {
    if (block.endMinutes <= block.startMinutes) continue;
    byDay.set(block.dateKey, [...(byDay.get(block.dateKey) ?? []), block]);
  }
  for (const [dateKey, blocks] of byDay) {
    const sorted = [...blocks].sort((a, b) => a.startMinutes - b.startMinutes);
    for (let i = 1; i < sorted.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        const a = sorted[j];
        const b = sorted[i];
        const overlaps = a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
        expect(overlaps, `${dateKey}: ${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  }
}

describe('first-session start on a light day', () => {
  it('does not delay a single task when the day is open (08:00)', () => {
    const { result, today } = plan({ now: '08:00', tasks: [ESSAY] });

    expect(today).toHaveLength(1);
    expect(today[0].startMinutes).toBeLessThanOrEqual(at('08:30'));
    expectNoOverlaps(result.timeline);
  });

  it('keeps three flexible tasks that fit in the morning in the morning (08:00)', () => {
    const { result, today } = plan({ now: '08:00', tasks: THREE });

    expect(result.unscheduledTasks).toHaveLength(0);
    expect(today).toHaveLength(3);
    expect(today[0].startMinutes).toBeLessThanOrEqual(at('08:30'));
    expect(today[today.length - 1].endMinutes).toBeLessThanOrEqual(at('12:00'));
    // Consolidated: the span is the work plus modest separation, not hours.
    const span = today[today.length - 1].endMinutes - today[0].startMinutes;
    expect(span).toBeLessThanOrEqual(workMinutes(today) + 45);
    expectNoOverlaps(result.timeline);
  });

  it('starts a single task promptly when planning at 12:15', () => {
    const { result, today } = plan({ now: '12:15', tasks: [ESSAY] });

    expect(today[0].startMinutes).toBeGreaterThanOrEqual(at('12:15'));
    expect(today[0].startMinutes).toBeLessThanOrEqual(at('12:45'));
    expectNoOverlaps(result.timeline);
  });

  it('does not slide three tasks into the evening when planning at 12:15', () => {
    const { result, today } = plan({ now: '12:15', tasks: THREE });

    expect(today).toHaveLength(3);
    expect(today.every((b) => b.startMinutes >= at('12:15'))).toBe(true);
    expect(today[0].startMinutes).toBeLessThanOrEqual(at('12:45'));
    expect(today[today.length - 1].endMinutes).toBeLessThanOrEqual(at('15:30'));
    expectNoOverlaps(result.timeline);
  });

  it('lets inferred peak hours shift the start by at most about two hours', () => {
    const morning = plan({ now: '08:00', tasks: THREE, peakHours: MEDIUM_CHECK_IN_PEAKS });
    const midday = plan({ now: '12:15', tasks: THREE, peakHours: MEDIUM_CHECK_IN_PEAKS });
    const single = plan({ now: '08:00', tasks: [ESSAY], peakHours: MEDIUM_CHECK_IN_PEAKS });

    expect(morning.today[morning.today.length - 1].endMinutes).toBeLessThanOrEqual(at('12:00'));
    expect(midday.today[0].startMinutes).toBeLessThanOrEqual(at('14:15'));
    expect(midday.today[midday.today.length - 1].endMinutes).toBeLessThanOrEqual(at('17:00'));
    expect(single.today[0].startMinutes).toBeLessThanOrEqual(at('10:00'));
  });
});

describe('real constraints stay authoritative', () => {
  it('works around fixed commitments without moving or overlapping them', () => {
    const meeting = {
      id: 'meeting',
      title: 'Team meeting',
      start: `${BASE}T08:30:00.000Z`,
      end: `${BASE}T10:00:00.000Z`,
      eventDate: BASE,
      startMinutes: at('08:30'),
      endMinutes: at('10:00'),
    };
    const { result, dayBlocks, today } = plan({
      now: '08:00',
      tasks: THREE,
      extra: { googleCalendarEvents: [meeting] },
    });

    const kept = dayBlocks.find((b) => b.type === ExecutionBlockType.COMMITMENT && String(b.id).includes('meeting'));
    expect(kept?.startMinutes).toBe(at('08:30'));
    expect(kept?.endMinutes).toBe(at('10:00'));
    expect(today.every((b) => b.endMinutes <= at('08:30') || b.startMinutes >= at('10:00'))).toBe(true);
    expect(today[today.length - 1].endMinutes).toBeLessThanOrEqual(at('12:30'));
    expectNoOverlaps(result.timeline);
  });

  it('uses a short free window for work that fits it', () => {
    const events = [
      { id: 'class-1', title: 'Class', start: `${BASE}T08:00:00.000Z`, end: `${BASE}T09:00:00.000Z`, eventDate: BASE, startMinutes: at('08:00'), endMinutes: at('09:00') },
      { id: 'class-2', title: 'Lab', start: `${BASE}T09:40:00.000Z`, end: `${BASE}T12:00:00.000Z`, eventDate: BASE, startMinutes: at('09:40'), endMinutes: at('12:00') },
    ];
    const { result, today } = plan({
      now: '08:00',
      tasks: [task('reading', 30, 'low', 3), task('project', 60, 'high', 4)],
      extra: { googleCalendarEvents: events },
    });

    expect(today.some((b) => b.startMinutes >= at('09:00') && b.endMinutes <= at('09:40'))).toBe(true);
    expect(today.every((b) => b.endMinutes <= at('09:40') || b.startMinutes >= at('12:00'))).toBe(true);
    expectNoOverlaps(result.timeline);
  });

  it('never schedules before the start of availability', () => {
    const narrow = plan({
      now: '08:00',
      tasks: THREE,
      settings: { workingHoursStart: '09:00', workingHoursEnd: '12:00' },
    });
    expect(narrow.today.length).toBeGreaterThan(0);
    expect(narrow.today.every((b) => b.startMinutes >= at('09:00') && b.endMinutes <= at('12:00'))).toBe(true);
    expect(narrow.today[0].startMinutes).toBeLessThanOrEqual(at('09:30'));

    const sleep = { id: 'sleep', title: 'Sleep', type: 'sleep', startTime: '23:00', endTime: '07:30', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };
    const withWake = plan({ now: '07:00', tasks: THREE, extra: { recurringAnchors: [sleep] } });
    // Wake 07:30 + 45-minute morning buffer: nothing before 08:15, but no long wait either.
    expect(withWake.today.every((b) => b.startMinutes >= at('08:15'))).toBe(true);
    expect(withWake.today[0].startMinutes).toBeLessThanOrEqual(at('08:45'));
    expectNoOverlaps(narrow.result.timeline);
    expectNoOverlaps(withWake.result.timeline);
  });

});

describe('energy', () => {
  it('does not push low-energy tasks late in the day', () => {
    const lows = [task('l1', 30, 'low'), task('l2', 25, 'low'), task('l3', 20, 'low')];
    const plain = plan({ now: '08:00', tasks: lows });
    const withPeaks = plan({ now: '08:00', tasks: lows, peakHours: MEDIUM_CHECK_IN_PEAKS });

    expect(plain.today[plain.today.length - 1].endMinutes).toBeLessThanOrEqual(at('11:00'));
    expect(withPeaks.today.every((b) => b.endMinutes <= at('17:00'))).toBe(true);
  });

  it('places mixed-energy work without delaying the day', () => {
    const { today } = plan({
      now: '08:00',
      tasks: [task('deep', 90, 'high', 4), task('admin', 20, 'low', 2), task('notes', 45, 'medium', 3)],
    });

    expect(today).toHaveLength(3);
    expect(today[0].startMinutes).toBeLessThanOrEqual(at('08:30'));
    expect(today[today.length - 1].endMinutes).toBeLessThanOrEqual(at('12:30'));
  });
});

describe('recovery blocks', () => {
  const { micro, breakAfterSessionMinutes } = DEFAULT_SCHEDULING_CONFIG.recovery;

  it('keeps a real break after long sessions', () => {
    const { result, today, recovery } = plan({
      now: '08:00',
      tasks: [task('deep-a', 90, 'high', 5), task('deep-b', 75, 'high', 4), task('plan', 60, 'medium', 3)],
    });

    expect(today.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < today.length; i += 1) {
      const previous = today[i - 1];
      if (previous.endMinutes - previous.startMinutes < breakAfterSessionMinutes) continue;
      const rest = recovery.find((b) => b.startMinutes === previous.endMinutes);
      expect(rest, `no break after ${previous.taskId}`).toBeTruthy();
      expect(rest.endMinutes - rest.startMinutes).toBeGreaterThanOrEqual(micro.minMinutes);
    }
    expectNoOverlaps(result.timeline);
  });

  it('does not book a full break after every short session', () => {
    const shorts = [
      task('s1', 30, 'high', 4),
      task('s2', 25, 'low', 3),
      task('s3', 30, 'high', 3),
      task('s4', 20, 'low', 2),
    ];
    const { result, today, recovery } = plan({ now: '08:00', tasks: shorts });

    expect(today).toHaveLength(4);
    const fullBreaks = recovery.filter((b) => b.endMinutes - b.startMinutes >= micro.minMinutes);
    expect(fullBreaks.length).toBeLessThan(today.length - 1);
    expect(recovery.every((b) => b.endMinutes - b.startMinutes <= micro.maxMinutes)).toBe(true);
    // Small amount of work stays together instead of spreading across hours.
    const span = today[today.length - 1].endMinutes - today[0].startMinutes;
    expect(span).toBeLessThanOrEqual(workMinutes(today) + 30);
    expectNoOverlaps(result.timeline);
  });

  it('respects an explicit preference for more breaks (LAX)', () => {
    const productive = plan({ now: '08:00', tasks: [REVIEW, EMAIL] });
    const lax = plan({ now: '08:00', tasks: [REVIEW, EMAIL], settings: { executionIntensity: 'LAX' } });

    const gapAfterFirst = ({ today }) => today[1].startMinutes - today[0].endMinutes;
    expect(gapAfterFirst(lax)).toBeGreaterThan(gapAfterFirst(productive));
    expect(gapAfterFirst(lax)).toBeGreaterThanOrEqual(12);
  });
});

describe('day compaction', () => {
  /** Shift a good plan's blocks later on BASE to reproduce the old late start. */
  function latePlan(now, shiftMinutes) {
    const { result } = plan({ now, tasks: THREE });
    const shifted = result.timeline.blocks.map((b) => (
      b.dateKey === BASE && b.type !== ExecutionBlockType.COMMITMENT
        ? { ...b, startMinutes: b.startMinutes + shiftMinutes, endMinutes: b.endMinutes + shiftMinutes }
        : b
    ));
    return { result, late: rebuildTimeline(result.timeline, shifted) };
  }

  it('detects avoidable leading idle when all work is already on the day', () => {
    const { result, late } = latePlan('08:00', 400);
    const taskContext = buildTaskContext(result.context.tasks);
    const day = computeScheduleShape(late, { taskContext, executionContext: result.context })
      .days.find((d) => d.dateKey === BASE);

    expect(day.couldFitMoreWork).toBe(false);
    expect(day.firstSessionCouldStartEarlier).toBe(true);
    expect(day.leadingIdleMinutes).toBeGreaterThan(DEFAULT_SCHEDULING_CONFIG.day.maxIdleGapMinutes);
  });

  it('pulls flexible work forward, never into the past', () => {
    const { result, late } = latePlan('12:15', 200);
    const taskContext = buildTaskContext(result.context.tasks);

    const pass = passDayCompaction(late, taskContext, result.context);
    expect(pass.changed).toBe(true);
    const moved = pass.timeline.blocks.filter((b) => b.dateKey === BASE && b.type === ExecutionBlockType.TASK);
    expect(Math.min(...moved.map((b) => b.startMinutes))).toBeGreaterThanOrEqual(at('12:15'));
    expect(Math.min(...moved.map((b) => b.startMinutes))).toBeLessThanOrEqual(at('12:45'));
    expectNoOverlaps(pass.timeline);

    const optimized = optimizeTimeline(late, { tasks: result.context.tasks, executionContext: result.context });
    const first = Math.min(...optimized.timeline.blocks
      .filter((b) => b.dateKey === BASE && b.type === ExecutionBlockType.TASK)
      .map((b) => b.startMinutes));
    expect(first).toBeLessThanOrEqual(at('12:45'));
    expectNoOverlaps(optimized.timeline);
  });

  it('does not pull a session before a task-level earliest start', () => {
    const { result, late } = latePlan('08:00', 400);
    const firstTask = late.blocks
      .filter((b) => b.dateKey === BASE && b.type === ExecutionBlockType.TASK)
      .sort((a, b) => a.startMinutes - b.startMinutes)[0];
    const notBefore = firstTask.startMinutes - 60;
    const taskContext = buildTaskContext(result.context.tasks.map((t) => (
      t.id === firstTask.taskId ? { ...t, earliestStartMinutes: notBefore } : t
    )));

    const pass = passDayCompaction(late, taskContext, result.context);
    const after = pass.timeline.blocks.find((b) => b.taskId === firstTask.taskId && b.type === ExecutionBlockType.TASK);
    expect(after.startMinutes).toBeGreaterThanOrEqual(notBefore);
    expectNoOverlaps(pass.timeline);
  });

  it('does not move a locked (user-controlled) session', () => {
    const { result, late } = latePlan('08:00', 400);
    const firstTask = late.blocks
      .filter((b) => b.dateKey === BASE && b.type === ExecutionBlockType.TASK)
      .sort((a, b) => a.startMinutes - b.startMinutes)[0];
    const locked = rebuildTimeline(late, late.blocks.map((b) => (b.id === firstTask.id ? { ...b, isLocked: true } : b)));
    const taskContext = buildTaskContext(result.context.tasks);

    const pass = passDayCompaction(locked, taskContext, result.context);
    const after = pass.timeline.blocks.find((b) => b.taskId === firstTask.taskId && b.type === ExecutionBlockType.TASK);
    expect(after.startMinutes).toBe(firstTask.startMinutes);
    expectNoOverlaps(pass.timeline);
  });

  it('leaves an already efficient day alone and settles after one pass', () => {
    const { result } = plan({ now: '08:00', tasks: THREE });
    expect(result.optimization?.decisions ?? []).toHaveLength(0);

    const again = optimizeTimeline(result.timeline, { tasks: result.context.tasks, executionContext: result.context });
    expect(again.decisions).toHaveLength(0);

    const { result: lateResult, late } = latePlan('12:15', 200);
    const once = optimizeTimeline(late, { tasks: lateResult.context.tasks, executionContext: lateResult.context });
    const twice = optimizeTimeline(once.timeline, { tasks: lateResult.context.tasks, executionContext: lateResult.context });
    expect(twice.decisions).toHaveLength(0);
  });
});

describe('determinism', () => {
  it('produces identical schedules for identical input', () => {
    const shape = (r) => r.result.timeline.blocks
      .map((b) => `${b.dateKey}|${b.type}|${b.taskId ?? ''}|${b.startMinutes}|${b.endMinutes}`)
      .sort();

    for (const now of ['08:00', '12:15']) {
      const a = plan({ now, tasks: THREE, peakHours: MEDIUM_CHECK_IN_PEAKS });
      const b = plan({ now, tasks: THREE, peakHours: MEDIUM_CHECK_IN_PEAKS });
      expect(shape(a)).toEqual(shape(b));
    }
  });
});
