import React from 'react';
import { format } from 'date-fns';
import { formatFocusClock } from '../services/focusSessionRecord';

const LABELED_DAYS = new Set([1, 5, 10, 15, 20, 25, 30]);

function dayDate(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function describeDay(day) {
  const sessions = `${day.count} completed focus session${day.count === 1 ? '' : 's'}`;
  return day.minutes > 0 ? `${sessions} · ${formatFocusClock(day.minutes)}` : sessions;
}

/**
 * Completed focus sessions per calendar day for one month.
 *
 * @param {{
 *   monthly: ReturnType<typeof import('../services/pomodoroAnalytics').buildMonthlyFocusSessionCounts>,
 *   todayKey: string,
 *   previousLabel: string,
 *   nextLabel: string,
 *   canGoPrevious: boolean,
 *   canGoNext: boolean,
 *   onPrevious: () => void,
 *   onNext: () => void,
 * }} props
 */
export default function MonthlyFocusSessionsChart({
  monthly,
  todayKey,
  previousLabel,
  nextLabel,
  canGoPrevious,
  canGoNext,
  onPrevious,
  onNext,
}) {
  const scaleMax = Math.max(1, monthly.maxCount);
  const busiest = monthly.days.reduce((best, day) => (day.count > best.count ? day : best), monthly.days[0]);
  const summary = monthly.totalSessions === 0
    ? `No completed focus sessions in ${monthly.label}.`
    : `${monthly.totalSessions} completed focus session${monthly.totalSessions === 1 ? '' : 's'} in ${monthly.label}. `
      + `Busiest day ${format(dayDate(busiest.dateKey), 'MMMM d')} with ${busiest.count}.`;

  return (
    <section className="stats-section" aria-labelledby="stats-month-title">
      <div className="stats-month__header" data-coachmark="stats-monthly">
        <div className="stats-month__heading">
          <h2 id="stats-month-title" className="stats-section__title">Completed focus sessions per day</h2>
          <p className="stats-section__desc stats-month__desc">
            {monthly.totalSessions} session{monthly.totalSessions === 1 ? '' : 's'}
            {monthly.totalMinutes > 0 ? ` · ${formatFocusClock(monthly.totalMinutes)} focused` : ''}
          </p>
        </div>
        <div className="stats-month__nav">
          <button
            type="button"
            className="stats-month__nav-btn"
            onClick={onPrevious}
            disabled={!canGoPrevious}
            aria-label={`Previous month, ${previousLabel}`}
          >
            ‹
          </button>
          <span className="stats-month__nav-label" aria-live="polite">{monthly.label}</span>
          <button
            type="button"
            className="stats-month__nav-btn"
            onClick={onNext}
            disabled={!canGoNext}
            aria-label={`Next month, ${nextLabel}`}
          >
            ›
          </button>
        </div>
      </div>

      <div className="stats-month__chart" role="img" aria-label={summary}>
        <div className="stats-month__axis" aria-hidden="true">
          <span>{scaleMax}</span>
          <span>{scaleMax > 1 ? Math.round(scaleMax / 2) : ''}</span>
          <span>0</span>
        </div>
        <div className="stats-month__bars">
          {monthly.days.map((day, index) => {
            const edge = index < 3 ? ' stats-month__col--start' : index > monthly.days.length - 4 ? ' stats-month__col--end' : '';
            const today = day.dateKey === todayKey ? ' stats-month__col--today' : '';
            return (
              <div
                key={day.dateKey}
                className={`stats-month__col${edge}${today}`}
                tabIndex={0}
                aria-label={`${format(dayDate(day.dateKey), 'EEEE, MMMM d')}: ${describeDay(day)}`}
              >
                <span className="stats-month__tip" aria-hidden="true">
                  <strong>{format(dayDate(day.dateKey), 'EEE, MMM d')}</strong>
                  {describeDay(day)}
                </span>
                <div className="stats-month__track">
                  <div
                    className={`stats-month__bar${day.count === 0 ? ' stats-month__bar--empty' : ''}`}
                    style={{
                      height: `${day.count === 0 ? 2 : Math.max(6, (day.count / scaleMax) * 100)}%`,
                      animationDelay: `${Math.min(index, 20) * 12}ms`,
                    }}
                  />
                </div>
                <span className="stats-month__day">
                  {LABELED_DAYS.has(day.day) || day.dateKey === todayKey ? day.day : ''}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <details className="stats-month__table">
        <summary>Daily counts for {monthly.label}</summary>
        <table aria-label={`Completed focus sessions per day, ${monthly.label}`}>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Sessions</th>
              <th scope="col">Focus time</th>
            </tr>
          </thead>
          <tbody>
            {monthly.days.map((day) => (
              <tr key={day.dateKey}>
                <th scope="row">{format(dayDate(day.dateKey), 'EEE, MMM d')}</th>
                <td>{day.count}</td>
                <td>{formatFocusClock(day.minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
