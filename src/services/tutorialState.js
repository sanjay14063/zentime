import { COACH_MARKS, COACH_MARK_IDS, ONBOARDING_STEP_ROUTES } from './tutorialContent.js';

export const ONBOARDING_GATE = Object.freeze({
  LOADING: 'loading',
  SHOW: 'show',
  HIDE: 'hide',
});

export const WIZARD_MODE = Object.freeze({
  FIRST_RUN: 'first-run',
  RESTART: 'restart',
});

const KNOWN_TIPS = new Set(COACH_MARK_IDS);

/**
 * Tutorial fields stored under `user_preferences.tutorial`. Missing fields mean "never seen the
 * tutorial", which leaves tips off so existing accounts aren't interrupted.
 */
export function readTutorialPrefs(data) {
  const tutorial = data?.tutorial && typeof data.tutorial === 'object' ? data.tutorial : {};
  const dismissed = Array.isArray(tutorial.dismissedTips)
    ? tutorial.dismissedTips.filter((id) => typeof id === 'string' && KNOWN_TIPS.has(id))
    : [];
  return {
    tipsEnabled: tutorial.tipsEnabled === true,
    dismissedTips: [...new Set(dismissed)],
  };
}

/**
 * Whether the first-run walkthrough should open. `prefs` is the latest snapshot of the user's
 * preferences document, tagged with the uid it was read for.
 *
 * A cached snapshot can only say "done": an empty cache on a new device must not reopen onboarding
 * for an account that finished it elsewhere, so "not done" waits for the server.
 */
export function resolveOnboardingGate(uid, prefs) {
  if (!uid) return ONBOARDING_GATE.HIDE;
  if (!prefs || prefs.uid !== uid) return ONBOARDING_GATE.LOADING;
  if (prefs.error) return ONBOARDING_GATE.HIDE;
  if (prefs.data?.onboardingCompleted) return ONBOARDING_GATE.HIDE;
  if (prefs.fromCache) return ONBOARDING_GATE.LOADING;
  return ONBOARDING_GATE.SHOW;
}

/**
 * Per-account, in-memory tutorial state: whether the walkthrough is open, whether it already opened
 * this session, and optimistic tip changes not yet echoed by Firestore. Anything tagged with another
 * uid is discarded, so nothing carries over when accounts switch.
 */
export function emptyTutorialSession(uid) {
  return { uid, wizard: null, handled: false, dismissed: [], tipsEnabled: null };
}

export function scopeTutorialSession(session, uid) {
  return session?.uid === uid ? session : emptyTutorialSession(uid);
}

export function resolveTutorialView({ uid, prefs, session }) {
  const ownPrefs = prefs?.uid === uid ? prefs : null;
  const own = scopeTutorialSession(session, uid);
  const stored = readTutorialPrefs(ownPrefs?.data);
  return {
    gate: resolveOnboardingGate(uid, ownPrefs),
    tipsReady: Boolean(uid && ownPrefs && !ownPrefs.fromCache && !ownPrefs.error),
    tipsEnabled: own.tipsEnabled ?? stored.tipsEnabled,
    dismissed: [...new Set([...stored.dismissedTips, ...own.dismissed])],
  };
}

/** A running or paused Pomodoro (or focus mode) is never interrupted by the walkthrough. */
export function shouldAutoOpenWizard({ gate, pomodoroActive, handled }) {
  return gate === ONBOARDING_GATE.SHOW && !pomodoroActive && !handled;
}

