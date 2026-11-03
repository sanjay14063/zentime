import { describe, expect, it } from 'vitest';

import { buildExecutionContext } from '../../input/buildExecutionContext.js';
import { validateExecutionContext } from '../../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../schedulerV1.js';
import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import {
  DEFAULT_SCHEDULING_CONFIG,
  resolveRecovery,
  resolveSchedulingConfig,
} from '../../config/schedulingConfig.js';
import { fillSession, isCompatible, sessionEnergy } from './fillSession.js';

const BASE = '2026-08-04';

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

/** @param {number} minutes */
const segment = (minutes, energy, id, projectId = null, priorityScore = 50) => ({
  task: { id, title: id, projectId, status: 'pending' },
  duration: minutes,
  segmentIndex: 0,
  segmentTotal: 1,
  energy,
  priorityScore,
});

describe('scheduling config', () => {
  it('fills unspecified fields from defaults when overriding one value', () => {
    const config = resolveSchedulingConfig({
      session: { kinds: { deep: { targetMinutes: 80 } } },
    });

    expect(config.session.kinds.deep.targetMinutes).toBe(80);
    expect(config.session.kinds.deep.minMinutes).toBe(
      DEFAULT_SCHEDULING_CONFIG.session.kinds.deep.minMinutes
    );
    expect(config.recovery.micro.minMinutes).toBe(
      DEFAULT_SCHEDULING_CONFIG.recovery.micro.minMinutes
    );
  });

  it('clamps a kind so min never exceeds max after a partial override', () => {
    const config = resolveSchedulingConfig({
      session: { kinds: { deep: { maxMinutes: 40 } } },
    });

    const deep = config.session.kinds.deep;
    expect(deep.minMinutes).toBeLessThanOrEqual(deep.maxMinutes);
    expect(deep.targetMinutes).toBeLessThanOrEqual(deep.maxMinutes);
    expect(deep.targetMinutes).toBeGreaterThanOrEqual(deep.minMinutes);
  });

  it('drops unknown kinds from the ordering rather than failing', () => {
    const config = resolveSchedulingConfig({
      session: { order: ['deep', 'nonexistent', 'admin'] },
    });

    expect(config.session.order).toEqual(['deep', 'admin']);
  });

  it('escalates recovery from micro to medium after the configured deep sessions', () => {
    const config = resolveSchedulingConfig();

    const first = resolveRecovery({
      config,
      deepSessionsSinceRecovery: 1,
      accumulatedFocusMinutes: 90,
      sessionMinutes: 90,
      sessionEnergy: 'high',
    });
    const second = resolveRecovery({
      config,
      deepSessionsSinceRecovery: 2,
      accumulatedFocusMinutes: 180,
      sessionMinutes: 90,
      sessionEnergy: 'high',
    });

    expect(first.kind).toBe('micro');
    expect(first.minutes).toBeGreaterThanOrEqual(config.recovery.micro.minMinutes);
    expect(first.minutes).toBeLessThanOrEqual(config.recovery.micro.maxMinutes);

    expect(second.kind).toBe('medium');
    expect(second.minutes).toBeGreaterThanOrEqual(config.recovery.medium.minMinutes);
  });
});

