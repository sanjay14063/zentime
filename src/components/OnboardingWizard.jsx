/**
 * First-run walkthrough. Explains how tasks, commitments, the timetable and focus sessions fit
 * together, and lets the user add recurring commitments and pick an execution intensity. It never
 * creates tasks or commitments the user didn't add.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { HiCheck, HiX } from 'react-icons/hi';
import { db } from '../firebase/config';
import { collection, addDoc } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.jsx';
import { createRecurringAnchor } from '../services/dataModels';
import { saveSchedulingPreferences, loadSchedulingPreferences } from '../services/schedulingPreferences';
import { FEATURE_GUIDES, ONBOARDING_STEP_IDS, ZENTIME_FLOW } from '../services/tutorialContent';
import { WIZARD_MODE, escapeClosesTutorial, trapFocusIndex } from '../services/tutorialState';
import { persistOnboardingFinish } from '../services/tutorialPreferences';
import ExecutionIntensitySelector from './ExecutionIntensitySelector';
import Stepper, { Step } from './Stepper';
import './OnboardingWizard.css';

const STEP_TITLES = {
  welcome: 'Welcome to ZenTime',
  tasks: 'Create and organise tasks',
  commitments: 'Add fixed commitments',
  availability: 'Set your availability',
  timetable: 'Read your timetable',
  focus: 'Run a focus session',
  progress: 'Track progress and streaks',
};

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const COMMITMENT_TEMPLATES = [
  { title: 'Work', type: 'work', startTime: '09:00', endTime: '17:00', daysOfWeek: [1, 2, 3, 4, 5] },
  { title: 'School', type: 'school', startTime: '08:00', endTime: '15:00', daysOfWeek: [1, 2, 3, 4, 5] },
  { title: 'Gym', type: 'gym', startTime: '18:00', endTime: '19:00', daysOfWeek: [1, 3, 5] },
  { title: 'Sleep', type: 'sleep', startTime: '22:00', endTime: '07:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
];

/** Firestore resolves writes only once the server acknowledges them; offline they stay queued. */
const WRITE_WAIT_MS = 8000;
const QUEUED = 'queued';

function settleWithin(promise, ms) {
  promise.catch((error) => console.error('Onboarding write failed:', error));
  return Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(QUEUED), ms); }),
  ]);
}

const guide = (id) => FEATURE_GUIDES.find((item) => item.id === id);

