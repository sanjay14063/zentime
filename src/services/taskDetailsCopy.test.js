import { describe, expect, it } from 'vitest';
import {
  formatScheduledTimeLabel,
  getSchedulingReasonBullets,
  getTaskDetailsSummary,
  humanizeSchedulingReason,
} from './taskDetailsCopy.js';

describe('taskDetailsCopy', () => {
  it('humanizes technical scheduling language', () => {
    expect(humanizeSchedulingReason('Protected in a long uninterrupted block for deep work.'))
      .toBe('You have enough uninterrupted time here to make meaningful progress.');
    expect(humanizeSchedulingReason('Limited free time this week'))
      .toBe('Busy week ahead');
    expect(humanizeSchedulingReason('Good fit for available focus time'))
      .toBe("Fits today's available time");
  });

  it('returns a single summary sentence', () => {
    const summary = getTaskDetailsSummary({
      summary: 'High priority · Morning focus window · Fits available 90-minute block',
      status: 'scheduled',
      schedulingReasons: [],
    });
    expect(summary.split(' · ').length).toBeLessThanOrEqual(1);
  });

  it('limits scheduling bullets to concise human reasons', () => {
    const bullets = getSchedulingReasonBullets({
      schedulingReasons: [
        'High priority',
        'High priority',
        'Scheduled today to keep the plan actionable',
        'Good fit for available focus time',
        'Finishes before Gym starts at 17:00',
        'Morning focus window',
        'Extra reason',
      ],
    });

    expect(bullets.length).toBeLessThanOrEqual(6);
    expect(bullets[0]).toBe('High priority');
    expect(bullets.some((b) => b.includes('17:00'))).toBe(false);
  });

  it('formats scheduled time with day label', () => {
    expect(formatScheduledTimeLabel('2026-08-05', 990, 1080, '2026-08-05'))
      .toBe('Today • 16:30–18:00');
  });
});
