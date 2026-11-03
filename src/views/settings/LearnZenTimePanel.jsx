import React from 'react';
import { useNavigate } from 'react-router-dom';
import { HiArrowRight, HiPlay } from 'react-icons/hi';
import { useTutorial } from '../../contexts/tutorialContext';
import { FEATURE_GUIDES } from '../../services/tutorialContent';
import '../SettingsView.css';
import './LearnZenTimePanel.css';

export function LearnZenTimeContent({
  tipsEnabled,
  onRestart,
  onTipsChange,
  onOpenRoute,
}) {
  return (
    <div className="settings-panel-content learn-zentime">
      <h2 className="settings-heading settings-heading--tight">Learn ZenTime</h2>
      <p className="settings-copy">
        Short explanations of the main features, and ways to replay the guidance you saw when you started.
      </p>

      <section className="settings-stack">
        <div className="settings-row">
          <div className="settings-row__copy">
            <h3>Walkthrough</h3>
            <p>Replay the short tour of tasks, commitments, the timetable, focus sessions and streaks.</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onRestart}>
            <HiPlay aria-hidden="true" />
            Restart walkthrough
          </button>
        </div>
        <div>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={tipsEnabled}
              onChange={(event) => onTipsChange(event.target.checked)}
            />
            Show short tips as I explore
          </label>
          <p className="settings-hint">
            One tip at a time points at a feature the first time you visit its page. Finishing the walkthrough
            again brings back tips you dismissed.
          </p>
        </div>
      </section>

      <section className="settings-divider" aria-labelledby="learn-zentime-features">
        <h3 id="learn-zentime-features" className="learn-zentime__section-title">How ZenTime works</h3>
        <div className="learn-zentime__guides">
          {FEATURE_GUIDES.map((guide) => (
            <details key={guide.id} className="learn-zentime__guide">
              <summary className="learn-zentime__summary">{guide.title}</summary>
              <div className="learn-zentime__content">
                <p className="learn-zentime__lead">{guide.summary}</p>
                <ul className="learn-zentime__points">
                  {guide.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
                {guide.route && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onOpenRoute(guide.route)}
                  >
                    {guide.routeLabel}
                    <HiArrowRight aria-hidden="true" />
                  </button>
                )}
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

const LearnZenTimePanel = () => {
  const navigate = useNavigate();
  const { tipsEnabled, openWalkthrough, setTipsEnabled } = useTutorial();
  return (
    <LearnZenTimeContent
      tipsEnabled={tipsEnabled}
      onRestart={openWalkthrough}
      onTipsChange={setTipsEnabled}
      onOpenRoute={navigate}
    />
  );
};

export default LearnZenTimePanel;
