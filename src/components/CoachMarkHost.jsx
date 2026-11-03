import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, useReducedMotion } from 'framer-motion';
import { useTutorial } from '../contexts/tutorialContext';
import {
  coachMarksSuppressed,
  escapeClosesTutorial,
  isRectOnScreen,
  pendingCoachMarks,
  placeCoachMark,
  selectCoachMark,
} from '../services/tutorialState';
import CoachMarkPopover from './CoachMarkPopover';
import './CoachMarks.css';

/** Surfaces a tip must never sit on top of: dialogs, focus mode, the execution assistant, menus. */
const BLOCKING_SURFACES = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"]',
  '.focus-overlay',
  '.execution-assistant',
  '.app-header__menu',
].join(',');

/** Wait for the page to settle after navigation before a tip appears. */
const SETTLE_MS = 700;
const RING_PADDING = 4;

const findTarget = (id) => document.querySelector(`[data-coachmark="${id}"]`);

const roundRect = (rect) => ({
  top: Math.round(rect.top),
  left: Math.round(rect.left),
  width: Math.round(rect.width),
  height: Math.round(rect.height),
});

const sameSelection = (a, b) => {
  if (a === b) return true;
  if (!a || !b || a.mark.id !== b.mark.id || a.index !== b.index) return false;
  return a.rect.top === b.rect.top && a.rect.left === b.rect.left
    && a.rect.width === b.rect.width && a.rect.height === b.rect.height;
};

export default function CoachMarkHost() {
  const { pathname } = useLocation();
  const {
    tipsEnabled,
    tipsReady,
    wizardOpen,
    pomodoroActive,
    dismissedTips,
    dismissTip,
    setTipsEnabled,
  } = useTutorial();
  const reduceMotion = useReducedMotion();

  const suppressed = coachMarksSuppressed({
    enabled: tipsEnabled,
    ready: tipsReady,
    wizardOpen,
    pomodoroActive,
    blockingSurface: false,
  });
  const pending = useMemo(
    () => (suppressed ? [] : pendingCoachMarks({ pathname, dismissed: dismissedTips })),
    [suppressed, pathname, dismissedTips],
  );

  const [candidate, setCandidate] = useState(null);

  useEffect(() => {
    if (pending.length === 0) {
      setCandidate(null);
      return undefined;
    }
    let frame = 0;
    const evaluate = () => {
      frame = 0;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const blocked = Boolean(document.querySelector(BLOCKING_SURFACES));
      const rects = new Map();
      if (!blocked) {
        for (const mark of pending) {
          const element = findTarget(mark.target);
          const rect = element?.getBoundingClientRect();
          if (rect && isRectOnScreen(rect, viewport)) rects.set(mark.target, roundRect(rect));
        }
      }
      const selection = selectCoachMark({
        pathname,
        dismissed: dismissedTips,
        visibleTargets: [...rects.keys()],
      });
      const next = selection ? { ...selection, rect: rects.get(selection.mark.target) } : null;
      setCandidate((current) => (sameSelection(current, next) ? current : next));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(evaluate);
    };

    const observer = new MutationObserver((records) => {
      const external = records.some((record) => !record.target.closest?.('[data-coachmark-layer]'));
      if (external) schedule();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-modal'],
    });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    schedule();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (frame) window.cancelAnimationFrame(frame);
      setCandidate(null);
    };
  }, [pending, pathname, dismissedTips]);

  const candidateKey = candidate ? `${pathname}::${candidate.mark.id}` : null;
  const [readyKey, setReadyKey] = useState(null);

  useEffect(() => {
    if (!candidateKey) return undefined;
    const timer = window.setTimeout(() => setReadyKey(candidateKey), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [candidateKey]);

  const shown = candidate && readyKey === candidateKey ? candidate : null;
  const shownId = shown?.mark.id ?? null;
  const targetWidth = shown?.rect.width ?? 0;
  const targetHeight = shown?.rect.height ?? 0;

  const popoverRef = useRef(null);
  const [size, setSize] = useState(null);

  useLayoutEffect(() => {
    if (!shownId || !popoverRef.current) {
      setSize(null);
      return;
    }
    const { offsetWidth, offsetHeight } = popoverRef.current;
    setSize((current) => (current?.width === offsetWidth && current?.height === offsetHeight
      ? current
      : { width: offsetWidth, height: offsetHeight }));
  }, [shownId, targetWidth, targetHeight]);

  useEffect(() => {
    if (!shownId) return undefined;
    const onKeyDown = (event) => {
      const modalOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
      if (escapeClosesTutorial({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        activeElement: document.activeElement,
        modalOpen,
      })) {
        dismissTip(shownId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shownId, dismissTip]);

  if (typeof document === 'undefined') return null;

  let position = null;
  if (shown && size) {
    position = placeCoachMark({
      target: shown.rect,
      popover: size,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
  }

  return createPortal(
    <div data-coachmark-layer="">
      <div className="coach-mark__live" role="status" aria-live="polite">
        {shown ? `Tip: ${shown.mark.title}. ${shown.mark.body} Press Escape to dismiss.` : ''}
      </div>
      {shown && (
        <div
          className="coach-mark__ring"
          aria-hidden="true"
          style={{
            top: shown.rect.top - RING_PADDING,
            left: shown.rect.left - RING_PADDING,
            width: shown.rect.width + RING_PADDING * 2,
            height: shown.rect.height + RING_PADDING * 2,
          }}
        />
      )}
      <AnimatePresence>
        {shown && (
          <CoachMarkPopover
            key={shown.mark.id}
            ref={popoverRef}
            mark={shown.mark}
            index={shown.index}
            total={shown.total}
            placement={position?.placement}
            top={position?.top ?? 0}
            left={position?.left ?? 0}
            arrow={position?.arrow}
            measured={Boolean(position)}
            reduceMotion={reduceMotion}
            onDismiss={() => dismissTip(shown.mark.id)}
            onHideAll={() => setTipsEnabled(false)}
          />
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
