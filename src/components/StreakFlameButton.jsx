import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStreak } from '../hooks/useStreak';
import { useToast } from '../contexts/ToastContext';
import { usePomodoro } from '../contexts/PomodoroContext';
import { milestoneAnnouncement, milestonesToAnnounce } from '../services/streakMilestones';
import StreakDetailsDialog, { StreakFlame } from './StreakDetailsDialog';

export default function StreakFlameButton() {
  const { show } = useToast();
  const { isRunning } = usePomodoro();
  const announceQueueRef = useRef([]);
  const [announceVersion, setAnnounceVersion] = useState(0);
  const onMilestonesRecorded = useCallback((recorded) => {
    announceQueueRef.current = [...announceQueueRef.current, ...recorded];
    setAnnounceVersion((version) => version + 1);
  }, []);

  const { ready, streak, activity, milestones, accent, setAccent } = useStreak({ onMilestonesRecorded });
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const todayKey = streak.todayKey;

  useEffect(() => {
    if (isRunning || announceQueueRef.current.length === 0) return;
    const message = milestoneAnnouncement(milestonesToAnnounce(announceQueueRef.current, todayKey));
    announceQueueRef.current = [];
    if (message) show(message, { type: 'success', duration: 6000, sound: false });
  }, [announceVersion, isRunning, todayKey, show]);

  if (!ready) return null;

  return (
    <>
      <StreakFlame ref={buttonRef} streak={streak} accent={accent} onClick={() => setOpen(true)} />
      <StreakDetailsDialog
        open={open}
        streak={streak}
        activity={activity}
        milestones={milestones}
        accent={accent}
        onAccentChange={setAccent}
        onClose={() => {
          setOpen(false);
          buttonRef.current?.focus();
        }}
      />
    </>
  );
}
