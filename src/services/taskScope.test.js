import { describe, expect, it } from 'vitest';
import {
  filterTasksForScope,
  groupTasksByCompletedDay,
  isTaskDeleted,
  isTaskDueToday,
  localDateKey,
} from './taskScope.js';

describe('taskScope', () => {
  it('treats YYYY-MM-DD deadlines as local calendar dates, not UTC midnight', () => {
    const key = localDateKey(new Date(2026, 8, 11, 22, 0, 0));
    expect(isTaskDueToday({ deadline: key }, new Date(2026, 8, 11, 23, 30, 0))).toBe(true);
    expect(isTaskDueToday({ deadline: key }, new Date(2026, 8, 12, 0, 30, 0))).toBe(false);
  });

  it('uses local day of an ISO timestamp', () => {
    const now = new Date(2026, 0, 5, 15, 0, 0);
    const iso = new Date(2026, 0, 5, 8, 0, 0).toISOString();
    expect(isTaskDueToday({ deadline: iso }, now)).toBe(true);
  });

  it('does not treat missing deadlines as due today', () => {
    expect(isTaskDueToday({}, new Date())).toBe(false);
  });

  it('detects soft-deleted tasks', () => {
    expect(isTaskDeleted({ deleted: true })).toBe(true);
    expect(isTaskDeleted({ deleted: false })).toBe(false);
    expect(isTaskDeleted({})).toBe(false);
  });

  it('filters today across projects and excludes deleted tasks', () => {
    const today = localDateKey(new Date(2026, 8, 11, 10, 0, 0));
    const tasks = [
      { id: 'a', deadline: today, projectId: 'p1' },
      { id: 'b', deadline: today, projectId: 'p2', completed: true },
      { id: 'c', deadline: today, deleted: true },
      { id: 'd', deadline: '2026-09-10' },
    ];
    const scoped = filterTasksForScope(tasks, { scope: 'today', todayKey: today });
    expect(scoped.map((t) => t.id).sort()).toEqual(['a', 'b']);
  });

  it('keeps completed tasks in project scope while completed view lists them globally', () => {
    const tasks = [
      { id: 'open', projectId: 'p1' },
      { id: 'done', projectId: 'p1', completed: true },
      { id: 'other', projectId: 'p2', completed: true },
    ];
    expect(filterTasksForScope(tasks, { scope: 'project', projectId: 'p1' }).map((t) => t.id)).toEqual(['open', 'done']);
    expect(filterTasksForScope(tasks, { scope: 'completed' }).map((t) => t.id)).toEqual(['done', 'other']);
  });

  it('isolates deleted tasks from other views', () => {
    const tasks = [
      { id: 'live' },
      { id: 'gone', deleted: true },
    ];
    expect(filterTasksForScope(tasks, { scope: 'inbox' }).map((t) => t.id)).toEqual(['live']);
    expect(filterTasksForScope(tasks, { scope: 'deleted' }).map((t) => t.id)).toEqual(['gone']);
  });

  it('groups completed tasks by local completion day, newest first', () => {
    const now = new Date(2026, 8, 12, 15, 0, 0);
    const groups = groupTasksByCompletedDay([
      { id: 'older', completedAt: new Date(2026, 8, 10, 9, 0, 0).toISOString() },
      { id: 'today-late', completedAt: new Date(2026, 8, 12, 18, 0, 0).toISOString() },
      { id: 'today-early', completedAt: new Date(2026, 8, 12, 8, 0, 0).toISOString() },
      { id: 'yesterday', completedAt: new Date(2026, 8, 11, 20, 0, 0).toISOString() },
      { id: 'undated' },
    ], now);

    expect(groups.map((group) => [group.label, group.detail])).toEqual([
      ['Today', 'Sep 12'],
      ['Yesterday', 'Sep 11'],
      ['Thursday', 'Sep 10'],
      ['Earlier', null],
    ]);
    expect(groups[0].tasks.map((task) => task.id)).toEqual(['today-late', 'today-early']);
    expect(groups[1].tasks.map((task) => task.id)).toEqual(['yesterday']);
    expect(groups[3].tasks.map((task) => task.id)).toEqual(['undated']);
  });
});
