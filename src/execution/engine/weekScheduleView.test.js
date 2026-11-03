import { describe, expect, it } from 'vitest';
import {
  buildExecutionScheduleView,
  computeLiveSchedule,
  resolveWeekCoverage,
} from './weekScheduleView.js';
import { MAX_SCHEDULER_HORIZON_DAYS } from '../utils/dates.js';
import { planScheduledPlacementWrites } from '../../services/syncScheduledPlacements.js';

const NOW = new Date(2026, 7, 5, 10, 7, 13);
const CURRENT_WEEK = new Date(2026, 7, 3);
const NEXT_WEEK = new Date(2026, 7, 10);
const THIRD_WEEK = new Date(2026, 7, 24);
const HORIZON_EDGE_WEEK = new Date(2026, 7, 31);
const OUTSIDE_WEEK = new Date(2026, 8, 7);

const MON = 1;
const WED = 3;
const FRI = 5;
const THU = 4;

const gym = {
  id: 'gym',
  title: 'Gym',
  startTime: '18:00',
  endTime: '19:00',
  daysOfWeek: [MON, WED, FRI],
  type: 'sports',
  rigidityLevel: 'hard',
};

const exam = {
  id: 'exam',
  title: 'Exam',
  start: new Date(2026, 7, 20, 14, 0).toISOString(),
  end: new Date(2026, 7, 20, 15, 30).toISOString(),
  type: 'exam',
};

const SETTINGS = { enableWindDown: false, enableMorningBuffer: false };

function scheduleInput(overrides = {}) {
  return {
    targetDate: NOW,
    tasks: [],
    recurringAnchors: [],
    oneOffEvents: [],
    startTime: '08:00',
    endTime: '20:00',
    settings: SETTINGS,
    ...overrides,
  };
}

function viewFor(input, weekStart) {
  return buildExecutionScheduleView(computeLiveSchedule(input), weekStart);
}

function fixedTitles(weekBlocks, day) {
  return (weekBlocks[day] ?? []).filter((block) => block.layer === 'fixed').map((block) => block.name);
}

function taskBlocks(timeline) {
  return timeline.blocks
    .filter((block) => block.type === 'TASK')
    .map((block) => `${block.taskId}@${block.dateKey} ${block.startMinutes}-${block.endMinutes}`)
    .sort();
}

const TASKS = Array.from({ length: 10 }, (_, i) => ({
  id: `t${i}`,
  title: `Task ${i}`,
  estimatedDuration: 60 + ((i % 3) * 45),
  priority: 1 + (i % 5),
}));

