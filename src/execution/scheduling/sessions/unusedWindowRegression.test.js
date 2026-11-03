import { describe, expect, it } from 'vitest';

import { buildExecutionContext } from '../../input/buildExecutionContext.js';
import { validateExecutionContext } from '../../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../schedulerV1.js';
import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import { DEFAULT_SCHEDULING_CONFIG } from '../../config/schedulingConfig.js';
import { deriveUnusedWindowDiagnostics } from '../../explain/deriveUnusedWindowDiagnostics.js';

const BASE = '2026-08-04';
const PLAN_DAY = BASE;

/**
 * @param {Record<string, unknown>} [overrides]
 */
function schedule(overrides = {}) {
  const context = validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T06:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
    preferences: { peakHourRanges: ['09:00-12:00', '14:00-17:00'] },
    ...overrides,
  }));
  return { context, result: runSchedulerV1(context) };
}

/**
 * @param {import('../../models/WorkSession.ts').WorkSession[]} sessions
 * @param {string} dateKey
 */
function maxSessionGapMinutes(sessions, dateKey) {
  const day = sessions
    .filter((session) => session.dateKey === dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  if (day.length < 2) return 0;

  let maxGap = 0;
  for (let i = 1; i < day.length; i += 1) {
    const gap = day[i].startMinutes - day[i - 1].endMinutes;
    if (gap > maxGap) maxGap = gap;
  }
  return maxGap;
}

/**
 * Creates a morning commitment leaving a post-event free window.
 *
 * @param {number} windowMinutes
 */
function gymLeavingWindow(windowMinutes) {
  const gymEnd = 8 * 60 + 90;
  const gymStart = gymEnd - 90;
  return {
    googleCalendarEvents: [{
      id: 'gym',
      title: 'Gym',
      start: `${PLAN_DAY}T${String(Math.floor(gymStart / 60)).padStart(2, '0')}:${String(gymStart % 60).padStart(2, '0')}:00.000Z`,
      end: `${PLAN_DAY}T${String(Math.floor(gymEnd / 60)).padStart(2, '0')}:${String(gymEnd % 60).padStart(2, '0')}:00.000Z`,
      eventDate: PLAN_DAY,
      startMinutes: gymStart,
      endMinutes: gymEnd,
    }],
    expectedWindowStart: gymEnd,
    expectedWindowMinutes: windowMinutes,
  };
}

describe('unused window regression', () => {
  const gapWarn = DEFAULT_SCHEDULING_CONFIG.day.interiorGapWarnMinutes;

  it('1. places a 90-minute task in a ~180-minute free window', () => {
    const gym = gymLeavingWindow(180);
    const { result } = schedule({
      tasks: [{
        id: 'fill-90',
        title: 'Fill gap',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
      ...gym,
    });

    const task = result.timeline.blocks.find(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'fill-90'
    );
    expect(task).toBeTruthy();
    expect(task?.dateKey).toBe(PLAN_DAY);
    expect(task?.startMinutes).toBeGreaterThanOrEqual(gym.expectedWindowStart);
  });

  it('2. places a 90-minute task in a ~120-minute free window', () => {
    const { result } = schedule({
      tasks: [{
        id: 'fill-90',
        title: 'Fill gap',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
      googleCalendarEvents: [{
        id: 'standup',
        title: 'Standup block',
        start: `${PLAN_DAY}T08:00:00.000Z`,
        end: `${PLAN_DAY}T10:00:00.000Z`,
        eventDate: PLAN_DAY,
        startMinutes: 8 * 60,
        endMinutes: 10 * 60,
      }],
    });

    const task = result.timeline.blocks.find(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'fill-90'
    );
    expect(task).toBeTruthy();
    expect(task?.startMinutes).toBeGreaterThanOrEqual(10 * 60);
  });

  it('3. places a 90-minute task in a ~90-minute free window', () => {
    const gym = gymLeavingWindow(90);
    const { result } = schedule({
      tasks: [{
        id: 'tight-90',
        title: 'Tight fit',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 5,
      }],
      ...gym,
    });

    const task = result.timeline.blocks.find(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'tight-90'
    );
    expect(task).toBeTruthy();
  });

  it('4. cannot place a full 120-minute task inside a 90-minute window', () => {
    const gym = gymLeavingWindow(90);
    const { result } = schedule({
      tasks: [{
        id: 'too-long',
        title: 'Too long',
        estimatedDuration: 120,
        energy: 'medium',
        priority: 5,
      }],
      ...gym,
    });

    const gymWindowEnd = gym.expectedWindowStart + 90;
    const inWindow = result.timeline.blocks.filter(
      (block) =>
        block.taskId === 'too-long'
        && block.startMinutes >= gym.expectedWindowStart
        && block.endMinutes <= gymWindowEnd
    );
    const minutesInWindow = inWindow.reduce(
      (sum, block) => sum + (block.endMinutes - block.startMinutes),
      0,
    );
    expect(minutesInWindow).toBeLessThanOrEqual(90);
  });

  it('5. fills a large interior gap when multiple tasks compete for the same window', () => {
    const { result } = schedule({
      settings: { workingHoursStart: '08:00', workingHoursEnd: '18:00' },
      tasks: [
        { id: 'a', title: 'Task A', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'b', title: 'Task B', estimatedDuration: 60, energy: 'medium', priority: 4 },
        { id: 'c', title: 'Task C', estimatedDuration: 45, energy: 'low', priority: 3 },
      ],
    });

    const daySessions = result.sessions
      .filter((session) => session.dateKey === PLAN_DAY)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    expect(daySessions.length).toBeGreaterThanOrEqual(2);

    for (let i = 1; i < daySessions.length; i += 1) {
      const gap = daySessions[i].startMinutes - daySessions[i - 1].endMinutes;
      expect(
        gap,
        `session gap ${gap}m between ${daySessions[i - 1].startMinutes} and ${daySessions[i].startMinutes}`,
      ).toBeLessThan(DEFAULT_SCHEDULING_CONFIG.day.maxIdleGapMinutes);
    }
  });

  it('6. high-workload day still avoids large unexplained interior gaps when tasks fit', () => {
    const { result } = schedule({
      tasks: Array.from({ length: 8 }, (_, index) => ({
        id: `heavy-${index}`,
        title: `Heavy ${index}`,
        estimatedDuration: 60,
        energy: index % 2 === 0 ? 'high' : 'medium',
        priority: 4,
      })),
    });

    const dayTasks = result.timeline.blocks.filter(
      (block) => block.dateKey === PLAN_DAY && block.type === ExecutionBlockType.TASK
    );
    expect(dayTasks.length).toBeGreaterThanOrEqual(4);
    expect(maxSessionGapMinutes(result.sessions, PLAN_DAY)).toBeLessThan(
      DEFAULT_SCHEDULING_CONFIG.day.maxIdleGapMinutes
    );
  });

  it('7. low-workload day may keep trailing idle without large interior holes', () => {
    const { result } = schedule({
      tasks: [{
        id: 'solo',
        title: 'Solo task',
        estimatedDuration: 45,
        energy: 'low',
        priority: 2,
      }],
    });

    expect(maxSessionGapMinutes(result.sessions, PLAN_DAY)).toBeLessThan(gapWarn);

    const unused = deriveUnusedWindowDiagnostics({
      context: result.context,
      timeline: result.timeline,
      unscheduledTasks: result.unscheduledTasks,
    });
    const interiorUnused = unused.filter(
      (gap) => gap.status === 'UNUSED_CAPACITY' && gap.dateKey === PLAN_DAY
    );
    expect(interiorUnused.length).toBe(0);
  });

  it('8. emits explicit recovery blocks after sustained deep work', () => {
    const { result } = schedule({
      tasks: [
        { id: 'd1', title: 'Deep 1', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'd2', title: 'Deep 2', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'd3', title: 'Deep 3', estimatedDuration: 60, energy: 'high', priority: 4 },
      ],
    });

    const recovery = result.timeline.blocks.filter(
      (block) =>
        block.dateKey === PLAN_DAY
        && (block.type === ExecutionBlockType.BREAK || block.type === ExecutionBlockType.BUFFER)
    );
    expect(recovery.length).toBeGreaterThan(0);
  });

  it('9. sequential project keeps the second task blocked until the first is scheduled', () => {
    const { result } = schedule({
      tasks: [
        { id: 'a', title: 'First', projectId: 'p1', sortOrder: 1, estimatedDuration: 30 },
        { id: 'b', title: 'Second', projectId: 'p1', sortOrder: 2, estimatedDuration: 30 },
      ],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['a', 'b'] }],
    });

    const taskIds = result.timeline.blocks
      .filter((block) => block.type === ExecutionBlockType.TASK)
      .map((block) => block.taskId);

    expect(taskIds).toContain('a');
    expect(taskIds).not.toContain('b');
  });

  it('10. respects current time in the middle of the day', () => {
    const { result } = schedule({
      now: new Date(`${PLAN_DAY}T13:00:00.000Z`),
      tasks: [{
        id: 'afternoon',
        title: 'Afternoon task',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
    });

    const task = result.timeline.blocks.find(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'afternoon'
    );
    expect(task).toBeTruthy();
    expect(task?.startMinutes).toBeGreaterThanOrEqual(13 * 60);
  });

  it('reports unused capacity when a feasible task remains unscheduled beside a large gap', () => {
    const gym = gymLeavingWindow(180);
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${PLAN_DAY}T06:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: PLAN_DAY,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{
        id: 'orphan',
        title: 'Orphan task',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
      ...gym,
    }));

    const partialTimeline = {
      blocks: [
        ...gym.googleCalendarEvents.map((event) => ({
          id: event.id,
          type: ExecutionBlockType.COMMITMENT,
          dateKey: PLAN_DAY,
          startMinutes: event.startMinutes,
          endMinutes: event.endMinutes,
          title: event.title,
          isLocked: true,
          source: 'test',
        })),
        {
          id: 'early-task',
          type: ExecutionBlockType.TASK,
          dateKey: PLAN_DAY,
          startMinutes: 8 * 60,
          endMinutes: 9 * 60 + 30,
          title: 'Morning task',
          taskId: 'early',
          isLocked: false,
          source: 'test',
        },
        {
          id: 'late-task',
          type: ExecutionBlockType.TASK,
          dateKey: PLAN_DAY,
          startMinutes: 15 * 60,
          endMinutes: 16 * 60 + 30,
          title: 'Late task',
          taskId: 'late',
          isLocked: false,
          source: 'test',
        },
      ],
      days: [{ dateKey: PLAN_DAY }],
    };

    const diagnostics = deriveUnusedWindowDiagnostics({
      context,
      timeline: partialTimeline,
      unscheduledTasks: context.tasks,
    });

    const gap = diagnostics.find((entry) => entry.minutes >= 90 && entry.status === 'UNUSED_CAPACITY');
    expect(gap).toBeTruthy();
    expect(gap?.anyFeasible).toBe(true);
    expect(gap?.candidateTasks.some((candidate) => candidate.taskId === 'orphan' && candidate.feasible)).toBe(true);
  });
});
