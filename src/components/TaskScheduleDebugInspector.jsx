/** @typedef {import('../execution/models/TaskScheduleExplanation.ts').TaskScheduleExplanation} TaskScheduleExplanation */

/**
 * @param {{ items?: string[], empty?: string }} props
 */
function DebugList({ items = [], empty = 'None' }) {
  if (!items.length) return <p className="schedule-debug-inspector__empty">{empty}</p>;
  return (
    <ul className="schedule-debug-inspector__list">
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  );
}

/**
 * @param {{ label: string, value: string|number|null|undefined }} props
 */
function DebugMetric({ label, value }) {
  return (
    <div className="schedule-debug-inspector__metric">
      <span className="schedule-debug-inspector__metric-label">{label}</span>
      <span className="schedule-debug-inspector__metric-value">{value ?? '—'}</span>
    </div>
  );
}

/**
 * Structured per-task scheduling explanation for the debug panel.
 *
 * @param {{ explanation: TaskScheduleExplanation }} props
 */
export default function TaskScheduleDebugInspector({ explanation }) {
  const debug = explanation.debug;
  const unscheduled = explanation.unscheduledDebug;

  if (!debug && !unscheduled) {
    return (
      <div className="schedule-debug-inspector">
        <p className="schedule-debug-inspector__empty">No debug data for this task.</p>
      </div>
    );
  }

  if (!debug && unscheduled) {
    return (
      <div className="schedule-debug-inspector">
        <header className="schedule-debug-inspector__header">
          <h4>{explanation.title}</h4>
          <span className="schedule-debug-inspector__status">{explanation.status}</span>
        </header>

        <section className="schedule-debug-inspector__section">
          <h5>Why unscheduled</h5>
          <DebugList items={[unscheduled.summary, unscheduled.primaryReason.message]} />
          <div className="schedule-debug-inspector__metrics">
            <DebugMetric label="Rejection type" value={unscheduled.primaryReason.type} />
            <DebugMetric label="Duration" value={`${unscheduled.durationMinutes} min`} />
            <DebugMetric label="Energy" value={unscheduled.energy} />
          </div>
        </section>

        {unscheduled.bestFeasible && (
          <section className="schedule-debug-inspector__section">
            <h5>Best feasible window</h5>
            <DebugList items={[
              `${unscheduled.bestFeasible.label}`,
              unscheduled.bestFeasible.reason ?? 'Feasible',
              unscheduled.bestFeasible.sessionKind
                ? `Session kind: ${unscheduled.bestFeasible.sessionKind}`
                : null,
            ].filter(Boolean)} />
          </section>
        )}

        <section className="schedule-debug-inspector__section">
          <h5>Candidate windows</h5>
          <ul className="schedule-debug-inspector__list">
            {unscheduled.candidates.map((candidate) => (
              <li
                key={`${candidate.dateKey}-${candidate.windowStartMinutes}`}
                className={candidate.feasible ? 'is-chosen' : ''}
              >
                {candidate.feasible ? '✓ ' : '✗ '}
                {candidate.windowStartLabel}–{candidate.windowEndLabel}
                {candidate.feasible
                  ? ` — ${candidate.reason ?? 'Feasible'}`
                  : ` — REJECTED (${candidate.rejectionType ?? 'HARD'}): ${candidate.reason}`}
                {candidate.penalty != null ? ` · penalty ${candidate.penalty}` : ''}
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  return (
    <div className="schedule-debug-inspector">
      <header className="schedule-debug-inspector__header">
        <h4>{explanation.title}</h4>
        <span className="schedule-debug-inspector__status">{explanation.status}</span>
      </header>

      <section className="schedule-debug-inspector__section">
        <h5>Final scores</h5>
        <div className="schedule-debug-inspector__metrics">
          <DebugMetric label="Priority" value={debug.finalScore.priority} />
          <DebugMetric label="Timeline EES" value={debug.finalScore.timelineExecutionScore?.toFixed?.(1)} />
          <DebugMetric label="Placement score" value={debug.finalScore.placementScore.toFixed(1)} />
          <DebugMetric label="Slot quality" value={debug.finalScore.slotQuality} />
          <DebugMetric label="Confidence" value={`${Math.round(debug.confidence * 100)}%`} />
        </div>
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Work session</h5>
        <DebugList items={[
          debug.session.label
            ? `${debug.session.label} (${debug.session.kind}) · ${debug.session.startLabel}–${debug.session.endLabel}`
            : null,
          debug.session.taskCount > 1
            ? `Task ${debug.session.positionInSession ?? '?'} of ${debug.session.taskCount}${debug.session.peers.length ? ` · with ${debug.session.peers.join(', ')}` : ''}`
            : 'Single-task session',
          debug.session.recoveryAfter
            ? `Recovery after: ${debug.session.recoveryAfter.kind} (${debug.session.recoveryAfter.minutes} min)`
            : 'No booked recovery after this session',
        ].filter(Boolean)} />
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Why this day</h5>
        <DebugList items={debug.whyDay} />
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Why this time</h5>
        <DebugList items={debug.whyTime} />
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Candidate slots considered</h5>
        <ul className="schedule-debug-inspector__list">
          {debug.alternatives.map((alt) => (
            <li key={`${alt.dateKey}-${alt.startMinutes}`} className={alt.chosen ? 'is-chosen' : ''}>
              {alt.chosen ? '✓ ' : '· '}
              {alt.startLabel}–{alt.endLabel}
              {' '}(score {alt.score.toFixed(1)} · gap {alt.breakdown.gap.toFixed(0)} · quality {alt.breakdown.quality.toFixed(0)})
            </li>
          ))}
        </ul>
      </section>

      {debug.rejected.length > 0 && (
        <section className="schedule-debug-inspector__section">
          <h5>Rejected alternatives</h5>
          <ul className="schedule-debug-inspector__list schedule-debug-inspector__list--muted">
            {debug.rejected.map((item) => (
              <li key={item.label}>{item.label}: {item.reason}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="schedule-debug-inspector__section">
        <h5>Optimizer adjustments</h5>
        <DebugList
          items={[
            ...debug.optimizer.adjustments,
            ...(debug.optimizer.changed && debug.optimizer.baseline
              ? [`Moved from ${debug.optimizer.baseline.startLabel} on ${debug.optimizer.baseline.dateKey}`]
              : ['No optimizer move — initial placement kept']),
            ...debug.optimizer.globalPasses.slice(0, 4),
          ]}
          empty="Optimization not run"
        />
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Estimated duration</h5>
        <div className="schedule-debug-inspector__metrics">
          <DebugMetric
            label="Estimated"
            value={debug.execution?.estimatedMinutes != null
              ? `${debug.execution.estimatedMinutes} min`
              : (debug.duration?.rangeLabel ?? `${debug.duration?.minutes ?? explanation.durationMinutes} min`)}
          />
          <DebugMetric
            label="Actual"
            value={debug.execution?.actualMinutes != null ? `${debug.execution.actualMinutes} min` : '—'}
          />
          <DebugMetric
            label="Chosen"
            value={debug.duration?.chosenMinutes != null ? `${debug.duration.chosenMinutes} min` : `${debug.duration?.minutes ?? explanation.durationMinutes} min`}
          />
          <DebugMetric
            label="Source"
            value={debug.execution?.estimateSourceLabel ?? debug.duration?.sourceLabel ?? explanation.durationSource}
          />
          <DebugMetric
            label="Confidence"
            value={debug.execution?.estimateConfidenceLabel ?? debug.duration?.confidenceLabel ?? explanation.durationConfidence}
          />
          <DebugMetric
            label="Error"
            value={debug.execution?.estimationErrorLabel ?? '—'}
          />
        </div>
        {debug.duration?.reasoning?.length > 0 && (
          <>
            <h6 className="schedule-debug-inspector__subheading">Reasoning</h6>
            <DebugList items={debug.duration.reasoning.map((line) => line.startsWith('+') ? line : `+ ${line}`)} />
          </>
        )}
      </section>

      <section className="schedule-debug-inspector__section">
        <h5>Recovery constraints</h5>
        <DebugList items={debug.recoveryConstraints} />
      </section>
    </div>
  );
}
