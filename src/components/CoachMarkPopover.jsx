import React, { forwardRef, useId } from 'react';
import { motion } from 'framer-motion';
import { HiLightBulb, HiX } from 'react-icons/hi';

/**
 * One coach-mark card. Non-modal: it never takes focus, and the page behind stays usable.
 */
const CoachMarkPopover = forwardRef(function CoachMarkPopover({
  mark,
  index,
  total,
  placement = 'bottom',
  top = 0,
  left = 0,
  arrow = 24,
  measured = true,
  reduceMotion = false,
  onDismiss,
  onHideAll,
}, ref) {
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const bodyId = `${idBase}-body`;
  const offset = reduceMotion ? 0 : 6;
  const from = {
    bottom: { y: -offset },
    top: { y: offset },
    right: { x: -offset },
    left: { x: offset },
  }[placement] ?? {};

  return (
    <motion.div
      ref={ref}
      className={`coach-mark coach-mark--${placement}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      style={{ top, left, visibility: measured ? 'visible' : 'hidden', '--coach-mark-arrow': `${arrow}px` }}
      initial={{ opacity: 0, ...from }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.18 }}
      data-coachmark-popover=""
    >
      <span className="coach-mark__arrow" aria-hidden="true" />
      <div className="coach-mark__header">
        <HiLightBulb className="coach-mark__icon" aria-hidden="true" />
        <h2 id={titleId} className="coach-mark__title">{mark.title}</h2>
        <button
          type="button"
          className="coach-mark__close"
          onClick={onDismiss}
          aria-label={`Dismiss tip: ${mark.title}`}
        >
          <HiX aria-hidden="true" />
        </button>
      </div>
      <p id={bodyId} className="coach-mark__body">{mark.body}</p>
      <div className="coach-mark__footer">
        {total > 1 ? (
          <span className="coach-mark__count">{`Tip ${index + 1} of ${total}`}</span>
        ) : <span />}
        <div className="coach-mark__actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onHideAll}>
            Hide tips
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={onDismiss}>
            Got it
          </button>
        </div>
      </div>
    </motion.div>
  );
});

export default CoachMarkPopover;
