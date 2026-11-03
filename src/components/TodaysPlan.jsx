/**
 * Today's Plan — calm vertical timeline
 */

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  HiLink,
  HiPlay,
  HiCalendar,
  HiMoon,
} from 'react-icons/hi';
import FocusMode from './FocusMode';
import TypewriterText from './TypewriterText';
import TaskDetailsModal from './TaskDetailsModal';
import TaskDetailPanel from './TaskDetailPanel';
import TaskForm from './TaskForm';
import { auth, db } from '../firebase/config';
import { doc, updateDoc } from 'firebase/firestore';
import { serializeTaskForDb } from '../services/normalization';
import { minutesToTimeString, formatDisplayTime, formatDisplayTimeRange } from '../services/normalization';
import { formatBlockDuration } from '../services/calendarBlockLayout';
import RecoveryBlockDialog from './RecoveryBlockDialog';
import { useAppState } from '../state/appState';
import { useToast } from '../contexts/ToastContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { useTodaysPlanController } from '../state/useTodaysPlanController';
import ScheduleDebugPanel from './ScheduleDebugPanel';
import ExecutionIntensityChip from './ExecutionIntensityChip';
import {
  blockAllowsExecutionActions,
  classifyLegacyBlock,
  isExecutableTaskBlock,
  isSleepBlock,
} from '../execution/adapters/blockSemantics.js';
import { ProjectColorLabel } from './ProjectColorIndicator';
import {
  getProjectAccentStyle,
  resolveBlockProjectColor,
} from '../services/projectColor';
import { uniqueScheduleWarnings } from '../execution/scheduling/conflictPolicy';
import './TodaysPlan.css';

const STATUS_BADGES = {
  active: { className: 'badge badge--primary', label: 'Now' },
  next: { className: 'badge badge--secondary', label: 'Next' },
  'break-next': { className: 'badge badge--muted', label: 'Break next' },
  'commitment-next': { className: 'badge badge--muted', label: 'Commitment next' },
  resting: { className: 'badge badge--muted', label: 'On a break' },
  completed: { className: 'badge badge--success', label: 'Done' },
};

function SessionStatusBadge({ status }) {
  const config = STATUS_BADGES[status];
  if (!config) return null;
  return <span className={config.className}>{config.label}</span>;
}

