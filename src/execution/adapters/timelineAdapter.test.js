import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { getWeekBlocksFromPlan } from '../../services/weeklyPlanUtils.js';
import { toLegacyWeeklyPlan } from './timelineAdapter.js';

const DATE = '2026-08-05';

const tasks = [
  { id: 'a', title: 'Write architecture spec', estimatedDuration: 90, priority: 'high', energy: 'high', projectId: 'p1' },
  { id: 'b', title: 'Refactor billing module', estimatedDuration: 120, priority: 'high', energy: 'high', projectId: 'p1' },
  { id: 'c', title: 'Review PR queue', estimatedDuration: 45, priority: 'medium', energy: 'medium', projectId: 'p2' },
  { id: 'd', title: 'Reply to emails', estimatedDuration: 20, priority: 'low', energy: 'low' },
  { id: 'e', title: 'Update expense report', estimatedDuration: 15, priority: 'low', energy: 'low' },
  { id: 'g', title: 'Design review notes', estimatedDuration: 60, priority: 'medium', energy: 'medium', projectId: 'p2' },
];

function plan() {
  const result = runSchedule({
    tasks,
    projects: [{ id: 'p1', name: 'Platform' }, { id: 'p2', name: 'Design' }],
    targetDate: DATE,
    planFromDate: DATE,
    now: new Date(`${DATE}T07:00:00`),
    peakHours: ['09:00-12:00'],
    startTime: '08:00',
    endTime: '18:00',
  }, { optimize: true });

  return toLegacyWeeklyPlan(result, { targetDate: DATE });
}

describe('recovery in the legacy UI shape', () => {
  it('exposes recovery blocks separately from work and commitments', () => {
    const weekly = plan();
    const withRecovery = weekly.dateKeys
      .map((key) => weekly.days[key])
      .filter((day) => day.recoveryBlocks.length > 0);

    expect(withRecovery.length).toBeGreaterThan(0);

    for (const day of withRecovery) {
      for (const block of day.recoveryBlocks) {
        expect(block.taskId).toBeNull();
        expect(block.readOnly).toBe(true);
        expect(block.name).toBeTruthy();
        // Anything the UI treats as startable work keys off this type.
        expect(block.type).toBe('recovery');
        expect(['recovery', 'lunch', 'free']).toContain(block.sourceType);
      }

      expect(day.generatedBlocks.every((b) => b.type === 'scheduled')).toBe(true);
      expect(day.scheduledTasks).toBe(day.generatedBlocks);
    }
  });

  it('keeps recovery out of focus minutes and allocated tasks', () => {
    const weekly = plan();

    for (const key of weekly.dateKeys) {
      const day = weekly.days[key];
      const workMinutes = day.generatedBlocks.reduce(
        (sum, b) => sum + (b.endMinutes - b.startMinutes),
        0
      );
      expect(day.diagnostics.focusMinutes).toBe(workMinutes);
    }

    expect(weekly.allocatedTaskIds.every((id) => tasks.some((t) => t.id === id))).toBe(true);
  });

  it('puts recovery on the day timetable in clock order', () => {
    const weekly = plan();
    const day = weekly.dateKeys
      .map((key) => weekly.days[key])
      .find((d) => d.recoveryBlocks.length > 0);

    const starts = day.timetable.map((b) => b.startMinutes);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));

    for (const block of day.recoveryBlocks) {
      expect(day.timetable).toContain(block);
    }
  });

  it('includes recovery in the week grid', () => {
    const weekly = plan();
    const blocksByDay = getWeekBlocksFromPlan(weekly);
    const rendered = Object.values(blocksByDay).flat();

    expect(rendered.some((b) => b.type === 'recovery')).toBe(true);
  });
});
