import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COACH_MARKS,
  FEATURE_GUIDES,
  ONBOARDING_STEP_IDS,
  ONBOARDING_STEP_ROUTES,
  ZENTIME_FLOW,
} from './tutorialContent.js';
import { STREAK_POLICY } from './streaks.js';

const root = resolve(globalThis.process.cwd(), 'src');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

const UI_SOURCES = [
  'components/TaskManager.jsx',
  'views/TaskView.jsx',
  'views/TimetableView.jsx',
  'components/CommitmentManager.jsx',
  'views/PomodoroView.jsx',
  'views/StatsView.jsx',
  'components/MonthlyFocusSessionsChart.jsx',
  'components/StreakDetailsDialog.jsx',
  'components/TaskForm.jsx',
  'views/SettingsView.jsx',
  'settings/settingsNav.js',
];
const ui = UI_SOURCES.map(read).join('\n');

describe('tutorial content matches the interface', () => {
  it('every coach-mark target is rendered somewhere in the app', () => {
    for (const mark of COACH_MARKS) {
      expect(ui, `missing data-coachmark="${mark.target}"`).toContain(`data-coachmark="${mark.target}"`);
    }
  });

  it('labels the guides quote exist in the UI', () => {
    const labels = [
      'Capture a task…',
      'Details',
      'Add project',
      'Edit Commitments',
      'Recurring Anchors',
      'One-off Events',
      'Execution window',
      'Execution intensity',
      'Focus on',
      'No task',
      'Start',
      'Pause',
      'Resume',
      'Finish',
      'Reset',
      'Skip Break',
      'Focus mode',
      'Completed focus sessions per day',
      'Focus time by day',
      'Time by project',
      'Learn ZenTime',
    ];
    for (const label of labels) expect(ui, `missing label "${label}"`).toContain(label);
  });

  it('every phrase in quotes inside the guides is real UI text', () => {
    const text = [...FEATURE_GUIDES.flatMap((g) => [g.summary, ...g.points]), ...COACH_MARKS.map((m) => m.body)].join(' ');
    const quoted = [...text.matchAll(/“([^”]+)”/g)].map((match) => match[1]);
    expect(quoted.length).toBeGreaterThan(0);
    for (const phrase of quoted) expect(ui, `quoted "${phrase}" not in UI`).toContain(phrase);
  });

  it('streak rules use the real policy and never present grace days as focus', () => {
    const streak = FEATURE_GUIDES.find((g) => g.id === 'streak');
    const copy = [streak.summary, ...streak.points].join(' ');
    expect(copy).toContain(`${STREAK_POLICY.minFocusMinutes} minutes`);
    expect(copy).toMatch(/grace day keeps the streak unbroken but isn’t focus/);
    expect(copy).toMatch(/doesn’t add a day/);
    expect(copy).toContain(`${STREAK_POLICY.graceSpacingDays} days apart`);
    const tip = COACH_MARKS.find((m) => m.id === 'streak-flame');
    expect(tip.body).toContain(`${STREAK_POLICY.minFocusMinutes} minutes`);
    expect(tip.body).toMatch(/without counting as focus/);
  });

  it('explains that stopped sessions are not completed, matching how sessions are recorded', () => {
    const focus = FEATURE_GUIDES.find((g) => g.id === 'focus');
    expect(focus.points.join(' ')).toMatch(/Finish or Reset ends it early, and it won’t count as a completed session/);
    expect(read('services/pomodoroTimer.js')).toMatch(/endPomodoroSession[\s\S]*?FOCUS_SESSION_STATUS\.INTERRUPTED/);
  });

  it('describes the timetable as automatic: there is no generate button to promise', () => {
    expect(read('views/TimetableView.jsx')).not.toMatch(/>\s*Generate/);
    const timetable = FEATURE_GUIDES.find((g) => g.id === 'timetable');
    expect(timetable.points.join(' ')).toMatch(/nothing to generate by hand/);
  });

  it('covers tasks vs commitments, the timetable, focus sessions, analytics and streaks', () => {
    expect(FEATURE_GUIDES.map((g) => g.id)).toEqual(['tasks', 'commitments', 'timetable', 'focus', 'analytics', 'streak']);
    expect(ZENTIME_FLOW.map((f) => f.id)).toEqual(['tasks', 'commitments', 'timetable', 'focus']);
    expect(ONBOARDING_STEP_IDS).toEqual(['welcome', 'tasks', 'commitments', 'availability', 'timetable', 'focus', 'progress']);
    for (const guide of FEATURE_GUIDES) {
      if (guide.route) expect(read('App.jsx')).toContain(`path="${guide.route}"`);
    }
  });

  it('opens a real page behind every walkthrough step that describes one', () => {
    expect(Object.keys(ONBOARDING_STEP_ROUTES)).toEqual(ONBOARDING_STEP_IDS);
    expect(ONBOARDING_STEP_ROUTES).toMatchObject({
      welcome: null,
      tasks: '/tasks',
      commitments: '/timetable',
      timetable: '/timetable',
      focus: '/pomodoro',
      progress: '/stats',
    });
    for (const route of Object.values(ONBOARDING_STEP_ROUTES)) {
      if (route) expect(read('App.jsx')).toContain(`path="${route}"`);
    }
  });

  it('has one tip per id and short copy', () => {
    const ids = COACH_MARKS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const mark of COACH_MARKS) expect(mark.body.length).toBeLessThanOrEqual(170);
  });
});
