import React, { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { HiFire } from 'react-icons/hi';
import { ZenDialog } from './ZenDialog';
import StreakCalendar from './StreakCalendar';
import StreakMilestones from './StreakMilestones';
import { shiftMonthKey } from '../services/pomodoroAnalytics';
import { STREAK_POLICY, buildStreakMonth } from '../services/streaks';
import { DEFAULT_FLAME_ACCENT, STREAK_MILESTONES, buildMilestoneView } from '../services/streakMilestones';
import {
  graceStatusMessage,
  plural,
  streakFlameSummary,
  streakStatusMessage,
  streakTone,
} from '../services/streakCopy';
import './Streak.css';

function monthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return format(new Date(year, month - 1, 1), 'MMMM yyyy');
}

export const StreakFlame = forwardRef(function StreakFlame({ streak, accent = DEFAULT_FLAME_ACCENT, onClick }, ref) {
  const tone = streakTone(streak.status);
  const summary = streakFlameSummary(streak);
  return (
    <button
      ref={ref}
      type="button"
      data-coachmark="streak-flame"
      className={`streak-flame streak-flame--${tone} streak-accent--${accent}`}
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={`${summary}. Open streak details`}
      title={summary}
    >
      <HiFire className="streak-flame__icon" aria-hidden="true" />
      <span className="streak-flame__count" aria-hidden="true">{streak.currentStreak}</span>
    </button>
  );
});

export function StreakDetails({
  streak,
  activity,
  milestones,
  accent = DEFAULT_FLAME_ACCENT,
  onAccentChange,
  monthKey,
  onMonthChange,
}) {
  const currentMonthKey = streak.todayKey.slice(0, 7);
  const firstActivity = activity.dates[0];
  const earliestMonthKey = firstActivity && firstActivity.slice(0, 7) < currentMonthKey
    ? firstActivity.slice(0, 7)
    : currentMonthKey;
  const shownMonthKey = monthKey && monthKey >= earliestMonthKey && monthKey <= currentMonthKey
    ? monthKey
    : currentMonthKey;
  const month = useMemo(
    () => buildStreakMonth({ monthKey: shownMonthKey, todayKey: streak.todayKey, activity, streak }),
    [shownMonthKey, streak, activity],
  );
  const previousMonthKey = shiftMonthKey(shownMonthKey, -1);
  const nextMonthKey = shiftMonthKey(shownMonthKey, 1);
  const tone = streakTone(streak.status);
  const milestoneView = useMemo(
    () => milestones ?? buildMilestoneView({ streak }),
    [milestones, streak],
  );
  const next = STREAK_MILESTONES.find((m) => m.days === streak.nextMilestone);

  return (
    <div className="streak-details">
      <div className={`streak-details__hero streak-details__hero--${tone} streak-accent--${accent}`}>
        <HiFire className="streak-details__flame" aria-hidden="true" />
        <div>
          <p className="streak-details__count">{plural(streak.currentStreak, 'day')}</p>
          <p className="streak-details__status">{streakStatusMessage(streak)}</p>
        </div>
      </div>

      <dl className="streak-details__stats">
        <div>
          <dt>Longest streak</dt>
          <dd>{plural(streak.longestStreak, 'day')}</dd>
        </div>
        <div>
          <dt>Next milestone</dt>
          <dd>
            {next
              ? `${next.badge}, ${plural(next.days, 'day')} (${next.days - streak.currentStreak} to go)`
              : 'All milestones reached'}
          </dd>
        </div>
      </dl>

      <div className="streak-details__grace">
        <p className="streak-details__grace-status">{graceStatusMessage(streak)}</p>
        <p className="streak-details__note">
          {`Grace days are automatic. If you miss a single day, your streak continues once you focus the next day. You get one grace day every ${STREAK_POLICY.graceSpacingDays} days, unused ones don't build up, and grace days don't add to your count.`}
        </p>
      </div>

      <StreakCalendar
        month={month}
        previousLabel={monthLabel(previousMonthKey)}
        nextLabel={monthLabel(nextMonthKey)}
        canGoPrevious={shownMonthKey > earliestMonthKey}
        canGoNext={shownMonthKey < currentMonthKey}
        onPrevious={() => onMonthChange(previousMonthKey)}
        onNext={() => onMonthChange(nextMonthKey)}
      />

      <StreakMilestones milestones={milestoneView} accent={accent} onAccentChange={onAccentChange} />

      <p className="streak-details__note">
        {`A day counts when you complete a focus session of at least ${STREAK_POLICY.minFocusMinutes} minutes. Breaks and stopped sessions don't count.`}
        {activity.inferredDateCount > 0
          && ' Some older sessions were saved without a local date, so their day is estimated using this device\'s current time zone.'}
      </p>
    </div>
  );
}

export default function StreakDetailsDialog({
  open,
  onClose,
  streak,
  activity,
  milestones,
  accent,
  onAccentChange,
}) {
  const [monthKey, setMonthKey] = useState(null);
  const bodyRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => bodyRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const close = () => {
    setMonthKey(null);
    onClose();
  };

  return (
    <ZenDialog open={open} title="Focus streak" onClose={close} ariaLabelledBy="streak-dialog-title">
      <div ref={bodyRef} tabIndex={-1} className="streak-details__focus-target">
        <StreakDetails
          streak={streak}
          activity={activity}
          milestones={milestones}
          accent={accent}
          onAccentChange={onAccentChange}
          monthKey={monthKey}
          onMonthChange={setMonthKey}
        />
      </div>
    </ZenDialog>
  );
}
