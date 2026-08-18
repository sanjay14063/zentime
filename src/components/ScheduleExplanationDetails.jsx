/** @typedef {import('../execution/models/TaskScheduleExplanation.ts').TaskScheduleExplanation} TaskScheduleExplanation */

import './ScheduleDebugPanel.css';

/**
 * Render "Scheduled because" bullets for a task/block.
 *
 * @param {{ explanation?: TaskScheduleExplanation | null, className?: string }} props
 */
export default function ScheduleExplanationDetails({ explanation, className = '' }) {
  if (!explanation) return null;

  const isBlocked = explanation.status === 'blocked' || explanation.status === 'deferred';

  return (
    <div className={`schedule-explanation-wrap ${className}`}>
      <p className="text-sm" style={{ marginBottom: 'var(--spacing-2)', fontWeight: 500 }}>
        {isBlocked ? 'Blocked because:' : explanation.status === 'unscheduled' ? 'Not scheduled because:' : 'Scheduled because:'}
      </p>

      {isBlocked && explanation.blockedReason ? (
        <p className="text-sm text-muted">{explanation.blockedReason}</p>
      ) : (
        <ul className="schedule-explanation text-sm text-muted">
          {(explanation.schedulingReasons.length > 0
            ? explanation.schedulingReasons
            : [explanation.summary]
          ).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      <div className="schedule-explanation-meta">
        <span className="schedule-explanation-badge">
          Confidence {Math.round(explanation.confidence * 100)}%
        </span>
        <span className="schedule-explanation-badge">
          {explanation.durationMinutes} min · {String(explanation.durationSource).replace(/_/g, ' ')}
          {explanation.durationConfidence ? ` · ${explanation.durationConfidence} confidence` : ''}
        </span>
        {explanation.scoreBreakdown && (
          <span className="schedule-explanation-badge">
            Priority score {explanation.scoreBreakdown.total}
          </span>
        )}
      </div>

      {explanation.scoreBreakdown?.components?.length > 0 && (
        <details style={{ marginTop: 'var(--spacing-3)' }}>
          <summary className="text-xs text-muted" style={{ cursor: 'pointer' }}>
            Score breakdown
          </summary>
          <ul className="schedule-explanation text-xs text-muted" style={{ marginTop: 'var(--spacing-2)' }}>
            {explanation.scoreBreakdown.components
              .filter((c) => c.points > 0)
              .map((c) => (
                <li key={c.key}>{c.label}: +{c.points}/{c.maxPoints}</li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}