describe('week coverage', () => {
  it('covers the whole current week from the live plan', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), CURRENT_WEEK);
    expect(view.weekCoverage.displayDateKeys[0]).toBe('2026-08-03');
    expect(view.weekCoverage.plannedDateKeys).toHaveLength(7);
    expect(view.weekCoverage.commitmentOnlyDateKeys).toEqual([]);
    expect(view.result.context.planFromDate).toBe('2026-08-03');
  });

  it('represents every day of the next week, not just the days inside today + 7', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), NEXT_WEEK);
    expect(view.weekCoverage.plannedDateKeys).toEqual(['2026-08-10', '2026-08-11']);
    expect(view.weekCoverage.commitmentOnlyDateKeys).toEqual([
      '2026-08-12', '2026-08-13', '2026-08-14', '2026-08-15', '2026-08-16',
    ]);
    expect(view.weekCoverage.beyondHorizonDateKeys).toEqual([]);
    expect(Object.keys(view.weekBlocks).map(Number).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(fixedTitles(view.weekBlocks, MON)).toEqual(['Gym']);
    expect(fixedTitles(view.weekBlocks, WED)).toEqual(['Gym']);
    expect(fixedTitles(view.weekBlocks, FRI)).toEqual(['Gym']);
    expect(fixedTitles(view.weekBlocks, THU)).toEqual([]);
  });

  it('shows a week further inside the supported horizon with commitments only', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym], tasks: TASKS }), THIRD_WEEK);
    expect(view.weekCoverage.commitmentOnlyDateKeys).toHaveLength(7);
    for (const day of [MON, WED, FRI]) {
      expect(fixedTitles(view.weekBlocks, day)).toEqual(['Gym']);
    }
    const generated = Object.values(view.weekBlocks).flat().filter((block) => block.layer === 'generated');
    expect(generated).toEqual([]);
  });

  it('stops at the 28-day horizon and reports the dates beyond it', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), HORIZON_EDGE_WEEK);
    expect(MAX_SCHEDULER_HORIZON_DAYS).toBe(28);
    expect(view.weekCoverage.lastSupportedDateKey).toBe('2026-09-01');
    expect(view.weekCoverage.commitmentOnlyDateKeys).toEqual(['2026-08-31', '2026-09-01']);
    expect(view.weekCoverage.beyondHorizonDateKeys).toEqual([
      '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06',
    ]);
    expect(fixedTitles(view.weekBlocks, MON)).toEqual(['Gym']);
    expect(view.weekBlocks[WED]).toBeUndefined();
    expect(view.weekBlocks[FRI]).toBeUndefined();
  });

  it('does not schedule anything for a week entirely past the horizon', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), OUTSIDE_WEEK);
    expect(view.weekCoverage.commitmentOnlyDateKeys).toEqual([]);
    expect(view.weekCoverage.beyondHorizonDateKeys).toHaveLength(7);
    expect(view.weekBlocks).toEqual({});
  });

  it('caps coverage at the horizon even when the week start is far out', () => {
    const coverage = resolveWeekCoverage({
      weekStartKey: '2026-08-31',
      scheduledDateKeys: [],
      currentDateKey: '2026-08-05',
    });
    expect(coverage.commitmentOnlyDateKeys.every((key) => key <= coverage.lastSupportedDateKey)).toBe(true);
  });
});

describe('commitments across future weeks', () => {
  it('repeats a recurring commitment on every applicable date in the horizon', () => {
    const dates = [];
    for (const weekStart of [CURRENT_WEEK, NEXT_WEEK, new Date(2026, 7, 17), THIRD_WEEK]) {
      const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), weekStart);
      for (const blocks of Object.values(view.weekBlocks)) {
        for (const block of blocks) {
          if (block.name === 'Gym') dates.push(block.dateKey);
        }
      }
    }
    expect(dates.sort()).toEqual([
      '2026-08-03', '2026-08-05', '2026-08-07',
      '2026-08-10', '2026-08-12', '2026-08-14',
      '2026-08-17', '2026-08-19', '2026-08-21',
      '2026-08-24', '2026-08-26', '2026-08-28',
    ]);
  });

  it('places a one-off commitment on its own date in a future week', () => {
    const view = viewFor(scheduleInput({ oneOffEvents: [exam] }), new Date(2026, 7, 17));
    const examBlocks = Object.values(view.weekBlocks).flat().filter((block) => block.name === 'Exam');
    expect(examBlocks).toHaveLength(1);
    expect(examBlocks[0].dateKey).toBe('2026-08-20');
    expect(examBlocks[0].startMinutes).toBe(14 * 60);
    expect(examBlocks[0].endMinutes).toBe(15 * 60 + 30);
  });

  it('does not re-plan tasks when the user navigates to another week', () => {
    const viewingCurrent = computeLiveSchedule(scheduleInput({ tasks: TASKS, recurringAnchors: [gym], weekStart: CURRENT_WEEK }));
    const viewingNext = computeLiveSchedule(scheduleInput({ tasks: TASKS, recurringAnchors: [gym], weekStart: NEXT_WEEK }));
    const viewingPast = computeLiveSchedule(scheduleInput({ tasks: TASKS, recurringAnchors: [gym], weekStart: new Date(2026, 6, 20) }));
    expect(taskBlocks(viewingNext.result.timeline)).toEqual(taskBlocks(viewingCurrent.result.timeline));
    expect(taskBlocks(viewingPast.result.timeline)).toEqual(taskBlocks(viewingCurrent.result.timeline));
    expect(taskBlocks(viewingCurrent.result.timeline).length).toBeGreaterThan(0);
  });

  it('keeps task blocks on displayed dates the live plan covers', () => {
    const view = viewFor(scheduleInput({ tasks: TASKS }), NEXT_WEEK);
    const generatedDates = new Set(
      Object.values(view.weekBlocks).flat()
        .filter((block) => block.layer === 'generated')
        .map((block) => block.dateKey),
    );
    for (const dateKey of generatedDates) {
      expect(view.weekCoverage.plannedDateKeys).toContain(dateKey);
    }
  });
});

