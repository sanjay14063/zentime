import { describe, expect, it } from 'vitest';
import {
  normalizeProjectFromDb,
  normalizeProjectPriority,
  normalizeSchedulingPreference,
  normalizeWeeklyTimeTargetMinutes,
  projectDeadlineFocusBoost,
  projectPriorityToNumeric,
  serializeProjectForDb,
} from './projectModel.js';

describe('projectModel', () => {
  it('applies defaults for legacy projects', () => {
    const project = normalizeProjectFromDb({ id: 'p1', name: 'Work' });
    expect(project.priority).toBe('medium');
    expect(project.schedulingPreference).toBe('flexible');
    expect(project.archived).toBe(false);
    expect(project.deadline).toBeNull();
  });

  it('serializes and validates project name', () => {
    expect(() => serializeProjectForDb({ name: '   ' }, 'user1')).toThrow(/required/i);
    const payload = serializeProjectForDb({
      name: ' Physics IA ',
      priority: 'high',
      schedulingPreference: 'deadline-focused',
      weeklyTimeTargetMinutes: 330,
    }, 'user1');
    expect(payload.name).toBe('Physics IA');
    expect(payload.priority).toBe('high');
    expect(payload.weeklyTimeTargetMinutes).toBe(330);
  });

  it('maps project priority to numeric scale', () => {
    expect(projectPriorityToNumeric('low')).toBe(2);
    expect(projectPriorityToNumeric('high')).toBe(4);
  });

  it('boosts deadline-focused projects near due date', () => {
    const boost = projectDeadlineFocusBoost('2026-08-20', new Date('2026-08-18T12:00:00'));
    expect(boost).toBeGreaterThan(0.3);
  });

  it('normalizes scheduling preference aliases', () => {
    expect(normalizeSchedulingPreference('deadline_focused')).toBe('deadline-focused');
    expect(normalizeProjectPriority('HIGH')).toBe('high');
    expect(normalizeWeeklyTimeTargetMinutes('')).toBeNull();
  });
});
