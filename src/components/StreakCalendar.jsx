import React from 'react';
import { HiChevronLeft, HiChevronRight } from 'react-icons/hi';
import { STREAK_DAY_STATE } from '../services/streaks';

const WEEKDAY_NAMES = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const LEGEND = [
  { state: STREAK_DAY_STATE.FOCUS, label: 'Focus day' },
  { state: STREAK_DAY_STATE.GRACE, label: 'Grace day' },
  { state: STREAK_DAY_STATE.INACTIVE, label: 'No focus' },
];

/**
 * Month view of streak activity.
 *
 * @param {{
 *   month: ReturnType<typeof import('../services/streaks').buildStreakMonth>,
 *   previousLabel: string,
 *   nextLabel: string,
 *   canGoPrevious: boolean,
 *   canGoNext: boolean,
 *   onPrevious: () => void,
 *   onNext: () => void,
 * }} props
 */
export default function StreakCalendar({
  month,
  previousLabel,
  nextLabel,
  canGoPrevious,
  canGoNext,
  onPrevious,
  onNext,
}) {
  return (
    <section className="streak-calendar" aria-labelledby="streak-calendar-title">
      <div className="streak-calendar__nav">
        <button
          type="button"
          className="btn-icon"
          onClick={onPrevious}
          disabled={!canGoPrevious}
          aria-label={`Previous month, ${previousLabel}`}
        >
          <HiChevronLeft aria-hidden="true" />
        </button>
        <h3 id="streak-calendar-title" className="streak-calendar__title" aria-live="polite">
          {month.label}
        </h3>
        <button
          type="button"
          className="btn-icon"
          onClick={onNext}
          disabled={!canGoNext}
          aria-label={`Next month, ${nextLabel}`}
        >
          <HiChevronRight aria-hidden="true" />
        </button>
      </div>

      <table className="streak-calendar__grid">
        <caption className="streak-sr-only">
          {`Focus streak calendar for ${month.label}: ${plural(month.focusDays, 'focus day')}, ${plural(month.graceDays, 'grace day')}`}
        </caption>
        <thead>
          <tr>
            {month.weekdays.map((weekday) => (
              <th key={weekday} scope="col" abbr={WEEKDAY_NAMES[weekday]}>
                <span aria-hidden="true">{weekday.charAt(0)}</span>
                <span className="streak-sr-only">{WEEKDAY_NAMES[weekday]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {month.weeks.map((week) => (
            <tr key={week.find(Boolean)?.dateKey}>
              {week.map((cell, index) => (cell ? (
                <td key={cell.dateKey} aria-current={cell.isToday ? 'date' : undefined}>
                  <span
                    className={`streak-day streak-day--${cell.state}${cell.isToday ? ' streak-day--today' : ''}`}
                    title={cell.label}
                    aria-hidden="true"
                  >
                    {cell.day}
                  </span>
                  <span className="streak-sr-only">{cell.label}</span>
                </td>
              ) : (
                <td key={`blank-${index}`} className="streak-calendar__blank" />
              )))}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="streak-legend" aria-label="Calendar legend">
        {LEGEND.map((item) => (
          <li key={item.state} className="streak-legend__item">
            <span className={`streak-legend__swatch streak-day--${item.state}`} aria-hidden="true" />
            {item.label}
          </li>
        ))}
        <li className="streak-legend__item">
          <span className="streak-legend__swatch streak-day--today" aria-hidden="true" />
          Today
        </li>
      </ul>
    </section>
  );
}
