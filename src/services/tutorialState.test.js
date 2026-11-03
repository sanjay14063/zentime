import { describe, expect, it } from 'vitest';
import {
  ONBOARDING_GATE,
  WIZARD_MODE,
  coachMarksForPath,
  coachMarksSuppressed,
  emptyTutorialSession,
  escapeClosesTutorial,
  isEditableElement,
  isRectOnScreen,
  pendingCoachMarks,
  placeCoachMark,
  readTutorialPrefs,
  resolveOnboardingGate,
  resolveTutorialView,
  scopeTutorialSession,
  selectCoachMark,
  shouldAutoOpenWizard,
  trapFocusIndex,
  walkthroughNavigation,
} from './tutorialState.js';
import { COACH_MARKS } from './tutorialContent.js';

const server = (uid, data, extra = {}) => ({ uid, exists: data != null, data, fromCache: false, error: false, ...extra });
const cached = (uid, data) => server(uid, data, { fromCache: true });

describe('onboarding gate', () => {
  it('opens for a new user once the server confirms there is no preferences document', () => {
    expect(resolveOnboardingGate('u1', server('u1', null))).toBe(ONBOARDING_GATE.SHOW);
  });

  it('opens for an existing user whose document has no onboarding fields', () => {
    const data = { userId: 'u1', scheduleConflicts: { items: [] }, streak: { graceDates: ['2026-10-01'] } };
    expect(resolveOnboardingGate('u1', server('u1', data))).toBe(ONBOARDING_GATE.SHOW);
  });

  it('stays closed once onboarding is completed, including legacy truthy values', () => {
    expect(resolveOnboardingGate('u1', server('u1', { onboardingCompleted: true }))).toBe(ONBOARDING_GATE.HIDE);
    expect(resolveOnboardingGate('u1', server('u1', { onboardingCompleted: 'yes' }))).toBe(ONBOARDING_GATE.HIDE);
  });

  it('waits while preferences are missing or still loading', () => {
    expect(resolveOnboardingGate('u1', null)).toBe(ONBOARDING_GATE.LOADING);
    expect(resolveOnboardingGate('u1', undefined)).toBe(ONBOARDING_GATE.LOADING);
  });

  it('trusts a cached snapshot only when it says onboarding is done', () => {
    expect(resolveOnboardingGate('u1', cached('u1', { onboardingCompleted: true }))).toBe(ONBOARDING_GATE.HIDE);
    expect(resolveOnboardingGate('u1', cached('u1', null))).toBe(ONBOARDING_GATE.LOADING);
    expect(resolveOnboardingGate('u1', cached('u1', { streak: {} }))).toBe(ONBOARDING_GATE.LOADING);
  });

  it('keeps the app usable when preferences cannot be read', () => {
    expect(resolveOnboardingGate('u1', server('u1', null, { error: true }))).toBe(ONBOARDING_GATE.HIDE);
  });

  it('ignores a snapshot that belongs to the previous account', () => {
    const previous = server('u1', { onboardingCompleted: true });
    expect(resolveOnboardingGate('u2', previous)).toBe(ONBOARDING_GATE.LOADING);
    expect(resolveOnboardingGate(null, previous)).toBe(ONBOARDING_GATE.HIDE);
  });

  it('survives a refresh: the completed flag read back from the server keeps it closed', () => {
    const afterFinish = server('u1', {
      userId: 'u1',
      onboardingCompleted: true,
      onboardingCompletedAt: '2026-10-12T09:00:00.000Z',
      tutorial: { tipsEnabled: true, dismissedTips: ['tasks-capture'] },
    });
    expect(resolveOnboardingGate('u1', afterFinish)).toBe(ONBOARDING_GATE.HIDE);
    expect(readTutorialPrefs(afterFinish.data).dismissedTips).toEqual(['tasks-capture']);
  });
});

describe('auto-opening the walkthrough', () => {
  it('opens once per session for a user who has not finished it', () => {
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.SHOW, pomodoroActive: false, handled: false })).toBe(true);
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.SHOW, pomodoroActive: false, handled: true })).toBe(false);
  });

  it('never interrupts an active Pomodoro and opens after it stops', () => {
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.SHOW, pomodoroActive: true, handled: false })).toBe(false);
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.SHOW, pomodoroActive: false, handled: false })).toBe(true);
  });

  it('does not open while loading or after completion', () => {
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.LOADING, pomodoroActive: false, handled: false })).toBe(false);
    expect(shouldAutoOpenWizard({ gate: ONBOARDING_GATE.HIDE, pomodoroActive: false, handled: false })).toBe(false);
  });
});