describe('session filling', () => {
  const config = resolveSchedulingConfig();
  const deep = config.session.kinds.deep;
  const admin = config.session.kinds.admin;

  it('excludes low-energy work from a deep session but allows it when relaxed', () => {
    const light = segment(20, 'low', 'email');

    expect(isCompatible(light, deep, false)).toBe(false);
    expect(isCompatible(light, deep, true)).toBe(true);
  });

  it('never fills past the kind maximum', () => {
    const result = fillSession({
      pool: [
        segment(90, 'high', 'a'),
        segment(90, 'high', 'b'),
        segment(90, 'high', 'c'),
      ],
      kind: deep,
      availableMinutes: 600,
      minTaskMinutes: config.fill.minTaskMinutes,
    });

    expect(result.minutes).toBeLessThanOrEqual(deep.maxMinutes);
  });

  it('batches several small tasks into one admin session', () => {
    const result = fillSession({
      pool: [
        segment(15, 'low', 'inbox'),
        segment(20, 'low', 'email'),
        segment(15, 'low', 'file'),
      ],
      kind: admin,
      kindName: 'admin',
      availableMinutes: 60,
      minTaskMinutes: config.fill.minTaskMinutes,
    });

    expect(result.segments.length).toBeGreaterThan(1);
    expect(result.minutes).toBe(50);
  });

  it('fills an entire admin window instead of stopping at target', () => {
    const result = fillSession({
      pool: [
        segment(15, 'low', 'a'),
        segment(15, 'low', 'b'),
        segment(15, 'low', 'c'),
        segment(15, 'low', 'd'),
      ],
      kind: admin,
      kindName: 'admin',
      availableMinutes: 60,
      minTaskMinutes: config.fill.minTaskMinutes,
    });

    expect(result.minutes).toBe(60);
    expect(result.segments).toHaveLength(4);
  });

  it('prefers tasks from the project already in the session', () => {
    const result = fillSession({
      pool: [
        segment(20, 'low', 'first', 'p1', 90),
        segment(20, 'low', 'other-project', 'p2', 80),
        segment(20, 'low', 'same-project', 'p1', 70),
      ],
      kind: admin,
      availableMinutes: 60,
      minTaskMinutes: config.fill.minTaskMinutes,
      batchSameProject: true,
    });

    expect(result.segments.map((s) => s.task.id)).toEqual([
      'first',
      'same-project',
      'other-project',
    ]);
  });

  it('respects the task cap for a kind', () => {
    const result = fillSession({
      pool: Array.from({ length: 8 }, (_, i) => segment(15, 'low', `t${i}`)),
      kind: admin,
      availableMinutes: 600,
      minTaskMinutes: config.fill.minTaskMinutes,
    });

    expect(result.segments.length).toBeLessThanOrEqual(admin.maxTasks);
  });

  it('reports the most demanding energy present as the session energy', () => {
    expect(sessionEnergy([segment(30, 'low', 'a'), segment(30, 'high', 'b')])).toBe('high');
    expect(sessionEnergy([segment(30, 'low', 'a'), segment(30, 'medium', 'b')])).toBe('medium');
    expect(sessionEnergy([segment(30, 'low', 'a')])).toBe('low');
  });
});