describe('placement persistence across reruns', () => {
  it('plans no writes when the schedule is recomputed later in the interval or for another week', () => {
    const first = computeLiveSchedule(scheduleInput({ tasks: TASKS, recurringAnchors: [gym], targetDate: new Date(2026, 7, 5, 10, 6) }));
    const persisted = TASKS.map((task) => {
      const [write] = planScheduledPlacementWrites({ timeline: first.result.timeline, tasks: [task] });
      return write ? { ...task, ...write.payload } : task;
    });

    for (const rerun of [
      computeLiveSchedule(scheduleInput({ tasks: persisted, recurringAnchors: [gym], targetDate: new Date(2026, 7, 5, 10, 9, 40) })),
      computeLiveSchedule(scheduleInput({ tasks: persisted, recurringAnchors: [gym], targetDate: new Date(2026, 7, 5, 10, 8), weekStart: THIRD_WEEK })),
    ]) {
      expect(planScheduledPlacementWrites({ timeline: rerun.result.timeline, tasks: persisted })).toEqual([]);
    }
  });
});

describe('timetable without tasks', () => {
  it('produces a valid empty week with no tasks and no commitments', () => {
    const view = viewFor(scheduleInput(), CURRENT_WEEK);
    expect(view).not.toBeNull();
    expect(view.timeline.blocks.filter((block) => block.type !== 'BUFFER')).toEqual([]);
    expect(Object.keys(view.weekBlocks)).toHaveLength(7);
    for (const blocks of Object.values(view.weekBlocks)) {
      expect(blocks.filter((block) => block.layer !== 'recovery')).toEqual([]);
    }
    expect(view.unscheduledTasks).toEqual([]);
  });

  it('renders recurring commitments with zero tasks', () => {
    const view = viewFor(scheduleInput({ recurringAnchors: [gym] }), CURRENT_WEEK);
    expect(fixedTitles(view.weekBlocks, MON)).toEqual(['Gym']);
    expect(fixedTitles(view.weekBlocks, WED)).toEqual(['Gym']);
    expect(fixedTitles(view.weekBlocks, FRI)).toEqual(['Gym']);
  });

  it('renders one-off commitments with zero tasks', () => {
    const today = {
      ...exam,
      id: 'dentist',
      title: 'Dentist',
      start: new Date(2026, 7, 6, 11, 0).toISOString(),
      end: new Date(2026, 7, 6, 12, 0).toISOString(),
    };
    const view = viewFor(scheduleInput({ oneOffEvents: [today] }), CURRENT_WEEK);
    expect(fixedTitles(view.weekBlocks, THU)).toEqual(['Dentist']);
  });

  it('does not duplicate commitments when the first task is added', () => {
    const before = viewFor(scheduleInput({ recurringAnchors: [gym], oneOffEvents: [exam] }), NEXT_WEEK);
    const after = viewFor(scheduleInput({
      recurringAnchors: [gym],
      oneOffEvents: [exam],
      tasks: [{ id: 'first', title: 'First task', estimatedDuration: 45, priority: 3 }],
    }), NEXT_WEEK);

    const fixedIds = (view) => Object.values(view.weekBlocks).flat()
      .filter((block) => block.layer === 'fixed')
      .map((block) => block.id)
      .sort();
    expect(fixedIds(after)).toEqual(fixedIds(before));
    expect(new Set(fixedIds(after)).size).toBe(fixedIds(after).length);
  });
});
