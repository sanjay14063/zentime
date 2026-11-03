import { describe, expect, it } from 'vitest';
import {
  clampFocusTimerMinutes,
  computeProjectTime,
  formatFocusHoursLabel,
  normalizeSessionDurationMinutes,
  resolveProjectDisplayName,
} from './focusSessionMetrics.js';

describe('focusSessionMetrics', () => {
  it('resolves project names instead of raw ids', () => {
    const projects = new Map([['proj-1', { name: 'Thesis' }]]);
    expect(resolveProjectDisplayName('proj-1', projects)).toBe('Thesis');
    expect(resolveProjectDisplayName('AufzOHvsfH8ZrH1o68BO', projects)).toBe('Unknown project');
    expect(resolveProjectDisplayName(null, projects)).toBe('No project');
  });

  it('caps corrupt session durations', () => {
    expect(normalizeSessionDurationMinutes({ duration: 8520 })).toBe(142);
    expect(normalizeSessionDurationMinutes({ duration: 1500 })).toBe(25);
    expect(normalizeSessionDurationMinutes({ duration: 90 })).toBe(90);
    expect(normalizeSessionDurationMinutes({ duration: 20000 })).toBe(240);
  });

  it('aggregates time by project name and keeps standalone sessions unassigned', () => {
    const tasks = [
      { id: 't1', projectId: 'p1' },
      { id: 't2', projectId: 'p1' },
    ];
    const projects = new Map([['p1', { name: 'ML Project' }]]);
    const sessions = [
      { taskId: 't1', duration: 60, completed: true, sessionType: 'focus', createdAt: '2026-09-21T09:00:00' },
      { associatedTaskId: 't2', duration: 45, completed: true, sessionType: 'focus', createdAt: '2026-09-21T10:00:00' },
      { durationMs: 25 * 60 * 1000, completed: true, sessionType: 'focus', createdAt: '2026-09-21T11:00:00' },
      { taskId: 't1', duration: 30, completed: true, sessionType: 'focus' },
    ];

    const rows = computeProjectTime(sessions, tasks, projects);
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe('ML Project');
    expect(rows[0].minutes).toBe(105);
    expect(rows[1].name).toBe('No project');
    expect(rows[1].minutes).toBe(25);
  });

  it('clamps focus timer minutes', () => {
    expect(clampFocusTimerMinutes(8520)).toBe(180);
    expect(clampFocusTimerMinutes(45)).toBe(45);
    expect(clampFocusTimerMinutes(null)).toBe(25);
  });

  it('formats hours labels', () => {
    expect(formatFocusHoursLabel(45)).toBe('45m');
    expect(formatFocusHoursLabel(90)).toBe('1h 30m');
    expect(formatFocusHoursLabel(142)).toBe('2h 22m');
  });
});