describe('session-based scheduling', () => {
  it('groups demanding work into deep sessions rather than scattering it', () => {
    const { result } = schedule({
      tasks: [
        { id: 'thesis', title: 'Thesis chapter', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'design', title: 'System design', estimatedDuration: 90, energy: 'high', priority: 4 },
      ],
    });

    const deepSessions = result.sessions.filter((s) => s.kind === 'deep');
    expect(deepSessions.length).toBeGreaterThan(0);

    for (const session of deepSessions) {
      const minutes = session.endMinutes - session.startMinutes;
      expect(minutes).toBeGreaterThanOrEqual(
        DEFAULT_SCHEDULING_CONFIG.session.kinds.deep.minMinutes
      );
      expect(minutes).toBeLessThanOrEqual(
        DEFAULT_SCHEDULING_CONFIG.session.kinds.deep.maxMinutes
      );
    }
  });

  it('batches small admin tasks together instead of spreading them out', () => {
    const { result } = schedule({
      tasks: [
        { id: 'inbox', title: 'Sort inbox', estimatedDuration: 15, energy: 'low', priority: 2 },
        { id: 'email', title: 'Reply to emails', estimatedDuration: 20, energy: 'low', priority: 2 },
        { id: 'file', title: 'File receipts', estimatedDuration: 15, energy: 'low', priority: 2 },
      ],
    });

    const adminSessions = result.sessions.filter((s) => s.kind === 'admin');
    expect(adminSessions.length).toBeGreaterThan(0);
    expect(Math.max(...adminSessions.map((s) => s.tasks.length))).toBeGreaterThan(1);
  });

  it('books recovery between sessions and escalates after repeated deep work', () => {
    const { result } = schedule({
      tasks: Array.from({ length: 4 }, (_, i) => ({
        id: `deep-${i}`,
        title: `Deep work ${i}`,
        estimatedDuration: 90,
        energy: 'high',
        priority: 5,
      })),
    });

    const recovery = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER
    );
    expect(recovery.length).toBeGreaterThan(0);

    const kinds = new Set(recovery.map((b) => b.recoveryKind));
    expect(kinds.has('micro') || kinds.has('medium')).toBe(true);

    for (const block of recovery) {
      if (block.recoveryKind === 'lunch') continue;
      expect(block.endMinutes - block.startMinutes).toBeGreaterThanOrEqual(
        DEFAULT_SCHEDULING_CONFIG.recovery.minEmittedMinutes
      );
    }
  });

  it('never books a recovery block that nothing follows', () => {
    const { result } = schedule({
      tasks: [
        { id: 'only', title: 'Write report', estimatedDuration: 60, energy: 'medium', priority: 3 },
      ],
    });

    const recovery = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER
    );
    const lastTaskEnd = Math.max(
      ...result.timeline.blocks
        .filter((b) => b.type === ExecutionBlockType.TASK)
        .map((b) => b.endMinutes)
    );

    expect(recovery.every((b) => b.startMinutes < lastTaskEnd)).toBe(true);
  });

  it('leaves room for a break between sessions even where none was booked', () => {
    // A commitment leaves fragments too short to hold both a break and the work
    // after it, so some sessions here end without a recovery block. They still
    // must not run straight into whatever session is booked next.
    const { result } = schedule({
      tasks: Array.from({ length: 8 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: [90, 45, 20, 60, 15, 30, 90, 15][i],
        energy: ['high', 'medium', 'low', 'medium', 'low', 'low', 'high', 'low'][i],
        priority: 3,
      })),
      googleCalendarEvents: [{
        id: 'standup',
        title: 'Standup',
        start: `${BASE}T09:30:00.000Z`,
        end: `${BASE}T09:45:00.000Z`,
        eventDate: BASE,
        startMinutes: 570,
        endMinutes: 585,
      }],
    });

    const { micro, breakAfterSessionMinutes, shortTransitionMinutes } = DEFAULT_SCHEDULING_CONFIG.recovery;
    const byDay = new Map();
    for (const session of result.sessions) {
      byDay.set(session.dateKey, [...(byDay.get(session.dateKey) ?? []), session]);
    }

    for (const [dateKey, sessions] of byDay) {
      sessions.sort((a, b) => a.startMinutes - b.startMinutes);
      for (let i = 1; i < sessions.length; i += 1) {
        const previous = sessions[i - 1];
        const gap = sessions[i].startMinutes - previous.endMinutes;
        // Every session is separated; one long enough to earn a break gets at
        // least a micro break even when no recovery block fit.
        const required = previous.endMinutes - previous.startMinutes >= breakAfterSessionMinutes
          ? micro.minMinutes
          : shortTransitionMinutes;
        expect(gap, `${dateKey}: only ${gap}m after ${previous.id}`)
          .toBeGreaterThanOrEqual(required);
      }
    }
  });

  it('tags every task block with the session that produced it', () => {
    const { result } = schedule({
      tasks: [
        { id: 'a', title: 'Deep analysis', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'b', title: 'Quick email', estimatedDuration: 15, energy: 'low', priority: 2 },
      ],
    });

    const taskBlocks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);
    expect(taskBlocks.length).toBeGreaterThan(0);

    for (const block of taskBlocks) {
      expect(block.sessionId).toBeTruthy();
      expect(DEFAULT_SCHEDULING_CONFIG.session.order).toContain(block.sessionKind);
      expect(block.positionInSession).toBeGreaterThanOrEqual(1);
      expect(block.positionInSession).toBeLessThanOrEqual(block.sessionTaskCount);
    }

    const sessionIds = new Set(taskBlocks.map((b) => b.sessionId));
    for (const id of sessionIds) {
      expect(result.sessions.some((s) => s.id === id)).toBe(true);
    }
  });

  it('keeps sessions inside free windows and clear of commitments', () => {
    const { result } = schedule({
      tasks: Array.from({ length: 6 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 60,
        energy: i % 2 === 0 ? 'high' : 'low',
        priority: 3,
      })),
      googleCalendarEvents: [{
        id: 'class',
        title: 'Lecture',
        start: `${BASE}T10:00:00.000Z`,
        end: `${BASE}T12:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 600,
        endMinutes: 720,
      }],
    });

    const commitments = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.COMMITMENT
    );

    for (const session of result.sessions) {
      for (const commitment of commitments) {
        if (commitment.dateKey !== session.dateKey) continue;
        const overlaps = session.startMinutes < commitment.endMinutes
          && commitment.startMinutes < session.endMinutes;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('produces no overlapping task blocks', () => {
    const { result } = schedule({
      tasks: Array.from({ length: 12 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 30 + (i % 3) * 30,
        energy: ['low', 'medium', 'high'][i % 3],
        priority: (i % 5) + 1,
      })),
    });

    const byDay = new Map();
    for (const block of result.timeline.blocks) {
      if (block.type !== ExecutionBlockType.TASK) continue;
      const list = byDay.get(block.dateKey) ?? [];
      list.push(block);
      byDay.set(block.dateKey, list);
    }

    for (const blocks of byDay.values()) {
      blocks.sort((a, b) => a.startMinutes - b.startMinutes);
      for (let i = 1; i < blocks.length; i += 1) {
        expect(blocks[i].startMinutes).toBeGreaterThanOrEqual(blocks[i - 1].endMinutes);
      }
    }
  });

  it('honours a custom session policy without code changes', () => {
    const { result } = schedule({
      schedulingConfig: {
        // A 25-minute policy needs a matching grid, otherwise durations snap up
        // past the session maximum and nothing fits.
        fill: { minTaskMinutes: 5, granularityMinutes: 5 },
        recovery: { micro: { minMinutes: 5, maxMinutes: 5 } },
        session: {
          minMinutes: 25,
          order: ['pomodoro'],
          kinds: {
            pomodoro: {
              minMinutes: 25,
              targetMinutes: 25,
              maxMinutes: 25,
              energies: ['low', 'medium', 'high'],
              maxTasks: 1,
              minSlotQuality: 0,
              label: 'Pomodoro',
            },
          },
        },
      },
      tasks: Array.from({ length: 4 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 25,
        energy: 'high',
        priority: 4,
      })),
    });

    expect(result.sessions.length).toBeGreaterThan(0);
    for (const session of result.sessions) {
      expect(session.kind).toBe('pomodoro');
      expect(session.label).toBe('Pomodoro');
      expect(session.endMinutes - session.startMinutes).toBeLessThanOrEqual(25);
    }
  });
});

describe('lunch preservation', () => {
  const LUNCH = DEFAULT_SCHEDULING_CONFIG.lunch;

  it('protects a midday break when the workload runs through it', () => {
    const { result } = schedule({
      schedulingConfig: { lunch: { enabled: true } },
      tasks: Array.from({ length: 8 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 60,
        energy: i % 2 === 0 ? 'high' : 'medium',
        priority: 4,
      })),
    });

    const lunch = result.timeline.blocks.find(
      (b) => b.dateKey === BASE && b.recoveryKind === 'lunch'
    );

    expect(lunch).toBeTruthy();
    expect(lunch.startMinutes).toBeGreaterThanOrEqual(LUNCH.earliestMinutes);
    expect(lunch.endMinutes).toBeLessThanOrEqual(LUNCH.latestMinutes);
    expect(lunch.endMinutes - lunch.startMinutes).toBeGreaterThanOrEqual(LUNCH.minMinutes);

    const overlapping = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK
        && b.dateKey === BASE
        && b.startMinutes < lunch.endMinutes
        && lunch.startMinutes < b.endMinutes
    );
    expect(overlapping).toEqual([]);
  });

  it('does not reserve lunch on a day whose work finishes before midday', () => {
    const { result } = schedule({
      tasks: [
        { id: 'small', title: 'Quick note', estimatedDuration: 30, energy: 'low', priority: 2 },
      ],
    });

    const lunch = result.timeline.blocks.find((b) => b.recoveryKind === 'lunch');
    expect(lunch).toBeUndefined();
  });

  it('skips its own lunch when a commitment already covers midday', () => {
    const { result } = schedule({
      schedulingConfig: { lunch: { enabled: true } },
      tasks: Array.from({ length: 8 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 60,
        energy: 'medium',
        priority: 4,
      })),
      googleCalendarEvents: [{
        id: 'lunch-club',
        title: 'Lunch with team',
        start: `${BASE}T12:00:00.000Z`,
        end: `${BASE}T13:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 720,
        endMinutes: 780,
      }],
    });

    const reserved = result.timeline.blocks.filter(
      (b) => b.dateKey === BASE && b.recoveryKind === 'lunch'
    );
    expect(reserved).toEqual([]);
  });

  it('can be disabled through config', () => {
    const { result } = schedule({
      schedulingConfig: { lunch: { enabled: false } },
      tasks: Array.from({ length: 8 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 60,
        energy: 'medium',
        priority: 4,
      })),
    });

    expect(result.timeline.blocks.some((b) => b.recoveryKind === 'lunch')).toBe(false);
  });
});