describe('tutorial preferences', () => {
  it('defaults to tips off with nothing dismissed for documents without tutorial fields', () => {
    expect(readTutorialPrefs(undefined)).toEqual({ tipsEnabled: false, dismissedTips: [] });
    expect(readTutorialPrefs({ onboardingCompleted: true })).toEqual({ tipsEnabled: false, dismissedTips: [] });
  });

  it('drops malformed, duplicate and unknown tip ids', () => {
    const data = { tutorial: { tipsEnabled: true, dismissedTips: ['tasks-capture', 'tasks-capture', 7, null, 'retired-tip'] } };
    expect(readTutorialPrefs(data)).toEqual({ tipsEnabled: true, dismissedTips: ['tasks-capture'] });
  });

  it('treats only a literal true as enabled', () => {
    expect(readTutorialPrefs({ tutorial: { tipsEnabled: 'true' } }).tipsEnabled).toBe(false);
    expect(readTutorialPrefs({ tutorial: 'broken' })).toEqual({ tipsEnabled: false, dismissedTips: [] });
  });
});

describe('account switching', () => {
  it('discards session state that belongs to another uid', () => {
    const session = { ...emptyTutorialSession('u1'), wizard: WIZARD_MODE.RESTART, handled: true, dismissed: ['tasks-capture'], tipsEnabled: true };
    expect(scopeTutorialSession(session, 'u1')).toBe(session);
    expect(scopeTutorialSession(session, 'u2')).toEqual(emptyTutorialSession('u2'));
    expect(scopeTutorialSession(session, null)).toEqual(emptyTutorialSession(null));
  });

  it('does not show one account’s tips, dismissals or wizard to the next', () => {
    const prefs = server('u1', { onboardingCompleted: true, tutorial: { tipsEnabled: true, dismissedTips: ['stats-monthly'] } });
    const session = { ...emptyTutorialSession('u1'), dismissed: ['tasks-capture'], tipsEnabled: true };

    const own = resolveTutorialView({ uid: 'u1', prefs, session });
    expect(own).toMatchObject({ gate: ONBOARDING_GATE.HIDE, tipsReady: true, tipsEnabled: true });
    expect(own.dismissed.sort()).toEqual(['stats-monthly', 'tasks-capture']);

    const other = resolveTutorialView({ uid: 'u2', prefs, session });
    expect(other).toEqual({ gate: ONBOARDING_GATE.LOADING, tipsReady: false, tipsEnabled: false, dismissed: [] });
  });

  it('lets optimistic changes win until Firestore echoes them', () => {
    const prefs = server('u1', { tutorial: { tipsEnabled: true } });
    const session = { ...emptyTutorialSession('u1'), tipsEnabled: false };
    expect(resolveTutorialView({ uid: 'u1', prefs, session }).tipsEnabled).toBe(false);
  });

  it('holds tips until the server has answered', () => {
    const prefs = cached('u1', { tutorial: { tipsEnabled: true } });
    expect(resolveTutorialView({ uid: 'u1', prefs, session: null }).tipsReady).toBe(false);
  });
});

