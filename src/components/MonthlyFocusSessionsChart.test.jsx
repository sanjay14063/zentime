import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MonthlyFocusSessionsChart from './MonthlyFocusSessionsChart';
import { buildMonthlyFocusSessionCounts, buildPomodoroAnalytics } from '../services/pomodoroAnalytics';

const iso = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

const row = (id, completedAt, elapsedMinutes = 25) => ({
  sessionId: id,
  phase: 'focus',
  status: 'completed',
  elapsedMs: elapsedMinutes * 60_000,
  completedAt,
});

function render(entries, monthKey, overrides = {}) {
  const monthly = buildMonthlyFocusSessionCounts(entries, monthKey);
  return renderToStaticMarkup(
    <MonthlyFocusSessionsChart
      monthly={monthly}
      todayKey="2026-10-14"
      previousLabel="September 2026"
      nextLabel="November 2026"
      canGoPrevious
      canGoNext={false}
      onPrevious={() => {}}
      onNext={() => {}}
      {...overrides}
    />,
  );
}

describe('MonthlyFocusSessionsChart', () => {
  const { entries } = buildPomodoroAnalytics(
    [
      row('a', iso(2026, 10, 2)),
      row('b', iso(2026, 10, 2, 15)),
      row('b', iso(2026, 10, 2, 15)),
      { phase: 'short_break', status: 'completed', elapsedMs: 300_000, completedAt: iso(2026, 10, 3) },
      row('c', iso(2026, 10, 9), 50),
    ],
    new Date(2026, 9, 14, 12),
  );

  it('labels the chart as completed focus sessions per day with a text summary', () => {
    const html = render(entries, '2026-10');
    expect(html).toContain('Completed focus sessions per day');
    expect(html).toContain('3 completed focus sessions in October 2026. Busiest day October 2 with 2.');
  });

  it('renders one bar and one table row per calendar day, including zero days', () => {
    const html = render(entries, '2026-10');
    expect(html.match(/class="stats-month__col[ "]/g)).toHaveLength(31);
    expect(html.match(/<tr><th scope="row">/g)).toHaveLength(31);
    expect(html).toContain('<th scope="row">Fri, Oct 2</th><td>2</td><td>50m</td>');
    expect(html).toContain('<th scope="row">Sat, Oct 3</th><td>0</td><td>0m</td>');
    expect(html).toContain('<th scope="row">Fri, Oct 9</th><td>1</td><td>50m</td>');
  });

  it('exposes exact counts in each hover tooltip', () => {
    const html = render(entries, '2026-10');
    expect(html).toContain('<strong>Fri, Oct 2</strong>2 completed focus sessions · 50m');
    expect(html).toContain('<strong>Sat, Oct 3</strong>0 completed focus sessions');
  });

  it('names the neighbouring months on the navigation buttons and disables next at the current month', () => {
    const html = render(entries, '2026-10');
    expect(html).toContain('aria-label="Previous month, September 2026"');
    expect(html).toMatch(/disabled="" aria-label="Next month, November 2026"/);
  });

  it('describes an empty month without inventing data', () => {
    const html = render(entries, '2026-02', { todayKey: '2026-10-14' });
    expect(html).toContain('No completed focus sessions in February 2026.');
    expect(html.match(/class="stats-month__col[ "]/g)).toHaveLength(28);
  });
});
