import { describe, expect, it } from 'vitest';
import {
  UNASSIGNED_PROJECT_DROP_ID,
  getProjectDropId,
  isProjectDropId,
  parseProjectDropId,
} from './taskProjectDrag.js';

describe('taskProjectDrag', () => {
  it('builds drop ids for projects and the unassigned inbox', () => {
    expect(getProjectDropId(null)).toBe(UNASSIGNED_PROJECT_DROP_ID);
    expect(getProjectDropId('abc')).toBe('project-drop:abc');
  });

  it('parses project drops without treating task ids as targets', () => {
    expect(parseProjectDropId('project-drop:abc')).toBe('abc');
    expect(parseProjectDropId(UNASSIGNED_PROJECT_DROP_ID)).toBeNull();
    expect(parseProjectDropId('task-123')).toBeUndefined();
    expect(isProjectDropId('project-drop:abc')).toBe(true);
    expect(isProjectDropId('task-123')).toBe(false);
  });
});