describe('coach-mark selection', () => {
  const allTargets = COACH_MARKS.map((mark) => mark.target);

  it('shows exactly one tip, the first undismissed one for the page', () => {
    const selection = selectCoachMark({ pathname: '/tasks', visibleTargets: allTargets });
    expect(selection).toMatchObject({ mark: { id: 'tasks-capture' }, index: 0, total: 2 });

    const next = selectCoachMark({ pathname: '/tasks', dismissed: ['tasks-capture'], visibleTargets: allTargets });
    expect(next).toMatchObject({ mark: { id: 'tasks-projects' }, index: 1, total: 2 });

    expect(selectCoachMark({ pathname: '/tasks', dismissed: ['tasks-capture', 'tasks-projects'], visibleTargets: allTargets })).toBeNull();
  });

  it('waits for the target to exist before showing a tip', () => {
    expect(selectCoachMark({ pathname: '/stats', visibleTargets: [] })).toBeNull();
    expect(selectCoachMark({ pathname: '/stats', visibleTargets: ['stats-monthly'] }).mark.id).toBe('stats-monthly');
  });

  it('skips a tip whose target is hidden on this layout and offers the next one', () => {
    const selection = selectCoachMark({ pathname: '/tasks', visibleTargets: ['tasks-projects'] });
    expect(selection.mark.id).toBe('tasks-projects');
  });

  it('follows navigation: a tip for the old page is never offered on the new one', () => {
    const onTasks = selectCoachMark({ pathname: '/tasks', visibleTargets: allTargets });
    const onTimetable = selectCoachMark({ pathname: '/timetable', visibleTargets: allTargets });
    expect(onTasks.mark.routes).toContain('/tasks');
    expect(onTimetable.mark.id).toBe('timetable-commitments');
    expect(selectCoachMark({ pathname: '/settings/help', visibleTargets: allTargets })).toBeNull();
    expect(selectCoachMark({ pathname: '/tasks/', visibleTargets: allTargets }).mark.id).toBe('tasks-capture');
  });

  it('covers every tutorial area with a route', () => {
    const routes = new Set(COACH_MARKS.flatMap((mark) => mark.routes));
    for (const route of ['/tasks', '/timetable', '/pomodoro', '/stats', '/']) expect(routes.has(route)).toBe(true);
    expect(coachMarksForPath('/pomodoro').map((mark) => mark.id)).toEqual(['pomodoro-controls', 'pomodoro-settings']);
    expect(pendingCoachMarks({ pathname: '/', dismissed: ['streak-flame'] })).toEqual([]);
  });

  it('is suppressed while the walkthrough is open, a Pomodoro is active, or a dialog covers the page', () => {
    const base = { enabled: true, ready: true, wizardOpen: false, pomodoroActive: false, blockingSurface: false };
    expect(coachMarksSuppressed(base)).toBe(false);
    expect(coachMarksSuppressed({ ...base, wizardOpen: true })).toBe(true);
    expect(coachMarksSuppressed({ ...base, pomodoroActive: true })).toBe(true);
    expect(coachMarksSuppressed({ ...base, blockingSurface: true })).toBe(true);
    expect(coachMarksSuppressed({ ...base, enabled: false })).toBe(true);
    expect(coachMarksSuppressed({ ...base, ready: false })).toBe(true);
  });
});

describe('coach-mark placement', () => {
  const desktop = { width: 1440, height: 900 };
  const mobile = { width: 375, height: 667 };
  const popoverDesktop = { width: 320, height: 150 };
  const popoverMobile = { width: 351, height: 170 };

  const overlaps = (pos, popover, target) => pos.left < target.left + target.width
    && pos.left + popover.width > target.left
    && pos.top < target.top + target.height
    && pos.top + popover.height > target.top;

  const inside = (pos, popover, viewport, margin = 12) => pos.left >= margin
    && pos.top >= margin
    && pos.left + popover.width <= viewport.width - margin
    && pos.top + popover.height <= viewport.height - margin;

  it('sits below a header control on desktop without covering it', () => {
    const flame = { top: 14, left: 1360, width: 52, height: 36 };
    const pos = placeCoachMark({ target: flame, popover: popoverDesktop, viewport: desktop });
    expect(pos.placement).toBe('bottom');
    expect(pos.overlapsTarget).toBe(false);
    expect(overlaps(pos, popoverDesktop, flame)).toBe(false);
    expect(inside(pos, popoverDesktop, desktop)).toBe(true);
    expect(pos.arrow).toBeGreaterThan(popoverDesktop.width / 2);
  });

  it('flips above a target near the bottom of a phone screen', () => {
    const controls = { top: 560, left: 16, width: 343, height: 48 };
    const pos = placeCoachMark({ target: controls, popover: popoverMobile, viewport: mobile });
    expect(pos.placement).toBe('top');
    expect(overlaps(pos, popoverMobile, controls)).toBe(false);
    expect(inside(pos, popoverMobile, mobile)).toBe(true);
  });

  it('uses the side when neither above nor below fits', () => {
    const sidebar = { top: 40, left: 0, width: 240, height: 820 };
    const pos = placeCoachMark({ target: sidebar, popover: popoverDesktop, viewport: desktop });
    expect(pos.placement).toBe('right');
    expect(overlaps(pos, popoverDesktop, sidebar)).toBe(false);
  });

  it('stays on screen and reports overlap when the target fills the viewport', () => {
    const grid = { top: 0, left: 0, width: 375, height: 667 };
    const pos = placeCoachMark({ target: grid, popover: popoverMobile, viewport: mobile });
    expect(inside(pos, popoverMobile, mobile)).toBe(true);
    expect(pos.overlapsTarget).toBe(true);
  });

  it('treats targets outside the viewport as not yet visible', () => {
    expect(isRectOnScreen({ top: 1200, bottom: 1260, left: 0, right: 300, width: 300, height: 60 }, desktop)).toBe(false);
    expect(isRectOnScreen({ top: 880, bottom: 940, left: 0, right: 300, width: 300, height: 60 }, desktop)).toBe(false);
    expect(isRectOnScreen({ top: 850, bottom: 910, left: 0, right: 300, width: 300, height: 60 }, desktop)).toBe(true);
    expect(isRectOnScreen({ top: 10, bottom: 10, left: 0, right: 0, width: 0, height: 0 }, desktop)).toBe(false);
  });
});