export function normalizePath(pathname = '/') {
  const trimmed = String(pathname || '/').replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

/**
 * Where the app should be while a walkthrough step is open, or null when it is already there.
 * Steps without a page of their own show the page the walkthrough was opened from.
 */
export function walkthroughNavigation({ stepId, origin, pathname }) {
  const target = ONBOARDING_STEP_ROUTES[stepId] ?? origin;
  if (!target) return null;
  const targetPath = normalizePath(target.split(/[?#]/)[0]);
  return targetPath === normalizePath(pathname) ? null : target;
}

export function coachMarksForPath(pathname, marks = COACH_MARKS) {
  const path = normalizePath(pathname);
  return marks.filter((mark) => mark.routes.includes(path));
}

export function coachMarksSuppressed({
  enabled,
  ready,
  wizardOpen,
  pomodoroActive,
  blockingSurface,
}) {
  return !enabled || !ready || wizardOpen || pomodoroActive || blockingSurface;
}

/**
 * The single tip to show for this page: the first one not yet dismissed whose target is on screen.
 * `index`/`total` count the page's tips so the popover can say "1 of 2".
 */
export function selectCoachMark({ pathname, dismissed = [], visibleTargets = [], marks = COACH_MARKS }) {
  const pageMarks = coachMarksForPath(pathname, marks);
  const dismissedSet = new Set(dismissed);
  const visible = new Set(visibleTargets);
  const index = pageMarks.findIndex((mark) => !dismissedSet.has(mark.id) && visible.has(mark.target));
  if (index === -1) return null;
  return { mark: pageMarks[index], index, total: pageMarks.length };
}

export function pendingCoachMarks({ pathname, dismissed = [], marks = COACH_MARKS }) {
  const dismissedSet = new Set(dismissed);
  return coachMarksForPath(pathname, marks).filter((mark) => !dismissedSet.has(mark.id));
}

const MIN_VISIBLE_PX = 24;

/** A target counts as on screen when a usable slice of it is inside the viewport. */
export function isRectOnScreen(rect, viewport) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const visibleWidth = Math.min(rect.right, viewport.width) - Math.max(rect.left, 0);
  const visibleHeight = Math.min(rect.bottom, viewport.height) - Math.max(rect.top, 0);
  return visibleWidth >= Math.min(MIN_VISIBLE_PX, rect.width)
    && visibleHeight >= Math.min(MIN_VISIBLE_PX, rect.height);
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Position a popover next to its target without covering it. Tries below, above, right, then left;
 * when nothing fits it uses the roomiest side and reports `overlapsTarget`.
 */
export function placeCoachMark({ target, popover, viewport, gap = 12, margin = 12 }) {
  const t = {
    top: target.top,
    left: target.left,
    bottom: target.top + target.height,
    right: target.left + target.width,
    centerX: target.left + target.width / 2,
    centerY: target.top + target.height / 2,
  };
  const space = {
    bottom: viewport.height - t.bottom - gap - margin,
    top: t.top - gap - margin,
    right: viewport.width - t.right - gap - margin,
    left: t.left - gap - margin,
  };
  const fits = {
    bottom: space.bottom >= popover.height,
    top: space.top >= popover.height,
    right: space.right >= popover.width,
    left: space.left >= popover.width,
  };
  const order = ['bottom', 'top', 'right', 'left'];
  const placement = order.find((side) => fits[side])
    ?? (space.bottom >= space.top ? 'bottom' : 'top');

  const maxLeft = viewport.width - popover.width - margin;
  const maxTop = viewport.height - popover.height - margin;
  let top;
  let left;
  if (placement === 'bottom' || placement === 'top') {
    left = clamp(t.centerX - popover.width / 2, margin, maxLeft);
    top = placement === 'bottom' ? t.bottom + gap : t.top - gap - popover.height;
    top = clamp(top, margin, maxTop);
  } else {
    top = clamp(t.centerY - popover.height / 2, margin, maxTop);
    left = placement === 'right' ? t.right + gap : t.left - gap - popover.width;
    left = clamp(left, margin, maxLeft);
  }

  const vertical = placement === 'bottom' || placement === 'top';
  const arrowRange = (vertical ? popover.width : popover.height) - 16;
  const arrow = clamp(vertical ? t.centerX - left : t.centerY - top, 16, arrowRange);

  const overlapsTarget = left < t.right && left + popover.width > t.left
    && top < t.bottom && top + popover.height > t.top;

  return { placement, top, left, arrow, overlapsTarget };
}

/** Next focus index for a Tab press inside a focus trap. */
export function trapFocusIndex({ current, count, shiftKey }) {
  if (count <= 0) return -1;
  if (current < 0) return shiftKey ? count - 1 : 0;
  return shiftKey ? (current - 1 + count) % count : (current + 1) % count;
}

const TEXT_INPUT_TYPES = new Set([
  'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'time', 'date', 'datetime-local',
]);

export function isEditableElement(element) {
  if (!element) return false;
  if (element.isContentEditable) return true;
  const tag = String(element.tagName || '').toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag !== 'input') return false;
  return TEXT_INPUT_TYPES.has(String(element.type || 'text').toLowerCase());
}

/**
 * Escape closes the walkthrough or a tip unless the key belongs to something else: a text field,
 * a modal dialog, or a handler that already consumed it.
 */
export function escapeClosesTutorial({ key, defaultPrevented, activeElement, modalOpen = false }) {
  return key === 'Escape' && !defaultPrevented && !modalOpen && !isEditableElement(activeElement);
}
