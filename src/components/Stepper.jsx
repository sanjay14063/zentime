/**
 * Multi-step shell used by the onboarding walkthrough.
 * Steps are 1-indexed to match the common Stepper API.
 */

import React, { Children, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { HiArrowLeft, HiArrowRight, HiCheck } from 'react-icons/hi';
import './Stepper.css';

export function Step({ children }) {
  return children;
}

function collectSteps(children) {
  return Children.toArray(children).filter(
    (child) => isValidElement(child) && child.type === Step,
  );
}

export default function Stepper({
  children,
  initialStep = 1,
  onStepChange,
  onFinalStepCompleted,
  backButtonText = 'Back',
  nextButtonText = 'Continue',
  completeButtonText = 'Finish',
  completeButtonPendingText = 'Saving…',
  pending = false,
  disableComplete = false,
  headerActions = null,
  footerExtra = null,
  className = '',
  contentLabelledBy,
  contentDescribedBy,
}) {
  const steps = useMemo(() => collectSteps(children), [children]);
  const total = Math.max(steps.length, 1);
  const reduceMotion = useReducedMotion();
  const indicatorId = useId();
  const titleRef = useRef(null);

  const clampStep = (value) => Math.min(Math.max(Number(value) || 1, 1), total);
  const [currentStep, setCurrentStep] = useState(() => clampStep(initialStep));

  useEffect(() => {
    setCurrentStep(clampStep(initialStep));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-clamp when the caller's starting step changes
  }, [initialStep, total]);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [currentStep]);

  const goTo = (next) => {
    const clamped = clampStep(next);
    if (clamped === currentStep) return;
    setCurrentStep(clamped);
    onStepChange?.(clamped);
  };

  const handleBack = () => {
    if (pending || currentStep <= 1) return;
    goTo(currentStep - 1);
  };

  const handleNext = () => {
    if (pending) return;
    if (currentStep >= total) {
      if (!disableComplete) onFinalStepCompleted?.();
      return;
    }
    goTo(currentStep + 1);
  };

  const active = steps[currentStep - 1];
  const title = isValidElement(active) ? active.props.title : null;
  const isFirst = currentStep <= 1;
  const isLast = currentStep >= total;
  const slide = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, x: 16 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -16 } };

  return (
    <div className={`stepper ${className}`.trim()}>
      <header className="stepper__header">
        <div className="stepper__progress-row">
          <span className="stepper__step-count">
            Step {currentStep} of {total}
          </span>
          {headerActions}
        </div>

        <ol
          className="stepper__indicators"
          aria-label="Walkthrough progress"
        >
          {steps.map((step, index) => {
            const number = index + 1;
            const done = number < currentStep;
            const current = number === currentStep;
            const stepTitle = isValidElement(step) ? step.props.title : `Step ${number}`;
            return (
              <li key={`${indicatorId}-${number}`} className="stepper__indicator-item">
                {index > 0 && (
                  <span
                    className={`stepper__connector${done || current ? ' stepper__connector--done' : ''}`}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className={[
                    'stepper__indicator',
                    done ? 'stepper__indicator--done' : '',
                    current ? 'stepper__indicator--current' : '',
                  ].filter(Boolean).join(' ')}
                  aria-label={`${stepTitle}${done ? ', completed' : current ? ', current' : ''}`}
                  aria-current={current ? 'step' : undefined}
                  disabled={pending}
                  onClick={() => goTo(number)}
                >
                  <span className="stepper__indicator-badge" aria-hidden="true">
                    {done ? <HiCheck /> : number}
                  </span>
                  {stepTitle ? (
                    <span className="stepper__indicator-label">{stepTitle}</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>

        <div
          className="stepper__meter"
          role="progressbar"
          aria-label="Walkthrough progress"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={currentStep}
          aria-valuetext={`Step ${currentStep} of ${total}${title ? `: ${title}` : ''}`}
        >
          {steps.map((_, index) => (
            <span
              key={`${indicatorId}-seg-${index}`}
              className={`stepper__segment${index < currentStep ? ' stepper__segment--done' : ''}`}
            />
          ))}
        </div>
      </header>

      <div
        className="stepper__body"
        aria-labelledby={contentLabelledBy}
        aria-describedby={contentDescribedBy}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentStep}
            className="stepper__panel"
            {...slide}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            {title ? (
              <h2
                id={contentLabelledBy}
                ref={titleRef}
                className="stepper__title"
                tabIndex={-1}
              >
                {title}
              </h2>
            ) : null}
            {isValidElement(active) ? active.props.children : null}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="stepper__footer">
        <div>
          {!isFirst && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleBack}
              disabled={pending}
            >
              <HiArrowLeft aria-hidden="true" />
              {backButtonText}
            </button>
          )}
        </div>
        <div className="stepper__footer-end">
          {typeof footerExtra === 'function'
            ? footerExtra({ currentStep, total, isFirst, isLast, pending })
            : footerExtra}
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleNext}
            disabled={pending || (isLast && disableComplete)}
          >
            {isLast ? (
              <>
                <HiCheck aria-hidden="true" />
                {pending ? completeButtonPendingText : completeButtonText}
              </>
            ) : (
              <>
                {nextButtonText}
                <HiArrowRight aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
