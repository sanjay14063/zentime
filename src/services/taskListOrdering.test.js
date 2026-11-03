import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TASK_SORT_MODE,
  TASK_SORT_MODES,
  TASK_SORT_OPTIONS,
  compareTasksForList,
  normalizeTaskSortMode,
  sortTasksForList,
} from './taskListOrdering.js';

const task = (id, fields = {}) => ({ id, title: id, ...fields });

describe('taskListOrdering', () => {
  it('lists every mode once with a label', () => {
    expect(TASK_SORT_OPTIONS.map((o) => o.id).sort()).toEqual(Object.values(TASK_SORT_MODES).sort());
    for (const option of TASK_SORT_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(2);
    }
  });

  it('falls back to the default mode for unknown values', () => {
    expect(normalizeTaskSortMode('nope')).toBe(DEFAULT_TASK_SORT_MODE);
    expect(normalizeTaskSortMode(TASK_SORT_MODES.NEWEST)).toBe(TASK_SORT_MODES.NEWEST);
  });

  it('orders by sortOrder in custom mode, then createdAt', () => {
    const list = sortTasksForList([
      task('c', { sortOrder: 2, createdAt: '2026-01-01' }),
      task('a', { sortOrder: 0, createdAt: '2026-03-01' }),
      task('b', { createdAt: '2026-02-01' }),
      task('d', { createdAt: '2026-01-15' }),
    ], TASK_SORT_MODES.MANUAL);
    expect(list.map((t) => t.id)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('orders by user priority, then engine score when available', () => {
    const priorityById = new Map([
      ['low', { priorityScore: 90, blocked: false }],
      ['high', { priorityScore: 10, blocked: false }],
      ['blocked', { priorityScore: 99, blocked: true }],
    ]);
    const list = sortTasksForList([
      task('blocked', { priority: 5 }),
      task('high', { priority: 5 }),
      task('mid', { priority: 3 }),
      task('low', { priority: 2 }),
    ], TASK_SORT_MODES.PRIORITY, priorityById);
    // Engine score wins when present (high score first); blocked tasks sink.
    expect(list.map((t) => t.id)).toEqual(['low', 'high', 'mid', 'blocked']);
  });

  it('orders newest and oldest by createdAt', () => {
    const tasks = [
      task('old', { createdAt: '2026-01-01T00:00:00.000Z' }),
      task('new', { createdAt: '2026-06-01T00:00:00.000Z' }),
      task('mid', { createdAt: '2026-03-01T00:00:00.000Z' }),
    ];
    expect(sortTasksForList(tasks, TASK_SORT_MODES.NEWEST).map((t) => t.id)).toEqual(['new', 'mid', 'old']);
    expect(sortTasksForList(tasks, TASK_SORT_MODES.OLDEST).map((t) => t.id)).toEqual(['old', 'mid', 'new']);
  });

  it('orders by duration and puts missing durations last', () => {
    const tasks = [
      task('long', { estimatedDuration: 120 }),
      task('none', {}),
      task('short', { estimatedDuration: 15 }),
    ];
    expect(sortTasksForList(tasks, TASK_SORT_MODES.DURATION_SHORT).map((t) => t.id)).toEqual(['short', 'long', 'none']);
    expect(sortTasksForList(tasks, TASK_SORT_MODES.DURATION_LONG).map((t) => t.id)).toEqual(['long', 'short', 'none']);
  });

  it('orders by deadline and puts undated tasks last', () => {
    const list = sortTasksForList([
      task('later', { deadline: '2026-12-01' }),
      task('none', {}),
      task('soon', { hardDeadline: '2026-04-01' }),
    ], TASK_SORT_MODES.DEADLINE);
    expect(list.map((t) => t.id)).toEqual(['soon', 'later', 'none']);
  });

  it('is stable for equal keys', () => {
    expect(compareTasksForList(
      task('a', { priority: 3 }),
      task('b', { priority: 3 }),
      TASK_SORT_MODES.PRIORITY,
    )).toBeLessThan(0);
  });
});
