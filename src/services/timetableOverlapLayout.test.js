import { describe, it, expect } from 'vitest';
import {
  blocksOverlap,
  computeOverlapInterval,
  enrichBlocksWithScheduleConflicts,
  findScheduleConflictPairs,
  getBlockConflictRegions,
  buildScheduleConflictAriaLabel,
  isSchedulableConflictBlock,
} from './timetableOverlapLayout.js';

describe('timetableOverlapLayout', () => {
  const gym = {
    id: 'gym',
    name: 'Gym',
    startMinutes: 17 * 60,
    endMinutes: 18 * 60,
    sourceType: 'commitment',
  };

  const birthday = {
    id: 'birthday',
    name: 'Birthday dinner',
    startMinutes: 17 * 60 + 30,
    endMinutes: 18 * 60 + 30,
    sourceType: 'commitment',
  };

  it('detects partial overlap interval', () => {
    const overlap = computeOverlapInterval(
      gym.startMinutes,
      gym.endMinutes,
      birthday.startMinutes,
      birthday.endMinutes,
    );
    expect(overlap).toEqual({
      startMinutes: 17 * 60 + 30,
      endMinutes: 18 * 60,
      durationMinutes: 30,
    });
  });

  it('returns no conflict styling for non-overlapping blocks', () => {
    const enriched = enrichBlocksWithScheduleConflicts([
      gym,
      { id: 'other', name: 'Other', startMinutes: 19 * 60, endMinutes: 20 * 60 },
    ]);
    expect(enriched.every((block) => !block.hasScheduleConflict)).toBe(true);
  });

  it('marks partially overlapping blocks as conflicted', () => {
    const enriched = enrichBlocksWithScheduleConflicts([gym, birthday]);
    expect(enriched[0].hasScheduleConflict).toBe(true);
    expect(enriched[1].hasScheduleConflict).toBe(true);
    expect(enriched[0].scheduleConflicts[0].title).toBe('Birthday dinner');
    expect(enriched[0].scheduleConflicts[0].overlapDurationMinutes).toBe(30);
  });

  it('handles exact same-time overlap', () => {
    const copy = { ...gym, id: 'gym-copy', name: 'Gym copy' };
    const enriched = enrichBlocksWithScheduleConflicts([gym, copy]);
    expect(enriched[0].scheduleConflicts[0].overlapDurationMinutes).toBe(60);
  });

  it('handles one block fully containing another', () => {
    const outer = { id: 'outer', name: 'Outer', startMinutes: 16 * 60, endMinutes: 20 * 60 };
    const enriched = enrichBlocksWithScheduleConflicts([gym, outer]);
    expect(enriched[0].scheduleConflicts[0].overlapDurationMinutes).toBe(60);
    expect(enriched[1].scheduleConflicts[0].overlapDurationMinutes).toBe(60);
  });

  it('handles three overlapping blocks', () => {
    const study = {
      id: 'study',
      name: 'Study',
      startMinutes: 17 * 60 + 45,
      endMinutes: 19 * 60,
    };
    const enriched = enrichBlocksWithScheduleConflicts([gym, birthday, study]);
    expect(enriched.find((b) => b.id === 'birthday')?.scheduleConflicts).toHaveLength(2);
    expect(findScheduleConflictPairs([gym, birthday, study])).toHaveLength(3);
  });

  it('excludes recovery blocks from conflict detection', () => {
    const breakBlock = {
      id: 'break',
      name: 'Break',
      type: 'recovery',
      startMinutes: 17 * 60 + 15,
      endMinutes: 17 * 60 + 30,
    };
    expect(isSchedulableConflictBlock(breakBlock)).toBe(false);
    const enriched = enrichBlocksWithScheduleConflicts([gym, breakBlock]);
    expect(enriched[0].hasScheduleConflict).toBe(false);
  });

  it('computes in-block conflict regions', () => {
    const enriched = enrichBlocksWithScheduleConflicts([gym, birthday]);
    const regions = getBlockConflictRegions(enriched[0]);
    expect(regions[0]).toEqual({
      topMinutes: 30,
      durationMinutes: 30,
      startMinutes: 17 * 60 + 30,
      endMinutes: 18 * 60,
    });
  });

  it('builds accessible conflict labels', () => {
    const enriched = enrichBlocksWithScheduleConflicts([
      { ...birthday, schedulingConflictStatus: 'intentional' },
      gym,
    ]);
    const label = buildScheduleConflictAriaLabel(enriched[0], '17:30–18:30');
    expect(label).toContain('Scheduling conflict accepted');
    expect(label).toContain('Gym');
  });

  it('blocksOverlap matches interval logic', () => {
    expect(blocksOverlap(gym, birthday)).toBe(true);
    expect(blocksOverlap(gym, { startMinutes: 18 * 60, endMinutes: 19 * 60 })).toBe(false);
  });
});