const TodaysPlan = () => {
  const navigate = useNavigate();
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [editingTask, setEditingTask] = useState(null);
  const [showFocusMode, setShowFocusMode] = useState(false);
  const [recoveryDetail, setRecoveryDetail] = useState(null);
  const { state } = useAppState();
  const { show: showToast } = useToast();
  const {
    startTaskFromBlock,
    startPomodoroForTaskAndOpen,
    completeActiveTask,
    skipActiveTask,
  } = useExecutionActions();
  const {
    loading,
    planning,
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
    startFromBlock,
    resolveTaskExecution,
    scheduleExplainability,
    tasks,
    blockAwareness,
    currentTask,
    nextTask,
    projects,
  } = useTodaysPlanController();

  const nowMinutes = blockAwareness?.nowMinutes ?? ((new Date().getHours() * 60) + new Date().getMinutes());
  const displayDate = planDate ? new Date(`${planDate}T12:00:00`) : new Date();
  const inSleepWindow = Boolean(blockAwareness?.inSleepWindow);
  const currentProtectedBlock = blockAwareness?.currentProtectedBlock ?? null;

  const blockedIds = useMemo(
    () => new Set(blockedTasks.map((t) => t.id)),
    [blockedTasks]
  );

  const tasksById = useMemo(() => {
    const map = new Map();
    (tasks ?? []).forEach((task) => map.set(task.id, task));
    return map;
  }, [tasks]);

  const timelineItems = useMemo(() => {
    return timetableWithCalendar
      .filter((block) => {
        if (block.type !== 'scheduled') {
          return block.endMinutes > nowMinutes
            || (nowMinutes >= block.startMinutes && nowMinutes < block.endMinutes);
        }

        const taskId = block.taskId;
        const execStatus = taskId ? state.executionState[taskId]?.status : null;
        const isCompleted = execStatus === 'completed';
        const isActive = nowMinutes >= block.startMinutes && nowMinutes < block.endMinutes;
        const isCurrentBlock = blockAwareness?.currentBlock?.taskId && taskId === blockAwareness.currentBlock.taskId;

        if (isCompleted) return true;
        if (isActive || isCurrentBlock) return true;
        return block.startMinutes >= nowMinutes;
      })
      .sort((a, b) => a.startMinutes - b.startMinutes)
      .map((block) => {
        const taskId = block.taskId;
        const execStatus = taskId ? state.executionState[taskId]?.status : null;
        const isCompleted = execStatus === 'completed';
        const blockKind = classifyLegacyBlock(block);
        const isTask = isExecutableTaskBlock(block);
        const isSleep = isSleepBlock(block);
        const isCurrentBlock = blockAwareness?.currentBlock?.taskId && taskId === blockAwareness.currentBlock.taskId;
        const isNextBlock = !isCurrentBlock && blockAwareness?.nextBlock?.taskId && taskId === blockAwareness.nextBlock.taskId;
        const isUpcomingBreak = blockAwareness?.upcomingBreak?.id && block.id === blockAwareness.upcomingBreak.id;
        const isUpcomingCommitment = blockAwareness?.upcomingCommitment?.id && block.id === blockAwareness.upcomingCommitment.id;
        const isActive = isTask && (
          state.currentTaskId === taskId ||
          isCurrentBlock ||
          (nowMinutes >= block.startMinutes && nowMinutes < block.endMinutes && !isCompleted)
        );
        const isCommitment = blockKind === 'commitment';
        const isRecovery = blockKind === 'recovery' || block.type === 'recovery';

        let status = 'upcoming';
        if (isCompleted) status = 'completed';
        else if (isActive || isCurrentBlock) status = 'active';
        else if (isNextBlock) status = 'next';
        else if (taskId && blockedIds.has(taskId)) status = 'blocked';
        else if (isUpcomingBreak) status = 'break-next';
        else if (isUpcomingCommitment) status = 'commitment-next';
        else if (isRecovery && nowMinutes >= block.startMinutes && nowMinutes < block.endMinutes) {
          status = 'resting';
        }

        return {
          block,
          status,
          isTask,
          isSleep,
          isCommitment,
          isRecovery,
          isCurrentBlock,
          isNextBlock,
          allowsExecution: blockAllowsExecutionActions(block),
        };
      });
  }, [timetableWithCalendar, state.executionState, state.currentTaskId, nowMinutes, blockedIds, blockAwareness]);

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

  const startTaskExecution = async (block) => {
    const task = await startTaskFromBlock(block);
    if (!task) return;
    setSelectedTask(task);
    setShowFocusMode(true);
    setSelectedBlock(null);
    showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
  };

  const selectedBlockTask = useMemo(() => {
    if (!selectedBlock?.taskId) return null;
    return tasks.find((task) => task.id === selectedBlock.taskId) ?? null;
  }, [selectedBlock, tasks]);

  const selectedBlockCompleted = selectedBlock?.taskId
    ? state.executionState[selectedBlock.taskId]?.status === 'completed'
    : false;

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
    <div className="today-plan-layout">
    <div className="today-plan-shell page-shell">
      <header className="today-plan-header">
        <div>
          <span className="today-plan-header__eyebrow">Today&apos;s plan</span>
          <h1 className="today-plan-header__title">Today</h1>
          <p className="today-plan-header__date">{format(displayDate, 'EEEE, MMMM d')}</p>
        </div>
        <div className="today-plan-actions">
          <ExecutionIntensityChip />
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => navigate('/connections')}
            type="button"
          >
            <HiLink className="icon icon-sm" />
            Connections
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
            <div
              className="today-plan-target__fill"
              style={{ '--target-progress': Math.max(0, Math.min(1, targetPct / 100)) }}
            />
          </div>
          <div className="today-plan-target__meta">
            <span>{Math.round(weeklyScheduled / 60)}h committed</span>
            <span>{Math.round(weeklyTarget / 60)}h realistic capacity</span>
          </div>
        </section>
      )}

      {planMessage && (
        <div className="alert alert--info">{planMessage}</div>
      )}

      {scheduleWarnings?.some((w) => w.type === 'capacity' || w.type === 'unscheduled' || w.type === 'constraint') && (
        <div className="alert alert--warning">
          {uniqueScheduleWarnings(
            scheduleWarnings.filter((w) => w.type === 'capacity' || w.type === 'unscheduled' || w.type === 'constraint'),
          ).map((w) => (
            <p key={w.id || w.message} style={{ margin: 0 }}>{w.message}</p>
          ))}
        </div>
      )}

      {(inSleepWindow || currentTask || nextTask || blockAwareness?.upcomingBreak || blockAwareness?.upcomingCommitment) && (
        <section className="today-plan-now">
          <div className="today-plan-now__label">Right now</div>
          {inSleepWindow && (
            <div className="today-plan-now__sleep">
              <HiMoon className="icon icon-sm" style={{ marginRight: 6, verticalAlign: '-2px' }} />
              You&apos;re in your protected sleep window
              {currentProtectedBlock?.endMinutes != null
                ? ` until ${formatDisplayTime(currentProtectedBlock.endMinutes)}`
                : ''}.
            </div>
          )}
          {!inSleepWindow && currentTask && (
            <div className="today-plan-now__row">
              <strong>Current task</strong>
              <span>{currentTask.title}</span>
            </div>
          )}
          {!inSleepWindow && !currentTask && (
            <div className="today-plan-now__muted">No task scheduled right now.</div>
          )}
          {!inSleepWindow && !currentTask && nextTask && (
            <div className="today-plan-now__row">
              <strong>Next up</strong>
              <span>
                {nextTask.title}
                {blockAwareness?.nextBlock?.startMinutes != null
                  ? ` at ${formatDisplayTime(blockAwareness.nextBlock.startMinutes)}`
                  : ''}
              </span>
            </div>
          )}
          {!inSleepWindow && blockAwareness?.upcomingBreak?.title && (
            <div className="today-plan-now__row">
              <strong>Upcoming break</strong>
              <span>{blockAwareness.upcomingBreak.title}</span>
            </div>
          )}
          {!inSleepWindow && blockAwareness?.upcomingCommitment?.title && (
            <div className="today-plan-now__row">
              <strong>Upcoming commitment</strong>
              <span>{blockAwareness.upcomingCommitment.title}</span>
            </div>
          )}
        </section>
      )}

      {timelineItems.length === 0 ? (
        <div className="today-plan-empty-state">
          <div className="today-plan-empty-state__icon" aria-hidden="true">
            <HiCalendar />
          </div>
          <p className="today-plan-empty-state__title">
            <TypewriterText
              text="Nothing scheduled yet"
              onceKey="plan-empty-title"
              charMs={24}
              startDelayMs={80}
            />
          </p>
          <p className="today-plan-empty-state__desc">
            {forecast.bestMove || 'Plan your day to see a calm, realistic timeline of focus sessions.'}
          </p>
          <button className="btn btn-primary" onClick={planDay} disabled={planning} type="button">
            {planning ? 'Planning…' : 'Plan day'}
          </button>
        </div>
      ) : (
        <section className="today-plan-timeline">
          <h2 className="today-plan-section-label">Timeline</h2>
          <div className="today-plan-timeline-list">
          {timelineItems.map(({ block, status, isTask, isSleep, isCommitment, isRecovery, allowsExecution }, index) => {
            const projectColor = resolveBlockProjectColor(block, projects, tasksById);
            const projectAccentStyle = projectColor ? getProjectAccentStyle(projectColor) : undefined;

            return (
            <div
              key={block.id || `${block.name}-${block.startMinutes}`}
              className={`timeline-session timeline-session--${status}${projectColor ? ' timeline-session--project-colored' : ''}${isCommitment ? ' timeline-session--commitment' : ''}${isRecovery ? ' timeline-session--recovery' : ''}${isSleep ? ' timeline-session--sleep' : ''}`}
              style={projectAccentStyle}
            >
              <div className="timeline-session__rail">
                <div className="timeline-session__time">
                  {formatDisplayTime(block.startMinutes)}
                </div>
                <div className="timeline-session__dot" aria-hidden="true" />
                {index < timelineItems.length - 1 && <div className="timeline-session__line" />}
              </div>

              <div
                className={`timeline-session__card${projectColor ? ' timeline-session__card--project-colored' : ''}`}
                style={projectAccentStyle}
                onClick={() => {
                  if (isRecovery) {
                    setRecoveryDetail(block);
                    return;
                  }
                  if (status !== 'blocked' && (allowsExecution || isCommitment || isSleep)) {
                    setSelectedBlock(block);
                  }
                }}
                role={allowsExecution || isCommitment || isSleep || isRecovery ? 'button' : undefined}
                tabIndex={allowsExecution || isCommitment || isSleep || isRecovery ? 0 : undefined}
              >
                <div className="timeline-session__card-top">
                  {isSleep && (
                    <div className="timeline-session__commitment">Protected sleep</div>
                  )}
                  {isCommitment && !isSleep && (
                    <div className="timeline-session__commitment">
                      {block.sourceType === 'microsoft_calendar' || block.sourceType === 'outlook'
                        ? 'Outlook'
                        : block.sourceType === 'google_calendar' || block.sourceType === 'calendar'
                          ? 'Google Calendar'
                          : 'Commitment'}
                    </div>
                  )}
                  <div className="timeline-session__badges">
                    <SessionStatusBadge status={status} />
                  </div>
                </div>
                <h3 className="timeline-session__task" title={block.name}>{block.name}</h3>
                <div className="timeline-session__meta">
                  {formatBlockDuration((block.endMinutes ?? 0) - (block.startMinutes ?? 0))}
                  {block.why && isTask ? ` · ${block.why}` : ''}
                  {isRecovery ? ' · Step away from the desk' : ''}
                </div>

                {allowsExecution && status !== 'completed' && status !== 'blocked' && (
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

              </div>
            </div>
            );
          })}
          </div>
        </section>
      )}

      {(backlogTasks.length > 0 || otherUnscheduled.length > 0) && (
        <section className="today-plan-backlog">
          <h2 className="today-plan-backlog__title">
            {backlogTasks.length > 0 ? 'Not this week' : 'Needs attention'}
          </h2>
          <p className="today-plan-backlog__desc">
            {backlogTasks.length > 0
              ? 'These tasks are held in backlog — the plan commits to what you can realistically finish.'
              : 'These tasks could not be placed within the planning horizon.'}
          </p>
          <div className="today-plan-backlog__list">
            {[...backlogTasks, ...otherUnscheduled].map((item) => {
              const task = item.taskId ? tasksById.get(item.taskId) : null;
              const resolvedProject = task?.projectId && projects instanceof Map
                ? projects.get(task.projectId)
                : null;

              return (
              <div key={item.taskId || item.title} className="backlog-item">
                <div>
                  <div className="backlog-item__title">{item.title}</div>
                  <div className="backlog-item__reason">{item.reason}</div>
                  {resolvedProject && (
                    <div className="backlog-item__project">
                      <ProjectColorLabel project={resolvedProject} />
                    </div>
                  )}
                </div>
                <span className="badge badge--muted">
                  {item.bucket === 'backlog' ? 'Backlog' : 'Unscheduled'}
                </span>
              </div>
              );
            })}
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

      {recoveryDetail && (
        <RecoveryBlockDialog
          block={recoveryDetail}
          onClose={() => setRecoveryDetail(null)}
        />
      )}
    </div>

      {selectedBlock && selectedBlockTask && !editingTask && (
        <TaskDetailPanel
          variant="modal"
          task={selectedBlockTask}
          projects={projects}
          onClose={() => setSelectedBlock(null)}
          onUpdateFields={async (taskId, fields) => {
            if (!auth.currentUser) return;
            await updateDoc(doc(db, 'tasks', taskId), {
              ...fields,
              updatedAt: new Date().toISOString(),
            });
          }}
          onToggleComplete={async () => {
            await completeActiveTask(selectedBlockTask);
            showToast('Task completed', { sound: true, duration: 2200 });
          }}
          onStartFocus={() => startTaskExecution(selectedBlock)}
          onStartPomodoro={async () => {
            const task = selectedBlockTask ?? { id: selectedBlock.taskId, title: selectedBlock.name };
            await startPomodoroForTaskAndOpen(task, selectedBlock);
            setSelectedBlock(null);
          }}
          onSkip={async () => {
            await skipActiveTask(selectedBlockTask);
            setSelectedBlock(null);
            showToast('Skipped for today', { duration: 1800 });
          }}
          onEditTask={(current) => setEditingTask(current)}
        />
      )}

      {selectedBlock && !selectedBlockTask && (
        <TaskDetailsModal
          block={selectedBlock}
          task={selectedBlockTask}
          completed={selectedBlockCompleted}
          referenceDateKey={planDate}
          onClose={() => setSelectedBlock(null)}
          onStartFocus={() => startTaskExecution(selectedBlock)}
          onStartPomodoro={async () => {
            const task = selectedBlockTask ?? { id: selectedBlock.taskId, title: selectedBlock.name };
            await startPomodoroForTaskAndOpen(task, selectedBlock);
            setSelectedBlock(null);
          }}
          onComplete={async () => {
            if (!selectedBlockTask) return;
            await completeActiveTask(selectedBlockTask);
            setSelectedBlock(null);
            showToast('Task completed', { sound: true, duration: 2200 });
          }}
          onToggleComplete={async () => {
            if (!selectedBlockTask) return;
            await completeActiveTask(selectedBlockTask);
            setSelectedBlock(null);
            showToast('Task completed', { sound: true, duration: 2200 });
          }}
          onViewTask={() => {
            setSelectedBlock(null);
            navigate('/tasks');
          }}
          onReschedule={() => {
            setSelectedBlock(null);
            navigate('/plan');
          }}
          onSkip={async () => {
            if (!selectedBlockTask) return;
            await skipActiveTask(selectedBlockTask);
            setSelectedBlock(null);
            showToast('Skipped for today', { duration: 1800 });
          }}
        />
      )}

      {editingTask && (
        <TaskForm
          task={editingTask}
          onSave={async (data) => {
            if (!auth.currentUser) return;
            await updateDoc(
              doc(db, 'tasks', editingTask.id),
              serializeTaskForDb({ ...editingTask, ...data, id: editingTask.id }, auth.currentUser.uid),
            );
            setEditingTask(null);
          }}
          onCancel={() => setEditingTask(null)}
          projects={projects}
        />
      )}

      <ScheduleDebugPanel explainability={scheduleExplainability} tasks={tasks} />
    </div>
  );
};

export default TodaysPlan;
