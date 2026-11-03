import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useToast } from '../contexts/ToastContext';
import { useExecution } from '../contexts/ExecutionContext';
import { SESSION_OUTCOME_EVENT } from '../contexts/PomodoroContext';
import {
  FOCUS_SESSION_PHASE,
  FOCUS_SESSION_STATUS,
  formatFocusClock,
  summarizeFocusSessions,
} from '../services/focusSessionRecord';

function formatOutcomeMessage(outcome, todaySummary) {
  const minutes = Math.max(0, Math.round((outcome.elapsedMs || 0) / 60000));
  const focused = formatFocusClock(minutes);
  const isFocus = (outcome.phase || outcome.sessionType) === FOCUS_SESSION_PHASE.FOCUS;

  if (!isFocus) {
    return outcome.phase === FOCUS_SESSION_PHASE.LONG_BREAK
      ? 'Long break complete'
      : 'Short break complete';
  }

  const sessions = todaySummary.completedToday;
  const todayTime = formatFocusClock(todaySummary.focusedMinutesToday);
  return [
    'Focus session complete',
    `${focused} focused`,
    `${sessions} focus session${sessions === 1 ? '' : 's'} today · ${todayTime} focused today`,
  ].join('\n');
}

export default function FocusSessionFeedbackHost() {
  const { show } = useToast();
  const location = useLocation();
  const { recentSessions } = useExecution();

  useEffect(() => {
    const onOutcome = (event) => {
      const outcome = event.detail;
      if (!outcome || outcome.outcome !== FOCUS_SESSION_STATUS.COMPLETED || outcome.skipped) return;

      const summary = summarizeFocusSessions(recentSessions, new Date(), outcome);

      const onPomodoro = String(location.pathname || '').startsWith('/pomodoro');
      show(formatOutcomeMessage(outcome, summary), {
        sound: false,
        duration: onPomodoro ? 2200 : 4200,
        type: 'success',
      });
    };
    window.addEventListener(SESSION_OUTCOME_EVENT, onOutcome);
    return () => window.removeEventListener(SESSION_OUTCOME_EVENT, onOutcome);
  }, [show, recentSessions, location.pathname]);

  return null;
}
