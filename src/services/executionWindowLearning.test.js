import { describe, expect, it } from 'vitest';
import {
  calculateExecutionWindowProfiles,
  executionPerformanceToQuality,
  MIN_EXECUTION_WINDOW_SAMPLES,
} from './executionWindowLearning.js';
import { historicalQualityFromExecutionProfiles } from '../execution/scheduling/slotQuality.js';

const localDate = (year, month, day, hour, minute = 0) =>
  new Date(year, month - 1, day, hour, minute).toISOString();

describe('executionWindowLearning', () => {
  it('builds profiles from task start/completion history', () => {
    const profiles = calculateExecutionWindowProfiles({
      userId: 'u1',
      tasks: [
        {
          id: 't1',
          last_started_at: localDate(2026, 8, 4, 10, 30),
          completed: true,
          estimatedDuration: 60,
          lastActualDuration: 55,
        },
        {
          id: 't2',
          last_started_at: localDate(2026, 8, 4, 10, 15),
          completed: true,
          estimatedDuration: 45,
          lastActualDuration: 50,
        },
        {
          id: 't3',
          last_started_at: localDate(2026, 8, 4, 11, 0),
          delayed_count: 1,
          completed: false,
          estimatedDuration: 30,
        },
        {
          id: 't4',
          last_started_at: localDate(2026, 8, 4, 9, 45),
          completed: true,
          estimatedDuration: 60,
          lastActualDuration: 58,
        },
        {
          id: 't5',
          last_started_at: localDate(2026, 8, 4, 9, 30),
          completed: true,
          estimatedDuration: 40,
          lastActualDuration: 42,
        },
      ],
    });

    const midMorning = profiles.find((profile) => profile.dayOfWeek === 'tuesday' && profile.startTime === '9:00');
    expect(midMorning).toBeTruthy();
    expect(midMorning?.sampleSize).toBeGreaterThanOrEqual(MIN_EXECUTION_WINDOW_SAMPLES);
    expect(midMorning?.completionRate).toBeGreaterThan(0.5);
    expect(executionPerformanceToQuality(midMorning)).toBeGreaterThan(50);
  });

  it('incorporates pomodoro session duration accuracy', () => {
    const profiles = calculateExecutionWindowProfiles({
      tasks: [{ id: 't1', estimatedDuration: 50 }],
      pomodoroSessions: Array.from({ length: 5 }, (_, index) => ({
        taskId: 't1',
        sessionType: 'focus',
        completed: true,
        createdAt: localDate(2026, 8, 5, 15, 10 + index),
        actualDurationMinutes: 48,
        duration: 48,
      })),
    });

    const afternoon = profiles.find((profile) => profile.dayOfWeek === 'wednesday' && profile.startTime === '14:00');
    expect(afternoon?.sampleSize).toBe(5);
    expect(afternoon?.durationAccuracy).toBeGreaterThan(0.8);
  });

  it('feeds execution profiles into slot quality when sample size is sufficient', () => {
    const profiles = calculateExecutionWindowProfiles({
      tasks: Array.from({ length: 6 }, (_, index) => ({
        id: `t${index}`,
        last_started_at: localDate(2026, 8, 4, 15, 10 + index),
        completed: index < 5,
        delayed_count: index === 5 ? 1 : 0,
        estimatedDuration: 60,
        lastActualDuration: 58,
      })),
    });

    const strongWindow = historicalQualityFromExecutionProfiles(
      { startMinutes: 900, endMinutes: 990 },
      '2026-08-04',
      profiles
    );
    const weakProfiles = calculateExecutionWindowProfiles({
      tasks: Array.from({ length: 6 }, (_, index) => ({
        id: `bad-${index}`,
        last_started_at: localDate(2026, 8, 4, 19, 10 + index),
        completed: false,
        delayed_count: 1,
        estimatedDuration: 60,
        lastActualDuration: 95,
      })),
    });
    const weakWindow = historicalQualityFromExecutionProfiles(
      { startMinutes: 1140, endMinutes: 1230 },
      '2026-08-04',
      weakProfiles
    );

    expect(strongWindow).toBeGreaterThan(weakWindow);
  });
});
