import { describe, it, expect } from 'vitest';
import {
  analyzeTimetableConflicts,
  classifyScheduleBlock,
  buildRecurrenceRule,
  recurrenceRuleToSelectValue,
  findAlternativeSlot,
  dateKeyForWeekDay,
  computeShiftAfterProposal,
  validateProposedInterval,
  evaluateShiftAfter,
  enrichConflictAnalysis,
  isFullyEngulfed,
  getConflictResolutionOptions,
  getActiveConflict,
  getCommitmentRigidity,
} from './timetableConflicts.js';

describe('timetableConflicts', () => {
  it('classifies generated task blocks as task', () => {
    expect(classifyScheduleBlock({
      sourceType: 'task',
      layer: 'generated',
      taskId: 't1',
      type: 'scheduled',
    })).toBe('task');
  });

  it('classifies soft anchors as flexible', () => {
    const anchorsById = new Map([['gym', { id: 'gym', rigidityLevel: 'soft', title: 'Gym' }]]);
    expect(classifyScheduleBlock(
      { sourceType: 'commitment', commitmentId: 'gym', type: 'scheduled' },
      { anchorsById },
    )).toBe('flexible');
  });

  it('classifies sleep anchors as protected', () => {
    const anchorsById = new Map([['sleep', { id: 'sleep', type: 'sleep', title: 'Sleep' }]]);
    expect(classifyScheduleBlock(
      { sourceType: 'commitment', commitmentId: 'sleep', type: 'scheduled' },
      { anchorsById },
    )).toBe('protected');
  });

  it('returns canCreateDirectly when no overlaps', () => {
    const analysis = analyzeTimetableConflicts({
      day: 1,
      startMinutes: 18 * 60,
      endMinutes: 22 * 60,
      weekBlocks: { 1: [] },
    });
    expect(analysis.canCreateDirectly).toBe(true);
    expect(analysis.conflicts).toHaveLength(0);
  });

  it('blocks creation when overlapping fixed commitment', () => {
    const analysis = analyzeTimetableConflicts({
      day: 1,
      startMinutes: 9 * 60,
      endMinutes: 10 * 60,
      weekBlocks: {
        1: [{
          id: 'anchor-school-1',
          name: 'School',
          startMinutes: 8 * 60,
          endMinutes: 16 * 60 + 30,
          sourceType: 'commitment',
          layer: 'fixed',
          readOnly: true,
        }],
      },
      recurringAnchors: [{ id: 'school', title: 'School', rigidityLevel: 'hard' }],
    });
    expect(analysis.canCreateDirectly).toBe(false);
    expect(analysis.primaryKind).toBe('commitment');
  });

  it('requires resolution when overlapping a task', () => {
    const analysis = analyzeTimetableConflicts({
      day: 1,
      startMinutes: 16 * 60,
      endMinutes: 17 * 60 + 30,
      weekBlocks: {
        1: [{
          id: 'generated-task-1',
          name: 'Physics revision',
          startMinutes: 16 * 60,
          endMinutes: 17 * 60 + 30,
          sourceType: 'task',
          layer: 'generated',
          taskId: 'task-1',
        }],
      },
    });
    expect(analysis.canCreateDirectly).toBe(false);
    expect(analysis.conflicts[0].kind).toBe('task');
  });

  it('builds recurrence rules from UI values', () => {
    expect(buildRecurrenceRule('none')).toBeNull();
    expect(buildRecurrenceRule('daily')).toEqual({ type: 'daily' });
    expect(buildRecurrenceRule('weekdays')).toEqual({ type: 'weekly', daysOfWeek: [1, 2, 3, 4, 5] });
    expect(buildRecurrenceRule('weekly', 3)).toEqual({ type: 'weekly', daysOfWeek: [3] });
  });

  it('round-trips weekdays recurrence to select value', () => {
    expect(recurrenceRuleToSelectValue({ type: 'weekly', daysOfWeek: [1, 2, 3, 4, 5] })).toBe('weekdays');
  });

  it('finds an alternative slot when one exists', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const slot = findAlternativeSlot({
      day: 1,
      duration: 60,
      weekBlocks: {
        1: [{
          id: 'busy',
          startMinutes: 10 * 60,
          endMinutes: 11 * 60,
        }],
      },
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, 1)]: { startMinutes: 8 * 60, endMinutes: 20 * 60 },
      },
      weekStart,
    });
    expect(slot).not.toBeNull();
    expect(slot.endMinutes - slot.startMinutes).toBe(60);
  });

  it('computes shift-after from conflicting event end', () => {
    const shift = computeShiftAfterProposal(
      { startMinutes: 17 * 60, endMinutes: 18 * 60 },
      { startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 },
    );
    expect(shift).toEqual({
      startMinutes: 17 * 60 + 30,
      endMinutes: 18 * 60 + 30,
      duration: 60,
    });
  });

  it('shifts partial overlap at end of commitment', () => {
    const shift = computeShiftAfterProposal(
      { startMinutes: 17 * 60, endMinutes: 18 * 60 },
      { startMinutes: 17 * 60 + 30, endMinutes: 18 * 60 + 30 },
    );
    expect(shift.startMinutes).toBe(18 * 60 + 30);
    expect(shift.endMinutes).toBe(19 * 60 + 30);
  });

  it('detects when commitment is fully engulfed', () => {
    expect(isFullyEngulfed(17 * 60, 18 * 60, 16 * 60, 20 * 60)).toBe(true);
    expect(isFullyEngulfed(17 * 60, 18 * 60, 17 * 60, 17 * 60 + 30)).toBe(false);
  });

  it('allows shift-after when slot is free', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const context = {
      weekBlocks: { [day]: [] },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'soft' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    };
    const conflict = {
      id: 'gym-1',
      title: 'Gym',
      startMinutes: 17 * 60,
      endMinutes: 18 * 60,
      kind: 'flexible',
      anchorId: 'gym',
    };
    const proposal = { day, startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 };
    const result = evaluateShiftAfter(conflict, proposal, context);
    expect(result.feasible).toBe(true);
    expect(result.startMinutes).toBe(17 * 60 + 30);
    expect(result.endMinutes).toBe(18 * 60 + 30);
  });

  it('shift-after slot no longer overlaps the proposed event', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const gym = { startMinutes: 17 * 60, endMinutes: 18 * 60 };
    const proposal = { startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 };
    const shift = computeShiftAfterProposal(gym, proposal);
    expect(shift.startMinutes).toBe(17 * 60 + 30);
    expect(shift.endMinutes).toBe(18 * 60 + 30);
    expect(shift.startMinutes).toBeGreaterThanOrEqual(proposal.endMinutes);
  });

  it('does not offer shift-after when fixed commitment blocks immediate slot', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const context = {
      weekBlocks: {
        [day]: [{
          id: 'school-after',
          name: 'School',
          startMinutes: 17 * 60 + 30,
          endMinutes: 18 * 60 + 30,
          sourceType: 'commitment',
          commitmentId: 'school',
        }],
      },
      recurringAnchors: [
        { id: 'gym', rigidityLevel: 'soft' },
        { id: 'school', rigidityLevel: 'hard' },
      ],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    };
    const conflict = {
      id: 'gym-1',
      title: 'Gym',
      startMinutes: 17 * 60,
      endMinutes: 18 * 60,
      kind: 'flexible',
      anchorId: 'gym',
    };
    const proposal = { day, startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 };
    const result = evaluateShiftAfter(conflict, proposal, context);
    expect(result.feasible).toBe(false);
    expect(result.reason).toBe('overlap');
  });

  it('enriches analysis with keep-both and shift-after metadata', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const proposal = { day, startMinutes: 17 * 60 + 45, endMinutes: 19 * 60, title: 'Dinner' };
    const analysis = analyzeTimetableConflicts({
      day,
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      weekBlocks: {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'soft', title: 'Gym' }],
    });
    expect(analysis.conflicts).toHaveLength(1);
    const enriched = enrichConflictAnalysis(analysis, proposal, {
      weekBlocks: {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'soft' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    });
    const conflictId = analysis.conflicts[0].id;
    expect(enriched.resolutions[conflictId].canKeepBoth).toBe(true);
    expect(enriched.resolutions[conflictId].shiftAfter?.feasible).toBe(true);
  });

  it('rejects intervals outside availability window', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const result = validateProposedInterval({
      day,
      startMinutes: 23 * 60,
      endMinutes: 24 * 60,
      weekBlocks: { [day]: [] },
      recurringAnchors: [],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    });
    expect(result.feasible).toBe(false);
    expect(result.reason).toBe('outside_availability');
  });

  it('offers shift-after for hard gym commitment regardless of flexibility flag', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const context = {
      weekBlocks: { [day]: [] },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'hard', title: 'Gym' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    };
    const conflict = {
      id: 'gym-1',
      title: 'Gym',
      startMinutes: 17 * 60,
      endMinutes: 18 * 60,
      kind: 'fixed',
      anchorId: 'gym',
    };
    const proposal = { day, startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 };
    const result = evaluateShiftAfter(conflict, proposal, context);
    expect(result.feasible).toBe(true);
    expect(result.startMinutes).toBe(17 * 60 + 30);
    expect(result.endMinutes).toBe(18 * 60 + 30);
  });

  it('gym vs school-stay-back exposes move, reschedule, skip, and keep options', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const proposal = { day, startMinutes: 17 * 60, endMinutes: 17 * 60 + 30, title: 'School stay-back' };
    const analysis = analyzeTimetableConflicts({
      day,
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      weekBlocks: {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'hard', title: 'Gym' }],
    });
    expect(analysis.canCreateDirectly).toBe(false);
    expect(analysis.primaryKind).toBe('commitment');

    const enriched = enrichConflictAnalysis(analysis, proposal, {
      weekBlocks: {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'hard', title: 'Gym' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    });

    const gymConflict = analysis.conflicts[0];
    const options = getConflictResolutionOptions(gymConflict, enriched.resolutions[gymConflict.id]);
    expect(options.moveAfter).toBe(true);
    expect(options.reschedule).toBe(true);
    expect(options.skip).toBe(true);
    expect(options.keep).toBe(true);
    expect(options.cancel).toBe(true);
    expect(enriched.resolutions[gymConflict.id].shiftAfter).toMatchObject({
      startMinutes: 17 * 60 + 30,
      endMinutes: 18 * 60 + 30,
      feasible: true,
    });
  });

  it('fixed school conflict opens resolution flow with keep and reschedule options', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const proposal = { day, startMinutes: 15 * 60, endMinutes: 17 * 60, title: 'After-school club' };
    const analysis = analyzeTimetableConflicts({
      day,
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      weekBlocks: {
        [day]: [{
          id: 'anchor-school-1',
          name: 'School',
          startMinutes: 8 * 60,
          endMinutes: 16 * 60,
          sourceType: 'commitment',
          commitmentId: 'school',
        }],
      },
      recurringAnchors: [{ id: 'school', title: 'School', rigidityLevel: 'hard' }],
    });
    expect(analysis.canCreateDirectly).toBe(false);
    expect(analysis.primaryKind).toBe('commitment');

    const enriched = enrichConflictAnalysis(analysis, proposal, {
      weekBlocks: {
        [day]: [{
          id: 'anchor-school-1',
          name: 'School',
          startMinutes: 8 * 60,
          endMinutes: 16 * 60,
          sourceType: 'commitment',
          commitmentId: 'school',
        }],
      },
      recurringAnchors: [{ id: 'school', title: 'School', rigidityLevel: 'hard' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 6 * 60, endMinutes: 23 * 60 },
      },
      weekStart,
    });

    const schoolConflict = analysis.conflicts[0];
    const options = getConflictResolutionOptions(schoolConflict, enriched.resolutions[schoolConflict.id]);
    expect(options.rigidity).toBe('hard');
    expect(options.keep).toBe(true);
    expect(options.reschedule).toBe(true);
    expect(options.skip).toBe(true);
    expect(options.moveAfter).toBe(false);
    expect(getActiveConflict(analysis.conflicts)).toEqual(schoolConflict);
  });

  it('classifies preferred anchors as flexible, not fixed', () => {
    const anchorsById = new Map([['gym', { id: 'gym', rigidityLevel: 'preferred', title: 'Gym' }]]);
    expect(classifyScheduleBlock(
      { sourceType: 'commitment', commitmentId: 'gym', type: 'scheduled' },
      { anchorsById },
    )).toBe('flexible');
  });

  it('classifies preferred user timetable events as flexible, not fixed', () => {
    expect(classifyScheduleBlock({
      isUserTimetableEvent: true,
      rigidityLevel: 'preferred',
      sourceType: 'commitment',
    })).toBe('flexible');
    expect(classifyScheduleBlock({
      isUserTimetableEvent: true,
      rigidityLevel: 'hard',
      sourceType: 'commitment',
    })).toBe('fixed');
    expect(classifyScheduleBlock({
      isUserTimetableEvent: true,
      rigidityLevel: 'soft',
      sourceType: 'commitment',
    })).toBe('flexible');
  });

  it('keeps Google Calendar events classified as fixed', () => {
    expect(classifyScheduleBlock({
      sourceType: 'google_calendar',
      title: 'Meeting',
      rigidityLevel: 'soft',
    })).toBe('fixed');
  });

  it('reports preferred rigidity separately from hard and soft', () => {
    const preferred = getCommitmentRigidity(
      { id: 'gym-1', kind: 'flexible', commitmentId: 'gym' },
      { anchorsById: new Map([['gym', { id: 'gym', rigidityLevel: 'preferred' }]]) },
    );
    const soft = getCommitmentRigidity(
      { id: 'walk-1', kind: 'flexible', commitmentId: 'walk' },
      { anchorsById: new Map([['walk', { id: 'walk', rigidityLevel: 'soft' }]]) },
    );
    const hard = getCommitmentRigidity(
      { id: 'school-1', kind: 'fixed', commitmentId: 'school' },
      { anchorsById: new Map([['school', { id: 'school', rigidityLevel: 'hard' }]]) },
    );
    expect(preferred).toBe('preferred');
    expect(soft).toBe('soft');
    expect(hard).toBe('hard');
  });

  it('lets preferred commitments move during conflict resolution', () => {
    const weekStart = new Date('2026-08-17T12:00:00');
    const day = 1;
    const proposal = { day, startMinutes: 17 * 60, endMinutes: 17 * 60 + 30 };
    const analysis = analyzeTimetableConflicts({
      day,
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      weekBlocks: {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      },
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'preferred', title: 'Gym' }],
    });
    const enriched = enrichConflictAnalysis(analysis, proposal, {
      weekBlocks: analysis.conflicts.length ? {
        [day]: [{
          id: 'gym-1',
          name: 'Gym',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          commitmentId: 'gym',
        }],
      } : {},
      recurringAnchors: [{ id: 'gym', rigidityLevel: 'preferred', title: 'Gym' }],
      userBlocks: [],
      executionWindowsByDay: {
        [dateKeyForWeekDay(weekStart, day)]: { startMinutes: 8 * 60, endMinutes: 22 * 60 },
      },
      weekStart,
    });
    const gymConflict = analysis.conflicts[0];
    const options = getConflictResolutionOptions(gymConflict, enriched.resolutions[gymConflict.id]);
    expect(gymConflict.kind).toBe('flexible');
    expect(options.rigidity).toBe('preferred');
    expect(options.moveAfter).toBe(true);
    expect(options.reschedule).toBe(true);
    expect(options.keep).toBe(true);
  });
});