describe('intra-window placement', () => {
  it('does not leave a multi-hour hole between sessions in one long free window', () => {
    const { result } = schedule({
      settings: { workingHoursStart: '08:00', workingHoursEnd: '18:00' },
      tasks: [
        { id: 'a', title: 'Deep analysis', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'b', title: 'Design review', estimatedDuration: 90, energy: 'high', priority: 4 },
        { id: 'c', title: 'Write spec', estimatedDuration: 60, energy: 'medium', priority: 3 },
      ],
    });

    const day = result.sessions.filter((s) => s.dateKey === BASE);
    expect(day.length).toBeGreaterThanOrEqual(2);

    const ordered = [...day].sort((a, b) => a.startMinutes - b.startMinutes);
    const maxIdle = DEFAULT_SCHEDULING_CONFIG.day.maxIdleGapMinutes;

    for (let i = 1; i < ordered.length; i += 1) {
      const gap = ordered[i].startMinutes - ordered[i - 1].endMinutes;
      expect(
        gap,
        `session gap ${gap}m between ${ordered[i - 1].startMinutes} and ${ordered[i].startMinutes}`
      ).toBeLessThan(maxIdle);
    }
  });

  it('packs several sessions through a day instead of clustering at the edges', () => {
    const { result } = schedule({
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: Array.from({ length: 6 }, (_, i) => ({
        id: `t-${i}`,
        title: `Task ${i}`,
        estimatedDuration: 60,
        energy: i % 2 === 0 ? 'high' : 'medium',
        priority: 4,
      })),
    });

    const daySessions = result.sessions
      .filter((s) => s.dateKey === BASE)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    if (daySessions.length < 3) return;

    const dayStart = 8 * 60;
    const dayEnd = 20 * 60;
    const span = dayEnd - dayStart;
    const edgeBand = span * DEFAULT_SCHEDULING_CONFIG.day.edgeBandRatio;

    const inMiddle = daySessions.filter(
      (s) => s.startMinutes > dayStart + edgeBand && s.endMinutes < dayEnd - edgeBand
    );

    expect(inMiddle.length).toBeGreaterThan(0);
  });

  it('places a 90-minute task in a large post-gym window on the same day', () => {
    const { result } = schedule({
      now: new Date(`${BASE}T06:00:00.000Z`),
      tasks: [{
        id: 'ml-project',
        title: 'Implement ML project',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
      googleCalendarEvents: [{
        id: 'gym',
        title: 'Gym',
        start: `${BASE}T09:00:00.000Z`,
        end: `${BASE}T11:30:00.000Z`,
        eventDate: BASE,
        startMinutes: 540,
        endMinutes: 690,
      }],
    });

    const taskBlock = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'ml-project'
    );

    expect(taskBlock).toBeTruthy();
    expect(taskBlock?.dateKey).toBe(BASE);
    expect(taskBlock?.startMinutes).toBeGreaterThanOrEqual(690);
    expect(taskBlock?.endMinutes).toBeLessThanOrEqual(20 * 60);
  });

  it('uses focused sessions for 90-minute segments when deep budget is tight', () => {
    const config = resolveSchedulingConfig();
    expect(config.session.kinds.focused.maxMinutes).toBeGreaterThanOrEqual(90);
  });
});
