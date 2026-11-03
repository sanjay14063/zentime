import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StreakDetails, StreakFlame } from './StreakDetailsDialog';
import { streakTone } from '../services/streakCopy';
import { computeStreak, selectStreakActivity } from '../services/streaks';
import { buildMilestoneView } from '../services/streakMilestones';

const row = (id, dateKey, extra = {}) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return {
    sessionId: id,
    phase: 'focus',
    status: 'completed',
    elapsedMs: 25 * 60_000,
    completedAt: new Date(y, m - 1, d, 10).toISOString(),
    localDateKey: dateKey,
    ...extra,
  };
};

function setup(records, todayKey) {
  const activity = selectStreakActivity(records);
  const streak = computeStreak({ activityDates: activity.dates, todayKey });
  return { activity, streak };
}

describe('StreakFlame', () => {
  it('renders an accessible count with an icon, not an emoji', () => {
    const { streak } = setup([row('a', '2026-10-11'), row('b', '2026-10-12')], '2026-10-12');
    const html = renderToStaticMarkup(<StreakFlame streak={streak} onClick={() => {}} />);
    expect(html).toContain('<button');
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-label="Focus streak: 2 days, focused today. Open streak details"');
    expect(html).toContain('streak-flame--active');
    expect(html).toContain('<svg');
    expect(html).toMatch(/>2<\/span>/);
    expect(html).not.toMatch(/\u{1F525}/u);
  });

  it('dims the flame when the streak is at risk or gone', () => {
    expect(streakTone('active')).toBe('active');
    expect(streakTone('at_risk')).toBe('risk');
    expect(streakTone('preserved')).toBe('risk');
    expect(streakTone('broken')).toBe('inactive');
    expect(streakTone('none')).toBe('inactive');
    const { streak } = setup([], '2026-10-12');
    const html = renderToStaticMarkup(<StreakFlame streak={streak} onClick={() => {}} />);
    expect(html).toContain('streak-flame--inactive');
    expect(html).toContain('aria-label="No active focus streak. Open streak details"');
  });
});

describe('StreakDetails', () => {
  const render = (records, todayKey, monthKey = null) => {
    const { activity, streak } = setup(records, todayKey);
    return renderToStaticMarkup(
      <StreakDetails streak={streak} activity={activity} monthKey={monthKey} onMonthChange={() => {}} />,
    );
  };

  it('explains a pending grace day and the automatic policy', () => {
    const html = render([row('a', '2026-10-09'), row('b', '2026-10-10')], '2026-10-12');
    expect(html).toContain('2 days');
    expect(html).toContain('You missed yesterday');
    expect(html).toContain('keeping your 2-day streak');
    expect(html).toContain('Your grace day is holding yesterday open.');
    expect(html).toContain('Grace days are automatic');
    expect(html).toContain('one grace day every 7 days');
    expect(html).toContain('streak-day--grace-pending');
  });

  it('renders the current month with today, legend and accessible day descriptions', () => {
    const html = render([row('a', '2026-10-01'), row('b', '2026-10-03')], '2026-10-12');
    expect(html).toContain('October 2026');
    expect(html).toContain('aria-current="date"');
    expect(html).toContain('Monday, October 12, 2026: today, no focus session yet');
    expect(html).toContain('Friday, October 2, 2026: grace day, streak preserved');
    expect(html).toContain('streak-day--focus');
    expect(html).toContain('streak-day--grace');
    expect(html).toContain('Calendar legend');
    expect(html).toContain('disabled="" aria-label="Next month, November 2026"');
    expect(html).toContain('disabled="" aria-label="Previous month, September 2026"');
    expect(html).toContain('Your 2-day streak ended.');
    expect(html).toContain('Focus streak calendar for October 2026: 2 focus days, 1 grace day<');
  });

  it('limits navigation to months with history and clamps out-of-range months', () => {
    const html = render([row('a', '2026-10-12')], '2026-10-12', '2025-01');
    expect(html).toContain('October 2026');
    expect(html).toContain('disabled="" aria-label="Previous month, September 2026"');
  });

  it('shows an earlier month when navigated there', () => {
    const html = render([row('a', '2025-12-31'), row('b', '2026-10-12')], '2026-10-12', '2025-12');
    expect(html).toContain('December 2025');
    expect(html).not.toContain('disabled="" aria-label="Next month, January 2026"');
    expect(html).toContain('Wednesday, December 31, 2025: 1 focus session, 25 minutes');
  });

  it('notes estimated dates only when legacy rows lack a local date', () => {
    expect(render([row('a', '2026-10-12')], '2026-10-12')).not.toContain('estimated');
    const legacy = { sessionType: 'focus', duration: 25, completed: true, createdAt: new Date(2026, 9, 12, 9).toISOString() };
    expect(render([legacy], '2026-10-12')).toContain('device&#x27;s current time zone');
  });
});