describe('keyboard handling', () => {
  it('wraps Tab and Shift+Tab inside the walkthrough', () => {
    expect(trapFocusIndex({ current: 4, count: 5, shiftKey: false })).toBe(0);
    expect(trapFocusIndex({ current: 0, count: 5, shiftKey: true })).toBe(4);
    expect(trapFocusIndex({ current: -1, count: 5, shiftKey: false })).toBe(0);
    expect(trapFocusIndex({ current: -1, count: 5, shiftKey: true })).toBe(4);
    expect(trapFocusIndex({ current: 0, count: 0, shiftKey: false })).toBe(-1);
  });

  it('lets Escape close guidance but not while typing or behind a modal', () => {
    const button = { tagName: 'BUTTON' };
    const input = { tagName: 'INPUT', type: 'text' };
    const checkbox = { tagName: 'INPUT', type: 'checkbox' };
    expect(escapeClosesTutorial({ key: 'Escape', defaultPrevented: false, activeElement: button })).toBe(true);
    expect(escapeClosesTutorial({ key: 'Escape', defaultPrevented: false, activeElement: checkbox })).toBe(true);
    expect(escapeClosesTutorial({ key: 'Escape', defaultPrevented: false, activeElement: input })).toBe(false);
    expect(escapeClosesTutorial({ key: 'Escape', defaultPrevented: true, activeElement: button })).toBe(false);
    expect(escapeClosesTutorial({ key: 'Escape', defaultPrevented: false, activeElement: button, modalOpen: true })).toBe(false);
    expect(escapeClosesTutorial({ key: 'Enter', defaultPrevented: false, activeElement: button })).toBe(false);
  });

  it('recognises editable elements', () => {
    expect(isEditableElement({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableElement({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableElement({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableElement({ tagName: 'INPUT', type: 'time' })).toBe(true);
    expect(isEditableElement({ tagName: 'INPUT', type: 'radio' })).toBe(false);
    expect(isEditableElement(null)).toBe(false);
  });
});

describe('walkthroughNavigation', () => {
  it('opens the page each step describes', () => {
    expect(walkthroughNavigation({ stepId: 'tasks', origin: '/', pathname: '/' })).toBe('/tasks');
    expect(walkthroughNavigation({ stepId: 'commitments', origin: '/', pathname: '/tasks' })).toBe('/timetable');
    expect(walkthroughNavigation({ stepId: 'focus', origin: '/', pathname: '/timetable' })).toBe('/pomodoro');
    expect(walkthroughNavigation({ stepId: 'progress', origin: '/', pathname: '/pomodoro' })).toBe('/stats');
  });

  it('does not navigate when the page is already showing', () => {
    expect(walkthroughNavigation({ stepId: 'availability', origin: '/', pathname: '/timetable' })).toBeNull();
    expect(walkthroughNavigation({ stepId: 'timetable', origin: '/', pathname: '/timetable/' })).toBeNull();
  });

  it('shows the page the walkthrough was opened from on steps without a page', () => {
    expect(walkthroughNavigation({ stepId: 'welcome', origin: '/settings/help', pathname: '/tasks' })).toBe('/settings/help');
    expect(walkthroughNavigation({ stepId: 'welcome', origin: '/settings/help', pathname: '/settings/help' })).toBeNull();
    expect(walkthroughNavigation({ stepId: 'welcome', origin: null, pathname: '/tasks' })).toBeNull();
  });
});
