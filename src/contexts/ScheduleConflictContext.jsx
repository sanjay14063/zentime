import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from './AuthContext';
import { useExecution } from './ExecutionContext';
import { useToast } from './ToastContext';
import {
  SCHEDULE_CONFLICT_RESOLUTION,
  SCHEDULE_CONFLICTS_FIELD,
  applyKeepCalendarResolution,
  fromConstraintConflict,
  markConflictResolved,
  markDecideLater,
  mergeScheduleConflicts,
  newlyDetectedIds,
  persistCommitmentOccurrence,
  persistScheduleConflicts,
  skipCommitmentOccurrence,
  shouldSurfaceLaunchRecovery,
  unresolvedConflictAttentionLabel,
  unresolvedConflicts,
  validateChosenCommitmentTime,
} from '../services/scheduleConflicts';
import { enrichConflictAnalysis } from '../services/timetableConflicts';

const ScheduleConflictContext = createContext(null);

export const useScheduleConflicts = () => {
  const context = useContext(ScheduleConflictContext);
  if (!context) {
    throw new Error('useScheduleConflicts must be used within ScheduleConflictProvider');
  }
  return context;
};

export const ScheduleConflictProvider = ({ children }) => {
  const { user } = useAuth();
  const { show: showToast } = useToast();
  const {
    executionSchedule,
    weekBlocks,
    weekStart,
    userBlocks,
    recurringAnchors,
    applyLocalCommitmentUpdate,
  } = useExecution();

  const [conflicts, setConflicts] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [queue, setQueue] = useState([]);
  const [view, setView] = useState(null);
  const [chooserError, setChooserError] = useState(null);
  const [pendingPlacement, setPendingPlacement] = useState(null);
  const [commitmentAnalysis, setCommitmentAnalysis] = useState(null);
  const [resolvedNestedIds, setResolvedNestedIds] = useState([]);
  const persistLockRef = useRef('');
  const previousMapRef = useRef({});
  const recoveryShownRef = useRef(false);
  const snoozeLaunchRecoveryRef = useRef(false);

  const unresolved = useMemo(() => unresolvedConflicts(conflicts), [conflicts]);
  const executionWindowsByDay = executionSchedule?.result?.context?.executionWindowsByDay ?? null;
  const constraintConflicts = executionSchedule?.result?.constraintConflicts ?? null;

  useEffect(() => {
    setConflicts({});
    setLoaded(false);
    setQueue([]);
    setView(null);
    setChooserError(null);
    setPendingPlacement(null);
    setCommitmentAnalysis(null);
    setResolvedNestedIds([]);
    previousMapRef.current = {};
    persistLockRef.current = '';
    recoveryShownRef.current = false;
    snoozeLaunchRecoveryRef.current = false;
    if (!user?.uid) return undefined;

    return onSnapshot(doc(db, 'user_preferences', user.uid), (snapshot) => {
      const stored = snapshot.exists()
        ? (snapshot.data()?.[SCHEDULE_CONFLICTS_FIELD] ?? {})
        : {};
      setConflicts(stored);
      previousMapRef.current = stored;
      setLoaded(true);
    });
  }, [user?.uid]);

  const writeConflicts = useCallback(async (next) => {
    if (!user?.uid) return;
    const signature = JSON.stringify(next);
    if (signature === persistLockRef.current) return;
    persistLockRef.current = signature;
    setConflicts(next);
    previousMapRef.current = next;
    await persistScheduleConflicts(user.uid, next);
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || !loaded || !constraintConflicts) return undefined;

    const current = previousMapRef.current ?? {};
    const detected = constraintConflicts
      .map((item) => fromConstraintConflict(item))
      .filter(Boolean);
    const next = mergeScheduleConflicts(current, detected);
    if (JSON.stringify(next) === JSON.stringify(current)) return undefined;

    const newIds = newlyDetectedIds(current, next);
    writeConflicts(next).then(() => {
      if (newIds.length > 0) {
        recoveryShownRef.current = true;
        setQueue(newIds);
        setView('resolver');
      }
    }).catch((error) => {
      console.error('Failed to persist scheduling conflicts:', error);
    });
    return undefined;
  }, [constraintConflicts, loaded, user?.uid, writeConflicts]);

  useEffect(() => {
    if (!user?.uid) return;
    if (!shouldSurfaceLaunchRecovery({
      loaded,
      unresolvedCount: unresolved.length,
      alreadySurfaced: recoveryShownRef.current,
      snoozedThisVisit: snoozeLaunchRecoveryRef.current,
    })) return;
    recoveryShownRef.current = true;
    setView('recovery');
  }, [loaded, unresolved.length, user?.uid]);

  const openList = useCallback(() => {
    setView('list');
  }, []);

  const openResolver = useCallback((ids = unresolved.map((item) => item.id)) => {
    const nextIds = ids.filter((id) => conflicts[id]?.status === 'unresolved');
    setQueue(nextIds);
    setView(nextIds.length ? 'resolver' : 'list');
  }, [conflicts, unresolved]);

  const closeView = useCallback(() => {
    setView(null);
    setQueue([]);
  }, []);

  const remindLater = useCallback(() => {
    snoozeLaunchRecoveryRef.current = true;
    closeView();
  }, [closeView]);

  const resolveNow = useCallback(() => {
    openResolver(unresolved.map((item) => item.id));
  }, [openResolver, unresolved]);

  const advanceQueue = useCallback((remainingConflicts) => {
    setQueue((current) => {
      const [, ...rest] = current;
      const stillOpen = rest.filter((id) => remainingConflicts[id]?.status === 'unresolved');
      if (stillOpen.length === 0) {
        setView(null);
        return [];
      }
      setView('resolver');
      return stillOpen;
    });
  }, []);

  const decideLater = useCallback(async (conflictId) => {
    const next = markDecideLater(conflicts, conflictId);
    await writeConflicts(next);
    advanceQueue(next);
  }, [advanceQueue, conflicts, writeConflicts]);

  const keepCommitment = useCallback(async (conflictId) => {
    const next = markConflictResolved(
      conflicts,
      conflictId,
      SCHEDULE_CONFLICT_RESOLUTION.KEEP_COMMITMENT,
    );
    await writeConflicts(next);
    advanceQueue(next);
  }, [advanceQueue, conflicts, writeConflicts]);

  const keepCalendar = useCallback(async (conflictId) => {
    const conflict = conflicts[conflictId];
    if (!conflict) return;
    try {
      const patch = await applyKeepCalendarResolution({
        conflict,
        userBlocks,
        recurringAnchors,
        weekBlocks,
        weekStart,
        executionWindowsByDay,
      });
      applyLocalCommitmentUpdate?.(patch);
      const next = markConflictResolved(
        conflicts,
        conflictId,
        SCHEDULE_CONFLICT_RESOLUTION.KEEP_CALENDAR,
      );
      await writeConflicts(next);
      advanceQueue(next);
      showToast('ZenTime commitment rescheduled. The calendar event was not changed.', {
        type: 'success',
        sound: false,
      });
    } catch (error) {
      console.error('Failed to keep calendar event fixed:', error);
      showToast(error.message || 'Could not reschedule the ZenTime commitment.', {
        type: 'error',
        sound: false,
      });
    }
  }, [
    advanceQueue,
    applyLocalCommitmentUpdate,
    conflicts,
    executionWindowsByDay,
    recurringAnchors,
    showToast,
    userBlocks,
    weekBlocks,
    weekStart,
    writeConflicts,
  ]);

  const openChooser = useCallback(() => {
    setChooserError(null);
    setCommitmentAnalysis(null);
    setPendingPlacement(null);
    setResolvedNestedIds([]);
    setView('chooser');
  }, []);

  const closeChooser = useCallback(() => {
    setChooserError(null);
    setCommitmentAnalysis(null);
    setPendingPlacement(null);
    setResolvedNestedIds([]);
    setView('resolver');
  }, []);

  const finishChosenMove = useCallback(async (conflictId, patch) => {
    applyLocalCommitmentUpdate?.(patch);
    const next = markConflictResolved(
      conflicts,
      conflictId,
      SCHEDULE_CONFLICT_RESOLUTION.CHOOSE_TIME,
    );
    await writeConflicts(next);
    setChooserError(null);
    setCommitmentAnalysis(null);
    setPendingPlacement(null);
    setResolvedNestedIds([]);
    advanceQueue(next);
  }, [advanceQueue, applyLocalCommitmentUpdate, conflicts, writeConflicts]);

  const confirmChosenTime = useCallback(async (conflictId, dateKey, startMinutes, extraExcludeIds = []) => {
    const conflict = conflicts[conflictId];
    if (!conflict) return { status: 'missing' };

    const check = validateChosenCommitmentTime({
      conflict,
      dateKey,
      startMinutes,
      weekBlocks,
      recurringAnchors,
      userBlocks,
      excludeIds: [...resolvedNestedIds, ...extraExcludeIds],
    });

    if (!check.ok && check.reason === 'calendar') {
      setPendingPlacement(check.placement);
      setChooserError(
        `That time overlaps ${check.analysis.conflicts[0]?.title || 'a calendar event'}. ZenTime can’t change events in your calendar. Pick another time, or keep your commitment and leave the calendar event as it is.`,
      );
      setView('chooser');
      return { status: 'calendar' };
    }

    if (!check.ok && check.reason === 'commitment') {
      const proposal = check.analysis.proposal;
      setPendingPlacement(check.placement);
      setChooserError(null);
      setResolvedNestedIds([]);
      setCommitmentAnalysis(enrichConflictAnalysis(check.analysis, proposal, {
        weekBlocks,
        recurringAnchors,
        userBlocks,
        executionWindowsByDay,
        weekStart,
        excludeIds: new Set([
          String(conflict.commitmentId || ''),
          String(conflict.externalEventId || ''),
        ].filter(Boolean)),
      }));
      setView('commitment-conflict');
      return { status: 'commitment' };
    }

    if (!check.ok) {
      setChooserError('That time isn’t valid.');
      setView('chooser');
      return { status: 'invalid' };
    }

    try {
      const patch = await persistCommitmentOccurrence({
        commitmentId: conflict.commitmentId,
        dateKey: check.placement.dateKey,
        slot: {
          startMinutes: check.placement.startMinutes,
          endMinutes: check.placement.endMinutes,
        },
        userBlocks,
        recurringAnchors,
      });
      await finishChosenMove(conflictId, patch);
      showToast('Commitment moved. Tasks will be rearranged around it.', {
        type: 'success',
        sound: false,
      });
      return { status: 'saved' };
    } catch (error) {
      console.error('Failed to save chosen commitment time:', error);
      showToast(error.message || 'Could not save the new time.', { type: 'error', sound: false });
      return { status: 'error' };
    }
  }, [
    conflicts,
    executionWindowsByDay,
    finishChosenMove,
    recurringAnchors,
    resolvedNestedIds,
    showToast,
    userBlocks,
    weekBlocks,
    weekStart,
  ]);

  const skipOverlappingCommitment = useCallback(async (item) => {
    const conflictId = queue[0];
    if (!pendingPlacement || !conflictId) return;
    try {
      const patch = await skipCommitmentOccurrence({
        id: item.anchorId || item.commitmentId || item.id,
        dateKey: pendingPlacement.dateKey,
        recurringAnchors,
        userBlocks,
      });
      applyLocalCommitmentUpdate?.(patch);
      const nextIds = [...resolvedNestedIds, item.id];
      setResolvedNestedIds(nextIds);
      const remaining = (commitmentAnalysis?.conflicts ?? []).filter((row) => !nextIds.includes(row.id));
      if (remaining.length === 0) {
        await confirmChosenTime(
          conflictId,
          pendingPlacement.dateKey,
          pendingPlacement.startMinutes,
          nextIds,
        );
      }
    } catch (error) {
      showToast(error.message || 'Could not skip that commitment.', { type: 'error', sound: false });
    }
  }, [
    applyLocalCommitmentUpdate,
    commitmentAnalysis,
    confirmChosenTime,
    pendingPlacement,
    queue,
    recurringAnchors,
    resolvedNestedIds,
    showToast,
    userBlocks,
  ]);

  const shiftOverlappingCommitment = useCallback(async (item, proposal) => {
    const conflictId = queue[0];
    if (!pendingPlacement || !conflictId || !proposal) return;
    try {
      const patch = await persistCommitmentOccurrence({
        commitmentId: item.anchorId || item.commitmentId || item.id,
        dateKey: pendingPlacement.dateKey,
        slot: { startMinutes: proposal.startMinutes, endMinutes: proposal.endMinutes },
        userBlocks,
        recurringAnchors,
      });
      applyLocalCommitmentUpdate?.(patch);
      const nextIds = [...resolvedNestedIds, item.id];
      setResolvedNestedIds(nextIds);
      const remaining = (commitmentAnalysis?.conflicts ?? []).filter((row) => !nextIds.includes(row.id));
      if (remaining.length === 0) {
        await confirmChosenTime(
          conflictId,
          pendingPlacement.dateKey,
          pendingPlacement.startMinutes,
          nextIds,
        );
      }
    } catch (error) {
      showToast(error.message || 'Could not move that commitment.', { type: 'error', sound: false });
    }
  }, [
    applyLocalCommitmentUpdate,
    commitmentAnalysis,
    confirmChosenTime,
    pendingPlacement,
    queue,
    recurringAnchors,
    resolvedNestedIds,
    showToast,
    userBlocks,
  ]);

  const activeConflict = conflicts[queue[0]] ?? null;

  const value = useMemo(() => ({
    conflicts,
    unresolved,
    unresolvedCount: unresolved.length,
    attentionLabel: unresolvedConflictAttentionLabel(unresolved.length),
    view,
    activeConflict,
    queueIndex: queue.length ? 1 : 0,
    queueTotal: queue.length,
    openList,
    openResolver,
    closeView,
    remindLater,
    resolveNow,
    decideLater,
    keepCommitment,
    keepCalendar,
    loaded,
    openChooser,
    closeChooser,
    confirmChosenTime,
    chooserError,
    pendingPlacement,
    commitmentAnalysis,
    resolvedNestedIds,
    skipOverlappingCommitment,
    shiftOverlappingCommitment,
  }), [
    activeConflict,
    chooserError,
    closeChooser,
    closeView,
    commitmentAnalysis,
    conflicts,
    confirmChosenTime,
    decideLater,
    keepCalendar,
    keepCommitment,
    loaded,
    openChooser,
    openList,
    openResolver,
    pendingPlacement,
    queue.length,
    remindLater,
    resolveNow,
    resolvedNestedIds,
    shiftOverlappingCommitment,
    skipOverlappingCommitment,
    unresolved,
    view,
  ]);

  return (
    <ScheduleConflictContext.Provider value={value}>
      {children}
    </ScheduleConflictContext.Provider>
  );
};
