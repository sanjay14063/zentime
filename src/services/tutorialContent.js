/**
 * Copy for onboarding, the Learn ZenTime panel and coach marks. Everything here describes UI that
 * exists today: labels in quotes must match the interface they point at.
 */
import { STREAK_POLICY } from './streaks.js';

const MIN_FOCUS = STREAK_POLICY.minFocusMinutes;

/** How the pieces connect, shown at the start of the walkthrough. */
export const ZENTIME_FLOW = [
  { id: 'tasks', label: 'Tasks', text: 'Flexible work you want done. You decide what, ZenTime finds when.' },
  { id: 'commitments', label: 'Commitments', text: 'Fixed time that is already taken, like work, classes or sleep.' },
  { id: 'timetable', label: 'Timetable', text: 'Your week, with tasks arranged into the open time around commitments.' },
  { id: 'focus', label: 'Focus sessions', text: 'Pomodoro sessions where the work happens. Completed ones feed your stats and streak.' },
];

export const FEATURE_GUIDES = [
  {
    id: 'tasks',
    title: 'Tasks',
    route: '/tasks',
    routeLabel: 'Open Tasks',
    summary: 'Tasks are flexible work. You don’t pick a time slot; ZenTime places them on your timetable.',
    points: [
      'On the Tasks page, type into “Capture a task…” and press Enter.',
      'Use Details to add a duration, difficulty, project, tags or deadline. Leave the duration blank and ZenTime estimates it.',
      'Group related work with Add project, then drag a task onto a project in the side list. Drop it on Tasks to take it out again.',
    ],
  },
  {
    id: 'commitments',
    title: 'Fixed commitments',
    route: '/timetable',
    routeLabel: 'Open Timetable',
    summary: 'Commitments are time that is already spoken for. Tasks are never scheduled on top of them.',
    points: [
      'Recurring anchors repeat on the days you choose; one-off events happen once.',
      'Manage both from Edit Commitments on the Timetable page, or click or drag on an empty slot to add an event.',
      'Your Sleep commitment sets your execution window. Morning and wind-down buffers live in Settings → Scheduling, next to execution intensity.',
    ],
  },
  {
    id: 'timetable',
    title: 'Your timetable',
    route: '/timetable',
    routeLabel: 'Open Timetable',
    summary: 'The timetable builds itself: commitments stay fixed and your tasks are arranged into the open time between them.',
    points: [
      'It updates when you add, finish or change tasks and commitments. There is nothing to generate by hand.',
      'Deadlines and durations decide what goes first and how much time is reserved. Execution intensity sets how much of your free time gets planned.',
      'When tasks don’t fit, a warning appears above the grid. Tap any block to edit it.',
    ],
  },
  {
    id: 'focus',
    title: 'Focus sessions',
    route: '/pomodoro',
    routeLabel: 'Open Pomodoro',
    summary: 'Pick a task under “Focus on” (or leave it on No task) and press Start.',
    points: [
      'Pause stops the clock without ending the session. Resume continues from where you left off.',
      'A session that runs to the end counts as completed. Finish or Reset ends it early, and it won’t count as a completed session.',
      'A break follows each focus session; Skip Break ends it early. Settings changes focus and break lengths for the next session.',
      'Focus mode shows the timer full screen.',
    ],
  },
  {
    id: 'analytics',
    title: 'Monthly analytics',
    route: '/stats',
    routeLabel: 'Open Stats',
    summary: 'Stats count completed focus sessions only. Stopped sessions and breaks are left out.',
    points: [
      'Switch the period at the top to see sessions, focus time and completed tasks for that range.',
      '“Completed focus sessions per day” has one bar per day of the month. Use the arrows to look at earlier months.',
      'Focus time by day and Time by project show where your focused minutes went.',
    ],
  },
  {
    id: 'streak',
    title: 'Focus streak',
    route: null,
    routeLabel: null,
    summary: `The flame in the top bar counts consecutive days with at least one completed focus session of ${MIN_FOCUS} minutes or more.`,
    points: [
      'Opening the app, finishing tasks and taking breaks don’t count. Only completed focus sessions do.',
      'Missed a single day? Complete a focus session the next day and a grace day covers the gap. Grace days are at least 7 days apart, and missing two days in a row ends the streak.',
      'A grace day keeps the streak unbroken but isn’t focus: it doesn’t add a day to the count, and the calendar marks it differently.',
      'Select the flame to see the monthly calendar, milestones and grace day status.',
    ],
  },
];

export const ONBOARDING_STEP_IDS = [
  'welcome',
  'tasks',
  'commitments',
  'availability',
  'timetable',
  'focus',
  'progress',
];

/** Page shown behind each walkthrough step. `null` shows the page the walkthrough was opened from. */
export const ONBOARDING_STEP_ROUTES = {
  welcome: null,
  tasks: '/tasks',
  commitments: '/timetable',
  availability: '/timetable',
  timetable: '/timetable',
  focus: '/pomodoro',
  progress: '/stats',
};

/**
 * One tip per feature. `target` matches a `data-coachmark` attribute in the UI; a tip only shows on
 * its routes while that element is on screen.
 */
export const COACH_MARKS = [
  {
    id: 'tasks-capture',
    routes: ['/tasks'],
    target: 'tasks-capture',
    title: 'Capture tasks quickly',
    body: 'Type a task and press Enter. Use Details when you want a duration, deadline or project.',
  },
  {
    id: 'tasks-projects',
    routes: ['/tasks'],
    target: 'tasks-projects',
    title: 'Organise with projects',
    body: 'Add a project here, then drag a task onto it. Drop a task on Tasks to take it out of a project.',
  },
  {
    id: 'timetable-commitments',
    routes: ['/timetable'],
    target: 'timetable-commitments',
    title: 'Fixed commitments',
    body: 'Work, classes, sleep and other set times live here. Tasks only go into the time left around them.',
  },
  {
    id: 'timetable-plan',
    routes: ['/timetable'],
    target: 'timetable-plan',
    title: 'Reading your week',
    body: 'ZenTime fills open time with your tasks and updates as things change. Tap a block to edit it, or click or drag on an empty slot to add an event.',
  },
  {
    id: 'pomodoro-controls',
    routes: ['/pomodoro'],
    target: 'pomodoro-controls',
    title: 'Run a focus session',
    body: 'Start, then Pause and Resume as needed. Finish or Reset ends early, and the session won’t count as completed.',
  },
  {
    id: 'pomodoro-settings',
    routes: ['/pomodoro'],
    target: 'pomodoro-settings',
    title: 'Session lengths',
    body: 'Change focus and break lengths here. A running timer keeps its length; changes apply to the next session.',
  },
  {
    id: 'stats-monthly',
    routes: ['/stats'],
    target: 'stats-monthly',
    title: 'Your month at a glance',
    body: 'Each bar is one day’s completed focus sessions. Use the arrows to compare earlier months.',
  },
  {
    id: 'streak-flame',
    routes: ['/', '/stats'],
    target: 'streak-flame',
    title: 'Your focus streak',
    body: `A day counts when you complete a focus session of ${MIN_FOCUS} minutes or more. A grace day can cover one missed day without counting as focus.`,
  },
];

export const COACH_MARK_IDS = COACH_MARKS.map((mark) => mark.id);

export function featureGuide(id) {
  return FEATURE_GUIDES.find((guide) => guide.id === id) ?? null;
}
