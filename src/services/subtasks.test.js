import { describe, expect, it } from 'vitest';
import {
  completeAllSubtasks,
  createSubtask,
  getEffectiveTaskDuration,
  getSubtaskProgress,
  normalizeDescription,
  normalizeSubtasks,
  removeSubtask,
  reorderSubtasks,
  serializeSubtasks,
  toggleSubtask,
  updateSubtask,
} from './subtasks.js';

describe('subtasks', () => {
  it('normalizes legacy text field', () => {
    const result = normalizeSubtasks([
      { id: '1', text: 'Legacy item', completed: false },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Legacy item');
  });

  it('keeps titled items and drops untitled rows that have no id', () => {
    expect(normalizeSubtasks([{ title: '  ', completed: false }])).toHaveLength(0);
    expect(normalizeSubtasks([{ id: 'draft-1', title: '', completed: false }])).toEqual([
      expect.objectContaining({ id: 'draft-1', title: '' }),
    ]);
  });

  it('creates empty checklist drafts for inline add', () => {
    const subtask = createSubtask('', { order: 0 });
    expect(subtask.title).toBe('');
    expect(subtask.id).toBeTruthy();
    expect(subtask.estimatedDuration).toBeNull();
  });

  it('computes progress', () => {
    const subtasks = [
      { id: 'a', title: 'One', completed: true, order: 0 },
      { id: 'b', title: 'Two', completed: false, order: 1 },
      { id: 'c', title: 'Three', completed: true, order: 2 },
    ];
    expect(getSubtaskProgress(subtasks)).toEqual({
      completed: 2,
      total: 3,
      allComplete: false,
      label: '2 / 3',
    });
  });

  it('returns null label when no subtasks', () => {
    expect(getSubtaskProgress([]).label).toBeNull();
  });

  it('toggles subtask completion', () => {
    const subtasks = [{ id: 'a', title: 'One', completed: false, order: 0 }];
    const toggled = toggleSubtask(subtasks, 'a');
    expect(toggled[0].completed).toBe(true);
  });

  it('updates subtask title and duration', () => {
    const subtasks = [{ id: 'a', title: 'One', completed: false, order: 0 }];
    const updated = updateSubtask(subtasks, 'a', { title: 'Updated', estimatedDuration: 30 });
    expect(updated[0].title).toBe('Updated');
    expect(updated[0].estimatedDuration).toBe(30);
  });

  it('removes subtask and reindexes', () => {
    const subtasks = [
      { id: 'a', title: 'One', completed: false, order: 0 },
      { id: 'b', title: 'Two', completed: false, order: 1 },
    ];
    const result = removeSubtask(subtasks, 'a');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('b');
    expect(result[0].order).toBe(0);
  });

  it('reorders subtasks', () => {
    const subtasks = [
      { id: 'a', title: 'A', completed: false, order: 0 },
      { id: 'b', title: 'B', completed: false, order: 1 },
    ];
    const reordered = reorderSubtasks(subtasks, ['b', 'a']);
    expect(reordered[0].id).toBe('b');
    expect(reordered[1].id).toBe('a');
  });

  it('completes all subtasks without deleting', () => {
    const subtasks = [
      { id: 'a', title: 'A', completed: false, order: 0 },
      { id: 'b', title: 'B', completed: false, order: 1 },
    ];
    const done = completeAllSubtasks(subtasks);
    expect(done.every((s) => s.completed)).toBe(true);
    expect(done).toHaveLength(2);
  });

  it('creates subtask with defaults', () => {
    const subtask = createSubtask('New item', { order: 2 });
    expect(subtask.title).toBe('New item');
    expect(subtask.completed).toBe(false);
    expect(subtask.order).toBe(2);
    expect(subtask.id).toBeTruthy();
  });

  it('derives effective duration from incomplete subtasks with durations', () => {
    const task = {
      estimatedDuration: 180,
      subtasks: [
        { id: 'a', title: 'A', completed: true, order: 0, estimatedDuration: 40 },
        { id: 'b', title: 'B', completed: false, order: 1, estimatedDuration: 30 },
        { id: 'c', title: 'C', completed: false, order: 2, estimatedDuration: 20 },
      ],
    };
    expect(getEffectiveTaskDuration(task)).toBe(50);
  });

  it('falls back to parent duration when checklist items have no duration', () => {
    const task = {
      estimatedDuration: 90,
      subtasks: [{ id: 'a', title: 'A', completed: false, order: 0 }],
    };
    expect(getEffectiveTaskDuration(task)).toBe(90);
  });

  it('does not treat empty checklist drafts as duration', () => {
    const task = {
      estimatedDuration: 45,
      subtasks: [{ id: 'draft-1', title: '', completed: false, order: 0 }],
    };
    expect(getEffectiveTaskDuration(task)).toBe(45);
  });

  it('serializes empty titled drafts instead of dropping them', () => {
    const serialized = serializeSubtasks([{ id: 'draft-1', title: '', completed: false, order: 0 }]);
    expect(serialized).toEqual([
      expect.objectContaining({ id: 'draft-1', title: '' }),
    ]);
  });

  it('normalizes empty description', () => {
    expect(normalizeDescription('')).toBe('');
    expect(normalizeDescription('<p></p>')).toBe('');
    expect(normalizeDescription('<p>Hello</p>')).toBe('<p>Hello</p>');
  });
});
