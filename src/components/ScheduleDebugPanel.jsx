import React, { useMemo, useState } from 'react';
import './ScheduleDebugPanel.css';
import TaskScheduleDebugInspector from './TaskScheduleDebugInspector.jsx';
import { buildExecutionMetadataDebug } from '../services/taskExecutionMetadata.js';

const TABS = [
  { id: 'inspector', label: 'Task inspector' },
  { id: 'unusedWindows', label: 'Unused windows' },
  { id: 'temporal', label: 'Temporal' },
  { id: 'executionWindow', label: 'Execution Window' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'context', label: 'ExecutionContext' },
  { id: 'validation', label: 'Validation' },
  { id: 'scores', label: 'Priority Scores' },
  { id: 'timeline', label: 'ExecutionTimeline' },
  { id: 'optimization', label: 'Optimization' },
  { id: 'raw', label: 'Raw JSON' },
];

/** Set VITE_SHOW_SCHEDULE_DEBUG=true to show the floating debug panel in dev. */
const SHOW_SCHEDULE_DEBUG_UI = import.meta.env.VITE_SHOW_SCHEDULE_DEBUG === 'true';

/**
 * @param {unknown} value
 */
function JsonBlock({ value }) {
  return (
    <pre className="schedule-debug-panel__json">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/**
 * @param {{ windows?: Record<string, { labels?: Record<string, string> }> }} props
 */
function ExecutionWindowPanel({ windows }) {
  const entries = Object.entries(windows ?? {});

  if (entries.length === 0) {
    return (
      <p className="schedule-debug-panel__empty">
        No sleep commitment found — using full-day working hours fallback.
      </p>
    );
  }

  return (
    <div className="schedule-debug-panel__execution-windows">
      {entries.map(([dateKey, window]) => (
        <section key={dateKey} className="schedule-debug-panel__execution-day card">
          <h3 className="schedule-debug-panel__execution-day-title">{dateKey}</h3>
          <dl className="schedule-debug-panel__execution-list">
            <div><dt>Wake time</dt><dd>{window.labels?.wake ?? '—'}</dd></div>
            <div><dt>Morning buffer</dt><dd>{window.labels?.morningBuffer ?? '—'}</dd></div>
            <div><dt>Execution starts</dt><dd>{window.labels?.executionStarts ?? '—'}</dd></div>
            <div><dt>Wind-down</dt><dd>{window.labels?.windDown ?? '—'}</dd></div>
            <div><dt>Sleep</dt><dd>{window.labels?.sleep ?? '—'}</dd></div>
          </dl>
        </section>
      ))}
    </div>
  );
}

function UnusedWindowsPanel({ unusedWindows }) {
  if (!unusedWindows?.length) {
    return (
      <p className="schedule-debug-panel__empty">
        No unexplained gaps above the report threshold.
      </p>
    );
  }

  return (
    <div className="schedule-debug-panel__unused-windows">
      {unusedWindows.map((gap) => (
        <section
          key={`${gap.dateKey}-${gap.startMinutes}-${gap.endMinutes}`}
          className="schedule-debug-panel__execution-day card"
        >
          <h3 className="schedule-debug-panel__execution-day-title">
            {gap.dayLabel}
            {' · '}
            {gap.minutes}
            {' min'}
          </h3>
          <p className="schedule-debug-panel__gap-status">
            Status:
            {' '}
            <strong>{gap.status.replace(/_/g, ' ')}</strong>
            {gap.intentional ? ' (intentional)' : ''}
          </p>
          <p className="schedule-debug-panel__gap-reason">{gap.reason}</p>
          {gap.candidateTasks.length > 0 && (
            <ul className="schedule-debug-panel__trim-list">
              {gap.candidateTasks.map((candidate) => (
                <li key={candidate.taskId}>
                  {candidate.title}
                  {' · '}
                  {candidate.durationMinutes}
                  {' min · '}
                  {candidate.feasible ? 'FEASIBLE' : candidate.rejectionType ?? 'REJECTED'}
                  {candidate.reason ? ` — ${candidate.reason}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function TemporalPanel({ temporal }) {
  if (!temporal) {
    return <p className="schedule-debug-panel__empty">No temporal diagnostics for this run.</p>;
  }

  return (
    <dl className="schedule-debug-panel__execution-list">
      <div><dt>Current Time</dt><dd>{temporal.currentTime ?? '—'}</dd></div>
      <div><dt>Planning Start</dt><dd>{temporal.planningStart ?? '—'}</dd></div>
      <div><dt>Planning End</dt><dd>{temporal.planningEnd ?? '—'}</dd></div>
      <div><dt>Past Free Time Removed</dt><dd>{temporal.pastFreeTimeRemovedMinutes ?? 0} min</dd></div>
      <div><dt>Rescheduled Past Tasks</dt><dd>{temporal.rescheduledPastTasks ?? 0}</dd></div>
      <div>
        <dt>Trimmed Free Slots</dt>
        <dd>
          {(temporal.trimmedFreeSlots?.length ?? 0) === 0
            ? 'None'
            : (
              <ul className="schedule-debug-panel__trim-list">
                {temporal.trimmedFreeSlots.map((slot) => (
                  <li key={`${slot.dateKey}-${slot.beforeStart}`}>
                    {slot.dateKey}: {slot.beforeStart}–{slot.beforeEnd} → {slot.afterStart}–{slot.afterEnd}
                  </li>
                ))}
              </ul>
            )}
        </dd>
      </div>
    </dl>
  );
}

/**
 * DEV-only panel for inspecting schedule explainability.
 *
 * @param {{
 *   explainability: import('../execution/models/ScheduleExplainability.ts').ScheduleExplainability | null,
 *   tasks?: Array<Record<string, unknown>>,
 * }} props
 */
export default function ScheduleDebugPanel({ explainability, tasks = [] }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('inspector');
  const [selectedKey, setSelectedKey] = useState(null);

  const scheduledTasks = useMemo(() => {
    if (!explainability) return [];
    return Object.entries(explainability.taskExplanations)
      .filter(([key, exp]) => exp.status === 'scheduled' && key.includes(':'))
      .map(([key, exp]) => ({ key, explanation: exp }))
      .sort((a, b) => {
        const day = a.explanation.placement?.dateKey?.localeCompare(b.explanation.placement?.dateKey ?? '') ?? 0;
        if (day !== 0) return day;
        return (a.explanation.placement?.startMinutes ?? 0) - (b.explanation.placement?.startMinutes ?? 0);
      });
  }, [explainability]);

  const tasksById = useMemo(() => {
    const map = new Map();
    for (const task of tasks) {
      if (task?.id) map.set(task.id, task);
    }
    return map;
  }, [tasks]);

  const activeExplanation = useMemo(() => {
    if (!scheduledTasks.length) return null;
    const key = selectedKey ?? scheduledTasks[0].key;
    const explanation = scheduledTasks.find((t) => t.key === key)?.explanation ?? scheduledTasks[0].explanation;
    if (!explanation) return null;

    const persistedTask = tasksById.get(explanation.taskId);
    if (!persistedTask) return explanation;

    return {
      ...explanation,
      debug: explanation.debug
        ? {
          ...explanation.debug,
          execution: buildExecutionMetadataDebug(persistedTask),
        }
        : explanation.debug,
    };
  }, [scheduledTasks, selectedKey, tasksById]);

  const tabContent = useMemo(() => {
    if (!explainability) return null;

    switch (tab) {
      case 'inspector':
        return (
          <div className="schedule-debug-panel__inspector-layout">
            <div className="schedule-debug-panel__task-list">
              {scheduledTasks.map(({ key, explanation }) => (
                <button
                  key={key}
                  type="button"
                  className={`schedule-debug-panel__task-item ${(selectedKey ?? scheduledTasks[0]?.key) === key ? 'schedule-debug-panel__task-item--active' : ''}`}
                  onClick={() => setSelectedKey(key)}
                >
                  <span className="schedule-debug-panel__task-title">{explanation.title}</span>
                  <span className="schedule-debug-panel__task-meta">
                    {explanation.placement?.dateKey}
                    {' · '}
                    {explanation.debug?.session?.startLabel ?? '—'}
                  </span>
                </button>
              ))}
            </div>
            <div className="schedule-debug-panel__task-detail">
              {activeExplanation && <TaskScheduleDebugInspector explanation={activeExplanation} />}
            </div>
          </div>
        );
      case 'unusedWindows':
        return <UnusedWindowsPanel unusedWindows={explainability.debug.unusedWindows} />;
      case 'temporal':
        return <TemporalPanel temporal={explainability.debug.temporal} />;
      case 'executionWindow':
        return (
          <ExecutionWindowPanel windows={explainability.debug.executionWindowsByDay} />
        );
      case 'sessions':
        return <JsonBlock value={explainability.sessions ?? []} />;
      case 'context':
        return <JsonBlock value={explainability.debug.context} />;
      case 'validation':
        return <JsonBlock value={explainability.validation} />;
      case 'scores':
        return <JsonBlock value={explainability.priorityScores} />;
      case 'timeline':
        return <JsonBlock value={explainability.timeline} />;
      case 'optimization':
        return <JsonBlock value={explainability.optimization ?? { message: 'Optimization not run for this schedule.' }} />;
      case 'raw':
        return <JsonBlock value={explainability.taskExplanations} />;
      default:
        return null;
    }
  }, [explainability, tab, scheduledTasks, selectedKey, activeExplanation]);

  if (!import.meta.env.DEV || !SHOW_SCHEDULE_DEBUG_UI || !explainability) return null;

  return (
    <div className={`schedule-debug-panel ${open ? 'schedule-debug-panel--open' : ''}`}>
      <button
        type="button"
        className="schedule-debug-panel__toggle"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Hide schedule debug' : 'Schedule debug'}
      </button>

      {open && (
        <div className="schedule-debug-panel__body card">
          <div className="schedule-debug-panel__meta text-xs text-muted">
            Engine {explainability.debug.engineVersion} · {explainability.debug.generatedAt}
            {explainability.debug.executionIntensityLabel && (
              <> · {explainability.debug.executionIntensityLabel}</>
            )}
            {explainability.optimization && (
              <> · EES {explainability.optimization.selectedScore?.toFixed?.(1)}</>
            )}
          </div>

          <div className="schedule-debug-panel__tabs" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`schedule-debug-panel__tab ${tab === item.id ? 'schedule-debug-panel__tab--active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="schedule-debug-panel__content">
            {tabContent}
          </div>
        </div>
      )}
    </div>
  );
}