describe('streak milestones in the details view', () => {
  const days = (start, count) => Array.from({ length: count }, (_, i) => {
    const d = new Date(2026, 9, start + i);
    return `2026-10-${String(d.getDate()).padStart(2, '0')}`;
  });

  const renderWith = (records, todayKey, extra = {}) => {
    const { activity, streak } = setup(records, todayKey);
    const milestones = buildMilestoneView({ streak, earned: extra.earned ?? {} });
    return renderToStaticMarkup(
      <StreakDetails
        streak={streak}
        activity={activity}
        milestones={milestones}
        accent={extra.accent ?? 'classic'}
        onAccentChange={() => {}}
        monthKey={null}
        onMonthChange={() => {}}
      />,
    );
  };

  it('shows locked milestones and the first goal for a new user', () => {
    const html = renderWith([], '2026-10-12');
    expect(html).toContain('Kindled, 3 days (3 to go)');
    expect(html).toContain('Locked. </span>3 more focus days to go');
    expect(html).toContain('Locked. </span>100 more focus days to go');
    expect(html).toContain('Your first milestone is a 3-day streak.');
    expect(html.match(/streak-badge--locked/g)).toHaveLength(6);
  });

  it('shows earned badges, history with grace days distinguished, and next milestone', () => {
    const records = ['2026-10-01', '2026-10-02', '2026-10-04', ...days(5, 4)].map((d, i) => row(`s${i}`, d));
    const html = renderWith(records, '2026-10-08');
    expect(html).toContain('Earned. </span>Earned Oct 4, 2026');
    expect(html).toContain('Earned. </span>Earned Oct 8, 2026');
    expect(html).toContain('Kindled: 3-day streak');
    expect(html).toContain('Oct 4, 2026 · 3 focus days, kept unbroken by 1 grace day');
    expect(html).toContain('Oct 8, 2026 · 7 focus days, kept unbroken by 1 grace day');
    expect(html).toContain('Fortnight, 14 days (7 to go)');
    expect(html).toContain('Saturday, October 3, 2026: grace day, streak preserved');
    expect(html.match(/streak-badge--earned/g)).toHaveLength(2);
  });

  it('offers unlocked flame accents and keeps locked ones disabled', () => {
    const records = days(1, 3).map((d, i) => row(`s${i}`, d));
    const html = renderWith(records, '2026-10-03', { accent: 'twilight' });
    const input = (value) => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))[0];
    expect(input('twilight')).toContain('checked=""');
    expect(input('twilight')).not.toContain('disabled');
    expect(input('tide')).toContain('disabled=""');
    expect(html).toContain('aria-label="Tide, unlocks at a 7-day streak"');
    expect(html).toContain('streak-details__hero--active streak-accent--twilight');
  });

  it('applies the chosen accent to the header flame', () => {
    const { streak } = setup([row('a', '2026-10-12')], '2026-10-12');
    const html = renderToStaticMarkup(<StreakFlame streak={streak} accent="tide" onClick={() => {}} />);
    expect(html).toContain('streak-flame--active streak-accent--tide');
  });
});
