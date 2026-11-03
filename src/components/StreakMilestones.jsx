import React from 'react';
import { format } from 'date-fns';
import { HiFire, HiLockClosed } from 'react-icons/hi';
import { FLAME_ACCENTS } from '../services/streakMilestones';
import { plural } from '../services/streakCopy';

function fullDate(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return format(new Date(year, month - 1, day), 'MMM d, yyyy');
}

function badgeStatus(milestone) {
  if (milestone.earned) return `Earned ${fullDate(milestone.reachedOn)}`;
  return `${plural(milestone.remaining, 'more focus day')} to go`;
}

/**
 * Badges, flame accents and milestone history for the streak details view.
 *
 * @param {{
 *   milestones: ReturnType<typeof import('../services/streakMilestones').buildMilestoneView>,
 *   accent: string,
 *   onAccentChange?: (accent: string) => void,
 * }} props
 */
export default function StreakMilestones({ milestones, accent, onAccentChange }) {
  const earnedDays = new Set(milestones.history.map((m) => m.days));

  return (
    <section className="streak-milestones" aria-labelledby="streak-milestones-title">
      <h3 id="streak-milestones-title" className="streak-section-title">Milestones</h3>
      <ul className="streak-badges">
        {milestones.milestones.map((milestone) => (
          <li
            key={milestone.days}
            className={`streak-badge streak-accent--${milestone.accent}${milestone.earned ? ' streak-badge--earned' : ' streak-badge--locked'}`}
          >
            {milestone.earned
              ? <HiFire className="streak-badge__icon" aria-hidden="true" />
              : <HiLockClosed className="streak-badge__icon" aria-hidden="true" />}
            <span className="streak-badge__name">{milestone.badge}</span>
            <span className="streak-badge__days">{`${milestone.days}-day streak`}</span>
            <span className="streak-badge__status">
              <span className="streak-sr-only">{milestone.earned ? 'Earned. ' : 'Locked. '}</span>
              {badgeStatus(milestone)}
            </span>
          </li>
        ))}
      </ul>

      <fieldset className="streak-accents">
        <legend className="streak-section-title">Flame accent</legend>
        <div className="streak-accents__options">
          {FLAME_ACCENTS.map((option) => {
            const unlocked = option.unlockedBy == null || earnedDays.has(option.unlockedBy);
            return (
              <label
                key={option.id}
                className={`streak-accent-option streak-accent--${option.id}${unlocked ? '' : ' streak-accent-option--locked'}`}
                title={unlocked ? option.label : `Unlocks at a ${option.unlockedBy}-day streak`}
              >
                <input
                  type="radio"
                  name="streak-flame-accent"
                  value={option.id}
                  checked={accent === option.id}
                  disabled={!unlocked || !onAccentChange}
                  aria-label={unlocked ? option.label : `${option.label}, unlocks at a ${option.unlockedBy}-day streak`}
                  onChange={() => onAccentChange?.(option.id)}
                />
                <HiFire className="streak-accent-option__icon" aria-hidden="true" />
                <span aria-hidden="true">{option.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div>
        <h3 className="streak-section-title">Milestone history</h3>
        {milestones.history.length === 0 ? (
          <p className="streak-details__note">Your first milestone is a 3-day streak.</p>
        ) : (
          <ol className="streak-history">
            {milestones.history.map((milestone) => (
              <li key={milestone.days} className={`streak-history__item streak-accent--${milestone.accent}`}>
                <span className="streak-history__title">
                  {`${milestone.badge}: ${milestone.days}-day streak`}
                </span>
                <span className="streak-history__meta">
                  {`${fullDate(milestone.reachedOn)} · ${plural(milestone.days, 'focus day')}${
                    milestone.graceDays > 0 ? `, kept unbroken by ${plural(milestone.graceDays, 'grace day')}` : ''
                  }`}
                </span>
                <span className="streak-history__message">{milestone.message}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