function GuideSection({ id, heading }) {
  const item = guide(id);
  return (
    <section className="onboarding-guide">
      {heading && <h4 className="onboarding-guide__heading">{item.title}</h4>}
      <p className="onboarding-guide__summary">{item.summary}</p>
      <ul className="onboarding-guide__points">
        {item.points.map((point) => <li key={point}>{point}</li>)}
      </ul>
    </section>
  );
}

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const OnboardingWizard = ({
  mode = WIZARD_MODE.FIRST_RUN,
  onFinish,
  onSkip,
  onStepChange,
  initialStep = 0,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const descriptionId = `${idBase}-description`;

  const [anchors, setAnchors] = useState([]);
  const [newAnchorTitle, setNewAnchorTitle] = useState('');
  const [newAnchorStartTime, setNewAnchorStartTime] = useState('09:00');
  const [newAnchorEndTime, setNewAnchorEndTime] = useState('10:00');
  const [newAnchorDays, setNewAnchorDays] = useState([1, 2, 3, 4, 5]);
  const [executionIntensity, setExecutionIntensity] = useState(
    () => loadSchedulingPreferences().executionIntensity ?? 'PRODUCTIVE',
  );
  const [tipsEnabled, setTipsEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const dialogRef = useRef(null);
  const anchorIdRef = useRef(0);
  const restoreFocusRef = useRef(null);

  const skipLabel = mode === WIZARD_MODE.RESTART ? 'Close' : 'Skip tour';

  useEffect(() => {
    restoreFocusRef.current = document.activeElement;
    return () => {
      const previous = restoreFocusRef.current;
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus();
      }
    };
  }, []);

  const toggleDay = (dayValue) => {
    setNewAnchorDays((days) => (days.includes(dayValue)
      ? days.filter((d) => d !== dayValue)
      : [...days, dayValue].sort((a, b) => a - b)));
  };

  const handleAddAnchor = (anchor) => {
    anchorIdRef.current += 1;
    setAnchors((list) => [...list, { ...anchor, id: `${Date.now()}-${anchorIdRef.current}` }]);
  };

  const handleAddCustomAnchor = () => {
    if (!newAnchorTitle.trim() || newAnchorDays.length === 0) return;
    handleAddAnchor({
      title: newAnchorTitle.trim(),
      type: 'other',
      startTime: newAnchorStartTime,
      endTime: newAnchorEndTime,
      daysOfWeek: newAnchorDays,
      rigidityLevel: 'hard',
    });
    setNewAnchorTitle('');
    setNewAnchorStartTime('09:00');
    setNewAnchorEndTime('10:00');
    setNewAnchorDays([1, 2, 3, 4, 5]);
  };

  const handleRemoveAnchor = (id) => {
    setAnchors((list) => list.filter((a) => a.id !== id));
  };

  /** Saves the commitments the user added. Ones that fail stay in the list so a retry can't duplicate the rest. */
  const saveAnchors = async () => {
    const pending = anchors;
    if (pending.length === 0) return;
    const writes = pending.map((anchor) => addDoc(
      collection(db, 'recurring_anchors'),
      createRecurringAnchor({
        title: anchor.title,
        type: anchor.type,
        startTime: anchor.startTime,
        endTime: anchor.endTime,
        daysOfWeek: anchor.daysOfWeek,
        rigidityLevel: anchor.rigidityLevel || 'hard',
      }, uid),
    ));
    const results = await settleWithin(Promise.allSettled(writes), WRITE_WAIT_MS);
    if (results === QUEUED) {
      setAnchors([]);
      return;
    }
    const failed = pending.filter((_, index) => results[index].status === 'rejected');
    setAnchors(failed);
    if (failed.length > 0) {
      throw results.find((result) => result.status === 'rejected').reason;
    }
  };

  const handleFinish = async () => {
    if (!uid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveAnchors();
      await settleWithin(persistOnboardingFinish(uid, { mode, tipsEnabled }), WRITE_WAIT_MS);
      saveSchedulingPreferences({ ...loadSchedulingPreferences(), executionIntensity });
      onFinish?.({ tipsEnabled });
    } catch (saveError) {
      console.error('Error finishing onboarding:', saveError);
      setError({
        message: 'We couldn’t save your setup. Check your connection and try again.',
        canDiscard: false,
      });
      setSaving(false);
    }
  };

  const handleSkip = async () => {
    if (saving) return;
    if (anchors.length > 0) {
      setSaving(true);
      setError(null);
      try {
        await saveAnchors();
      } catch (saveError) {
        console.error('Error saving commitments while skipping:', saveError);
        setError({
          message: 'We couldn’t save the commitments you added. Try again, or discard them and skip.',
          canDiscard: true,
        });
        setSaving(false);
        return;
      }
    }
    onSkip?.();
  };

  const handleDiscardAndSkip = () => {
    setAnchors([]);
    setError(null);
    onSkip?.();
  };

  const handleStepperStepChange = (stepNumber) => {
    setError(null);
    const stepId = ONBOARDING_STEP_IDS[stepNumber - 1];
    if (stepId) onStepChange?.(stepId);
  };

  const handleKeyDown = (event) => {
    // The walkthrough is modal: app-wide shortcuts must not navigate the page behind it.
    event.stopPropagation();
    if (escapeClosesTutorial({
      key: event.key,
      defaultPrevented: event.defaultPrevented,
      activeElement: document.activeElement,
    })) {
      event.preventDefault();
      handleSkip();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusables = [...dialogRef.current.querySelectorAll(focusableSelector)]
      .filter((element) => element.getClientRects().length > 0);
    if (focusables.length === 0) return;
    const current = focusables.indexOf(document.activeElement);
    const atEdge = current === -1
      || (event.shiftKey && current === 0)
      || (!event.shiftKey && current === focusables.length - 1);
    if (!atEdge) return;
    event.preventDefault();
    focusables[trapFocusIndex({ current, count: focusables.length, shiftKey: event.shiftKey })].focus();
  };

  const hasSleep = anchors.some((anchor) => anchor.type === 'sleep');

  return (
    <motion.div
      className="onboarding-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="onboarding"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <Stepper
          initialStep={initialStep + 1}
          onStepChange={handleStepperStepChange}
          onFinalStepCompleted={handleFinish}
          backButtonText="Back"
          nextButtonText="Continue"
          completeButtonText="Finish"
          pending={saving}
          disableComplete={!uid}
          contentLabelledBy={titleId}
          contentDescribedBy={descriptionId}
          headerActions={(
            <button
              type="button"
              className="btn btn-icon onboarding__close"
              onClick={handleSkip}
              disabled={saving}
              aria-label={mode === WIZARD_MODE.RESTART ? 'Close walkthrough' : 'Skip walkthrough'}
            >
              <HiX aria-hidden="true" />
            </button>
          )}
          footerExtra={({ isLast }) => (
            isLast ? null : (
              <button
                type="button"
                className="btn btn-ghost onboarding__skip"
                onClick={handleSkip}
                disabled={saving}
              >
                {skipLabel}
              </button>
            )
          )}
        >
          <Step title={STEP_TITLES.welcome}>
            <p className="onboarding__lead" id={descriptionId}>
              A short tour of how planning works in ZenTime. It takes about a minute, and you can skip it at any time.
            </p>
            <ol className="onboarding-flow">
              {ZENTIME_FLOW.map((item, index) => (
                <li key={item.id} className="onboarding-flow__item">
                  <span className="onboarding-flow__index" aria-hidden="true">{index + 1}</span>
                  <span>
                    <strong>{item.label}</strong>
                    <span className="onboarding-flow__text">{item.text}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="onboarding__note">
              Nothing is created for you. Tasks and commitments only appear when you add them.
            </p>
          </Step>

          <Step title={STEP_TITLES.tasks}>
            <GuideSection id="tasks" />
            <p className="onboarding__note" id={descriptionId}>
              Your task list starts empty. Add your first task from Tasks when you’re done here.
            </p>
          </Step>

          <Step title={STEP_TITLES.commitments}>
            <p className="onboarding__lead" id={descriptionId}>
              {guide('commitments').summary} Add the ones that repeat each week. This step is optional; you can
              add or edit them later from Timetable → Edit Commitments.
            </p>

            <div className="onboarding-templates" role="group" aria-label="Commitment templates">
              {COMMITMENT_TEMPLATES.map((template) => {
                const isSelected = anchors.some((a) => a.title === template.title && a.startTime === template.startTime);
                return (
                  <button
                    key={template.title}
                    type="button"
                    className="onboarding-template"
                    onClick={() => handleAddAnchor(template)}
                    disabled={isSelected}
                    aria-label={`Add ${template.title}, ${template.startTime} to ${template.endTime}${isSelected ? ', added' : ''}`}
                  >
                    <span className="onboarding-template__title">{template.title}</span>
                    <span className="onboarding-template__time">
                      {template.startTime} – {template.endTime}
                    </span>
                    {isSelected && <HiCheck className="onboarding-template__check" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <fieldset className="onboarding-custom">
              <legend className="onboarding-custom__legend">Add a custom commitment</legend>
              <input
                type="text"
                className="input"
                value={newAnchorTitle}
                onChange={(e) => setNewAnchorTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomAnchor();
                  }
                }}
                placeholder="Commitment name (e.g. Doctor, Gym class, Class)"
                aria-label="Commitment name"
              />
              <div className="onboarding-custom__times">
                <label className="onboarding-custom__label">
                  Starts
                  <input
                    type="time"
                    className="input"
                    value={newAnchorStartTime}
                    onChange={(e) => setNewAnchorStartTime(e.target.value)}
                  />
                </label>
                <label className="onboarding-custom__label">
                  Ends
                  <input
                    type="time"
                    className="input"
                    value={newAnchorEndTime}
                    onChange={(e) => setNewAnchorEndTime(e.target.value)}
                  />
                </label>
              </div>
              <div className="onboarding-days" role="group" aria-label="Repeats on">
                {DAY_ORDER.map((dayValue) => {
                  const selected = newAnchorDays.includes(dayValue);
                  return (
                    <button
                      key={dayValue}
                      type="button"
                      className={`onboarding-day${selected ? ' onboarding-day--selected' : ''}`}
                      aria-pressed={selected}
                      onClick={() => toggleDay(dayValue)}
                    >
                      {DAY_LABELS[dayValue]}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm onboarding-custom__add"
                onClick={handleAddCustomAnchor}
                disabled={!newAnchorTitle.trim() || newAnchorDays.length === 0}
              >
                Add commitment
              </button>
            </fieldset>

            {anchors.length > 0 && (
              <section className="onboarding-anchors" aria-label="Commitments to save">
                <h4 className="onboarding-anchors__title">Your commitments</h4>
                <ul className="onboarding-anchors__list">
                  {anchors.map((anchor) => (
                    <li key={anchor.id} className="onboarding-anchor">
                      <div>
                        <div className="onboarding-anchor__title">{anchor.title}</div>
                        <div className="onboarding-anchor__meta">
                          {anchor.startTime} – {anchor.endTime} · {anchor.daysOfWeek?.map((d) => DAY_LABELS[d]).join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleRemoveAnchor(anchor.id)}
                        aria-label={`Remove ${anchor.title}`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="onboarding__note">These are saved when you finish or skip the tour.</p>
              </section>
            )}
          </Step>

          <Step title={STEP_TITLES.availability}>
            <p className="onboarding__lead" id={descriptionId}>
              ZenTime only plans tasks inside your execution window, the waking hours between the end and start
              of your Sleep commitment. Morning and wind-down buffers in Settings → Scheduling keep time free
              at either end.
            </p>
            {!hasSleep && (
              <p className="onboarding__note">
                Add a Sleep commitment in the previous step, or later from Edit Commitments, so ZenTime knows your
                waking hours.
              </p>
            )}
            <h4 className="onboarding-guide__heading">Execution intensity</h4>
            <p className="onboarding__note">
              Controls how aggressively ZenTime plans your available time. You can change this anytime in Settings.
            </p>
            <ExecutionIntensitySelector value={executionIntensity} onChange={setExecutionIntensity} />
          </Step>

          <Step title={STEP_TITLES.timetable}>
            <div id={descriptionId}>
              <GuideSection id="timetable" />
            </div>
          </Step>

          <Step title={STEP_TITLES.focus}>
            <div id={descriptionId}>
              <GuideSection id="focus" />
            </div>
          </Step>

          <Step title={STEP_TITLES.progress}>
            <div id={descriptionId}>
              <GuideSection id="analytics" heading />
            </div>
            <GuideSection id="streak" heading />
            <div className="onboarding-tips">
              <label className="onboarding-tips__toggle">
                <input
                  type="checkbox"
                  checked={tipsEnabled}
                  onChange={(e) => setTipsEnabled(e.target.checked)}
                />
                Show short tips as I explore
              </label>
              <p className="onboarding__note">
                Replay this tour any time from Settings → Learn ZenTime or the account menu.
              </p>
            </div>
          </Step>
        </Stepper>

        {error && (
          <div className="alert alert--error onboarding__error" role="alert">
            <span>{error.message}</span>
            {error.canDiscard && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDiscardAndSkip}>
                Discard and skip
              </button>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
};

export default OnboardingWizard;
