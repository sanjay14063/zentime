import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useExecution } from '../contexts/ExecutionContext';
import { useLocalDateKey } from './useLocalDateKey';
import { computeStreak, selectStreakActivity } from '../services/streaks';
import {
  buildMilestoneView,
  reachedMilestones,
  resolveFlameAccent,
  unrecordedMilestones,
} from '../services/streakMilestones';
import {
  persistFlameAccent,
  persistGraceDates,
  readEarnedMilestones,
  readFlameAccent,
  readGraceLedger,
  recordMilestones,
} from '../services/streakPreferences';

const EMPTY_PREFS = {
  uid: null,
  ledger: [],
  earned: {},
  accent: null,
  loaded: false,
  fromCache: true,
};

/**
 * Focus streak for the signed-in user, derived from the session history already loaded by
 * the execution context plus the streak state in `user_preferences`. Grace days and
 * milestones are written only from server-confirmed snapshots of both sources, so a tab with
 * a stale cache cannot spend an allowance or record a milestone early.
 *
 * @param {{ onMilestonesRecorded?: (milestones: Array<{ days: number, reachedOn: string, graceDays: number }>) => void }} [options]
 *   Called with the milestones this tab recorded; never called for ones another tab recorded.
 */
export function useStreak({ onMilestonesRecorded } = {}) {
  const { currentUser, sessionHistory } = useExecution();
  const uid = currentUser?.uid ?? null;
  const todayKey = useLocalDateKey();
  const [prefs, setPrefs] = useState(EMPTY_PREFS);

  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(
      doc(db, 'user_preferences', uid),
      (snapshot) => {
        const data = snapshot.data();
        setPrefs({
          uid,
          ledger: readGraceLedger(data),
          earned: readEarnedMilestones(data),
          accent: readFlameAccent(data),
          loaded: true,
          fromCache: snapshot.metadata.fromCache,
        });
      },
      (error) => {
        console.error('Streak preferences listener failed:', error);
      },
    );
  }, [uid]);

  const userPrefs = prefs.uid === uid ? prefs : EMPTY_PREFS;
  const sessions = sessionHistory?.sessions;
  const activity = useMemo(() => selectStreakActivity(sessions ?? []), [sessions]);
  const { ledger, earned } = userPrefs;
  const streak = useMemo(
    () => computeStreak({ activityDates: activity.dates, graceLedger: ledger, todayKey }),
    [activity, ledger, todayKey],
  );
  const milestones = useMemo(() => buildMilestoneView({ streak, earned }), [streak, earned]);
  const accent = resolveFlameAccent(userPrefs.accent, milestones);

  const canPersist = Boolean(uid)
    && sessionHistory?.loaded && !sessionHistory.fromCache
    && userPrefs.loaded && !userPrefs.fromCache;

  const persistedRef = useRef('');
  const pendingGrace = streak.graceToPersist.join(',');
  useEffect(() => {
    if (!canPersist || !pendingGrace) return;
    const key = `${uid}:${pendingGrace}`;
    if (persistedRef.current === key) return;
    persistedRef.current = key;
    persistGraceDates(uid, pendingGrace.split(',')).catch((error) => {
      persistedRef.current = '';
      console.error('Failed to record grace day:', error);
    });
  }, [canPersist, pendingGrace, uid]);

  const toRecord = useMemo(
    () => unrecordedMilestones(reachedMilestones(streak), earned),
    [streak, earned],
  );
  const toRecordRef = useRef(toRecord);
  const onRecordedRef = useRef(onMilestonesRecorded);
  useEffect(() => {
    toRecordRef.current = toRecord;
    onRecordedRef.current = onMilestonesRecorded;
  });

  const recordingRef = useRef('');
  const pendingMilestones = toRecord.map((m) => `${m.days}@${m.reachedOn}`).join(',');
  useEffect(() => {
    if (!canPersist || !pendingMilestones) return;
    const key = `${uid}:${pendingMilestones}`;
    if (recordingRef.current === key) return;
    recordingRef.current = key;
    recordMilestones(uid, toRecordRef.current)
      .then((recorded) => {
        if (recorded.length > 0) onRecordedRef.current?.(recorded);
      })
      .catch((error) => {
        recordingRef.current = '';
        console.error('Failed to record streak milestone:', error);
      });
  }, [canPersist, pendingMilestones, uid]);

  const setAccent = useCallback((next) => {
    persistFlameAccent(uid, next).catch((error) => {
      console.error('Failed to save flame accent:', error);
    });
  }, [uid]);

  return {
    ready: Boolean(uid && sessionHistory?.loaded),
    activity,
    streak,
    milestones,
    accent,
    setAccent,
  };
}
