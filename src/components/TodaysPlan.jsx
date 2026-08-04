/**
 * Today's Plan — calm vertical timeline
 */

import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import {
  HiLink,
  HiPlay,
  HiRefresh,
} from 'react-icons/hi';
import FocusMode from './FocusMode';
import { minutesToTimeString } from '../services/normalization';
import { useAppState } from '../state/appState';
import { useToast } from '../contexts/ToastContext';
import { useTodaysPlanController } from '../state/useTodaysPlanController';
import './TodaysPlan.css';

const TodaysPlan = () => {
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [showFocusMode, setShowFocusMode] = useState(false);
  const { state, dispatch } = useAppState();
  const { show: showToast } = useToast();
  const {
    loading,
    planning,
    calendarActionLoading,
    calendarConnection,
    calendarMessage,
    planMessage,
    timetableWithCalendar,
    scheduleDiagnostics,
    scheduleWarnings,
    blockedTasks,
    unscheduledTasks = [],
    weeklyPlan,
    planDate,
    forecast,
    nextBestTask,
    currentEnergy,
    planDay,
    syncCalendar,
    startFromBlock,
    resolveTaskExecution,
  } = useTodaysPlanController();

  const nowMinutes = (new Date().getHours() * 60) + new Date().getMinutes();
  const displayDate = planDate ? new Date(`${planDate}T12:00:00`) : new Date();

  const blockedIds = useMemo(
    () => new Set(blockedTasks.map((t) => t.id)),
    [blockedTasks]
  );

  const timelineItems = useMemo(() => {
    return timetableWithCalendar
      .filter((block) => block.endMinutes > nowMinutes - 120 || block.type === 'scheduled')
      .sort((a, b) => a.startMinutes - b.startMinutes)
      .map((block) => {
        const taskId = block.taskId;
        const execStatus = taskId ? state.executionState[taskId]?.status : null;
        const isCompleted = execStatus === 'completed';
        const isTask = block.type === 'scheduled';
        const isActive = isTask && (
          state.currentTaskId === taskId ||
          (nowMinutes >= block.startMinutes && nowMinutes < block.endMinutes && !isCompleted)
        );
        const isCommitment = block.sourceType === 'commitment' || block.sourceType === 'calendar';

        let status = 'upcoming';
        if (isCompleted) status = 'completed';
        else if (isActive) status = 'active';
        else if (taskId && blockedIds.has(taskId)) status = 'blocked';

        return { block, status, isTask, isCommitment };
      });
  }, [timetableWithCalendar, state.executionState, state.currentTaskId, nowMinutes, blockedIds]);

  const backlogTasks = useMemo(
    () => unscheduledTasks.filter((t) => t.bucket === 'backlog'),
    [unscheduledTasks]
  );
  const otherUnscheduled = useMemo(
    () => unscheduledTasks.filter((t) => t.bucket !== 'backlog'),
    [unscheduledTasks]
  );

  const weeklyTarget = weeklyPlan?.strategy?.weeklyTargetMinutes || 0;
  const weeklyScheduled = weeklyPlan?.strategy?.weeklyScheduledMinutes || 0;
  const targetPct = weeklyTarget > 0 ? Math.min(100, (weeklyScheduled / weeklyTarget) * 100) : 0;

  const startTaskExecution = (block) => {
    const task = startFromBlock(block);
    if (!task) return;
    setSelectedTask(task);
    setShowFocusMode(true);
    setSelectedBlock(null);
    showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
  };

  if (loading) {
    return (
      <div className="today-plan-loading page-shell">
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-text" style={{ width: '30%' }} />
        <div className="skeleton" style={{ height: 100, marginTop: 24 }} />
        <div className="skeleton" style={{ height: 100, marginTop: 16 }} />
      </div>
    );
  }

  return (
    <div className="today-plan-shell page-shell">
      <header className="today-plan-header">
        <div>
          <h1 className="today-plan-header__title">Today</h1>
          <p className="today-plan-header__date">{format(displayDate, 'EEEE, MMMM d')}</p>
        </div>
        <div className="today-plan-actions">
          <button
            className="btn btn-ghost btn-sm"
            onClick={syncCalendar}
            disabled={calendarActionLoading}
            type="button"
          >
            {calendarConnection?.status === 'connected' ? (
              <HiRefresh className="icon icon-sm" />
            ) : (
              <HiLink className="icon icon-sm" />
            )}
            {calendarConnection?.status === 'connected'
              ? calendarActionLoading ? 'Syncing…' : 'Sync'
              : 'Calendar'}
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={planDay}
            disabled={planning}
            type="button"
          >
            {planning ? 'Planning…' : 'Plan day'}
          </button>
        </div>
      </header>

      {weeklyTarget > 0 && (
        <section className="today-plan-target">
          <div className="today-plan-target__label">Weekly target</div>
          <div className="today-plan-target__bar">
            <div className="today-plan-target__fill" style={{ width: `${targetPct}%` }} />
          </div>
          <div className="today-plan-target__meta">
            <span>{Math.round(weeklyScheduled / 60)}h committed</span>
            <span>{Math.round(weeklyTarget / 60)}h realistic capacity</span>
          </div>
        </section>
      )}

      {(planMessage || calendarMessage) && (
        <div className="alert alert--info">{planMessage || calendarMessage}</div>
      )}

      {scheduleWarnings?.some((w) => w.type === 'capacity' || w.type === 'unscheduled') && (
        <div className="alert alert--warning">
          {scheduleWarnings.find((w) => w.type === 'capacity' || w.type === 'unscheduled')?.message}
        </div>
      )}

      {timelineItems.length === 0 ? (
        <div className="today-plan-empty-state">
          <p className="today-plan-empty-state__title">Nothing scheduled yet</p>
          <p className="today-plan-empty-state__desc">
            {forecast.bestMove || 'Plan your day to see a calm, realistic timeline of focus sessions.'}
          </p>
          <button className="btn btn-primary" onClick={planDay} disabled={planning} type="button">
            {planning ? 'Planning…' : 'Plan day'}
          </button>
        </div>
      ) : (
        <div className="today-plan-timeline-list">
          {timelineItems.map(({ block, status, isTask, isCommitment }, index) => (
            <motion.div
              key={block.id || `${block.name}-${block.startMinutes}`}
              className={`timeline-session timeline-session--${status}${isCommitment ? ' timeline-session--commitment' : ''}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.04, duration: 0.25 }}
            >
              <div className="timeline-session__rail">
                <div className="timeline-session__time">
                  {minutesToTimeString(block.startMinutes)}
                </div>
                <div className="timeline-session__dot" />
                {index < timelineItems.length - 1 && <div className="timeline-session__line" />}
              </div>

              <div
                className="timeline-session__card"
                onClick={() => {
                  if (status !== 'blocked' && isTask) {
                    setSelectedBlock(block);
                    dispatch({ type: 'SET_SELECTED_BLOCK', payload: block });
                  }
                }}
                role={isTask ? 'button' : undefined}
                tabIndex={isTask ? 0 : undefined}
              >
                {isCommitment && (
                  <div className="timeline-session__commitment">
                    {block.sourceType === 'calendar' ? 'Calendar' : 'Commitment'}
                  </div>
                )}
                <h3 className="timeline-session__task">{block.name}</h3>
                <div className="timeline-session__meta">
                  {minutesToTimeString(block.startMinutes)} – {minutesToTimeString(block.endMinutes)}
                  {block.duration ? ` · ${block.duration}m` : ''}
                  {block.why && isTask ? ` · ${block.why}` : ''}
                </div>

                {isTask && status !== 'completed' && status !== 'blocked' && (
                  <div className="timeline-session__actions">
                    {status === 'active' ? (
                      <button
                        className="btn btn-primary btn-sm"
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startTaskExecution(block);
                        }}
                      >
                        <HiPlay className="icon icon-sm" />
                        Focus now
                      </button>
                    ) : (
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startTaskExecution(block);
                        }}
                      >
                        <HiPlay className="icon icon-sm" />
                        Start
                      </button>
                    )}
                  </div>
                )}

                {status === 'active' && (
                  <span className="badge badge--primary" style={{ marginTop: 'var(--spacing-3)' }}>Now</span>
                )}
                {status === 'completed' && (
                  <span className="badge badge--success" style={{ marginTop: 'var(--spacing-3)' }}>Done</span>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {(backlogTasks.length > 0 || otherUnscheduled.length > 0) && (
        <section className="today-plan-backlog">
          <h2 className="today-plan-backlog__title">
            {backlogTasks.length > 0 ? 'Not this week' : 'Needs attention'}
          </h2>
          <p className="today-plan-backlog__desc">
            {backlogTasks.length > 0
              ? 'These tasks are held in backlog — the plan commits to what you can realistically finish.'
              : 'These tasks could not be scheduled due to dependencies or constraints.'}
          </p>
          <div className="today-plan-backlog__list">
            {[...backlogTasks, ...otherUnscheduled].map((item) => (
              <div key={item.taskId || item.title} className="backlog-item">
                <div>
                  <div className="backlog-item__title">{item.title}</div>
                  <div className="backlog-item__reason">{item.reason}</div>
                </div>
                <span className="badge badge--muted">
                  {item.bucket === 'backlog' ? 'Backlog' : 'Unscheduled'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {import.meta.env.DEV && scheduleDiagnostics && (
        <p className="text-xs text-muted" style={{ marginTop: 'var(--spacing-8)', opacity: 0.5 }}>
          Dev: {scheduleDiagnostics.scheduledTaskCount}/{scheduleDiagnostics.taskCount} scheduled
        </p>
      )}

      {showFocusMode && selectedTask && (
        <FocusMode
          task={selectedTask}
          currentEnergy={currentEnergy}
          nextTask={
            nextBestTask?.taskId && nextBestTask.taskId !== selectedTask.id
              ? { id: nextBestTask.taskId, title: nextBestTask.name }
              : null
          }
          onExit={() => {
            setShowFocusMode(false);
            setSelectedTask(null);
          }}
          onComplete={async (task, options = {}) => {
            await resolveTaskExecution(task);
            showToast(
              task.sessionOutcome === 'partial' ? 'Progress saved' : 'Session complete.',
              { sound: task.sessionOutcome !== 'partial', duration: 2200 }
            );
            if (options.continueNext && nextBestTask?.taskId && nextBestTask.taskId !== task.id) {
              const next = startFromBlock(nextBestTask);
              if (next) {
                setSelectedTask(next);
                showToast(`Next: ${next.title}`, { soundEvent: 'timer_start', duration: 1800 });
                return;
              }
            }
            setShowFocusMode(false);
            setSelectedTask(null);
          }}
        />
      )}

      <AnimatePresence>
        {selectedBlock && (
          <motion.div
            className="today-plan-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedBlock(null)}
          >
            <motion.div
              className="today-plan-modal-card card"
              initial={{ y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 12, opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-xs text-muted">
                {minutesToTimeString(selectedBlock.startMinutes)} – {minutesToTimeString(selectedBlock.endMinutes)}
              </div>
              <h3 style={{ margin: 'var(--spacing-2) 0', fontSize: 'var(--font-size-xl)' }}>
                {selectedBlock.name}
              </h3>
              <p className="text-sm text-muted" style={{ marginBottom: 'var(--spacing-5)' }}>
                {selectedBlock.why || 'Scheduled focus block.'}
              </p>
              {selectedBlock.type === 'scheduled' && (
                <button
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  type="button"
                  onClick={() => startTaskExecution(selectedBlock)}
                >
                  <HiPlay className="icon icon-sm" />
                  Start session
                </button>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TodaysPlan;
