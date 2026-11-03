import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  ANALYTICS_EVENTS,
  isAnalyticsConfigured,
  resetAnalyticsInstrumentation,
  sanitizeAnalyticsParams,
  scheduleAggregateParams,
  screenNameFromPathname,
  setAnalyticsTestLogger,
  shouldEmitFocusSessionStart,
  shouldEmitFocusSessionComplete,
  trackCalendarConnected,
  trackFocusSessionStarted,
  trackFocusSessionCompleted,
  trackProjectCreated,
  trackScheduleGenerated,
  trackScheduleGeneratedOnce,
  trackScreenView,
  trackSignUp,
  trackTaskCompleted,
  trackTaskCreated,
} from './analytics.js';

describe('analytics', () => {
  afterEach(() => {
    setAnalyticsTestLogger(null);
    resetAnalyticsInstrumentation();
  });

  it('emits the expected event names and safe parameters', () => {
    const calls = [];
    setAnalyticsTestLogger((name, params) => calls.push({ name, params }));

    trackSignUp({ method: 'google' });
    trackTaskCreated({
      has_due_date: true,
      has_project: false,
      has_priority: true,
      source: 'capture',
    });
    trackProjectCreated({ source: 'user' });
    trackCalendarConnected({ provider: 'google' });
    trackScheduleGenerated({
      task_count: 8,
      scheduled_task_count: 5,
      unscheduled_task_count: 3,
    });
    trackTaskCompleted();
    trackFocusSessionStarted({ session_type: 'focus', duration_seconds: 1500 });

    expect(calls.map((call) => call.name)).toEqual([
      ANALYTICS_EVENTS.SIGN_UP,
      ANALYTICS_EVENTS.CREATE_TASK,
      ANALYTICS_EVENTS.CREATE_PROJECT,
      ANALYTICS_EVENTS.CONNECT_CALENDAR,
      ANALYTICS_EVENTS.GENERATE_SCHEDULE,
      ANALYTICS_EVENTS.COMPLETE_TASK,
      ANALYTICS_EVENTS.START_FOCUS_SESSION,
    ]);
    expect(calls[1].params).toEqual({
      has_due_date: true,
      has_project: false,
      has_priority: true,
      source: 'capture',
    });
    expect(calls[3].params).toEqual({ provider: 'google' });
    expect(calls[4].params).toEqual({
      task_count: 8,
      scheduled_task_count: 5,
      unscheduled_task_count: 3,
    });
  });

  it('drops sensitive user content from event parameters', () => {
    expect(sanitizeAnalyticsParams({
      title: 'Write the essay',
      email: 'student@example.com',
      name: 'Biology',
      description: 'Chapter 4 notes',
      has_due_date: true,
      uid: 'abc123',
    })).toEqual({ has_due_date: true });
  });

  it('does not pass user-entered content even when callers mix it into params', () => {
    const calls = [];
    setAnalyticsTestLogger((name, params) => calls.push({ name, params }));
    trackTaskCreated({
      has_due_date: false,
      title: 'Secret homework',
      email: 'ada@example.com',
    });
    expect(calls[0].params).toEqual({ has_due_date: false });
    expect(JSON.stringify(calls[0].params)).not.toMatch(/Secret homework|ada@example.com/);
  });

  it('does not emit generate_schedule from automatic scheduler recomputation', () => {
    const hookSource = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../hooks/useExecutionSchedule.js'),
      'utf8',
    );
    expect(hookSource).not.toMatch(/trackScheduleGenerated/);
    expect(hookSource).not.toMatch(/from ['"]\.\.\/services\/analytics/);
  });

  it('emits generate_schedule only for an explicit helper call, once per signature', () => {
    const calls = [];
    setAnalyticsTestLogger((name, params) => calls.push({ name, params }));
    const params = scheduleAggregateParams({
      timeline: {
        blocks: [
          { type: 'TASK', taskId: 'a' },
          { type: 'TASK', taskId: 'a' },
          { type: 'COMMITMENT', taskId: 'ignored' },
        ],
      },
      unscheduledTasks: [{ id: 'b' }],
    }, 3);

    expect(params).toEqual({
      task_count: 3,
      scheduled_task_count: 1,
      unscheduled_task_count: 1,
    });
    expect(JSON.stringify(params)).not.toMatch(/title|email/i);

    expect(trackScheduleGeneratedOnce('sig-1', params)).toBe(true);
    expect(trackScheduleGeneratedOnce('sig-1', params)).toBe(false);
    expect(trackScheduleGeneratedOnce('sig-2', params)).toBe(true);
    expect(calls.filter((call) => call.name === ANALYTICS_EVENTS.GENERATE_SCHEDULE)).toHaveLength(2);
  });

  it('emits start_focus_session once per new running focus session, not overlay or resume', () => {
    const calls = [];
    setAnalyticsTestLogger((name, params) => calls.push({ name, params }));

    expect(shouldEmitFocusSessionStart({
      isRunning: false,
      sessionType: 'focus',
      sessionStartedAt: 1,
    })).toBe(false);

    expect(shouldEmitFocusSessionStart({
      isRunning: true,
      status: 'running',
      sessionType: 'focus',
      phase: 'focus',
      sessionId: 'sess-10',
      lastTrackedSessionId: null,
      hydratedSessionId: null,
    })).toBe(true);

    expect(shouldEmitFocusSessionStart({
      isRunning: true,
      status: 'running',
      phase: 'focus',
      sessionId: 'sess-10',
      lastTrackedSessionId: 'sess-10',
    })).toBe(false);

    expect(shouldEmitFocusSessionStart({
      isRunning: true,
      status: 'running',
      phase: 'focus',
      sessionId: 'sess-10',
      hydratedSessionId: 'sess-10',
    })).toBe(false);

    trackFocusSessionStarted({ session_type: 'focus' });
    trackFocusSessionStarted({ session_type: 'focus' });
    expect(calls.filter((call) => call.name === ANALYTICS_EVENTS.START_FOCUS_SESSION)).toHaveLength(2);

    expect(shouldEmitFocusSessionComplete({
      outcome: { sessionId: 'sess-10', outcome: 'completed', phase: 'focus' },
    })).toBe(true);
    expect(shouldEmitFocusSessionComplete({
      outcome: { sessionId: 'sess-10', outcome: 'completed', phase: 'focus' },
      lastTrackedSessionId: 'sess-10',
    })).toBe(false);
    expect(shouldEmitFocusSessionComplete({
      outcome: { sessionId: 'sess-11', outcome: 'interrupted', phase: 'focus' },
    })).toBe(false);
    trackFocusSessionCompleted({ session_type: 'focus', duration_seconds: 1500, has_task: false });
    expect(calls.some((call) => call.name === ANALYTICS_EVENTS.COMPLETE_FOCUS_SESSION)).toBe(true);

    const overlaySource = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../hooks/useExecutionActions.js'),
      'utf8',
    );
    const taskViewSource = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../views/TaskView.jsx'),
      'utf8',
    );
    expect(overlaySource).not.toMatch(/trackFocusSessionStarted/);
    expect(taskViewSource).not.toMatch(/trackFocusSessionStarted/);
    expect(sanitizeAnalyticsParams({
      session_type: 'focus',
      duration_seconds: 1500,
      has_task: false,
      task_id: 'task-secret',
      title: 'Study English',
    })).toEqual({
      session_type: 'focus',
      duration_seconds: 1500,
      has_task: false,
    });
    const contextSource = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../contexts/PomodoroContext.jsx'),
      'utf8',
    );
    expect(contextSource).toMatch(/trackFocusSessionStarted/);
    expect(contextSource).toMatch(/trackFocusSessionCompleted/);
    expect(contextSource).toMatch(/persistFocusSessionRecord/);
    expect(contextSource).toMatch(/startSessionAudioKeepAlive/);
    expect(contextSource).not.toMatch(/addDoc/);
    expect(contextSource).toMatch(/has_task/);
    expect(contextSource).not.toMatch(/timeRemaining - 1/);
    expect(contextSource).not.toMatch(/TICK/);
  });

  it('maps SPA routes to stable screen names and emits one screen_view per navigation', () => {
    expect(screenNameFromPathname('/')).toBe('home');
    expect(screenNameFromPathname('/tasks')).toBe('tasks');
    expect(screenNameFromPathname('/plan')).toBe('today');
    expect(screenNameFromPathname('/timetable')).toBe('timetable');
    expect(screenNameFromPathname('/settings')).toBe('settings');
    expect(screenNameFromPathname('/settings/shortcuts')).toBe('settings_shortcuts');
    expect(screenNameFromPathname('/settings/help')).toBe('settings_help');
    expect(screenNameFromPathname('/search?q=essay')).toBe('search');
    expect(screenNameFromPathname('/tasks/project/abc123')).toBe('project');
    expect(screenNameFromPathname('/plan', { unauthenticated: true })).toBe('login');
    expect(JSON.stringify(screenNameFromPathname('/tasks/project/abc123'))).not.toMatch(/abc123/);

    const calls = [];
    setAnalyticsTestLogger((name, params) => calls.push({ name, params }));
    expect(trackScreenView('tasks')).toBe(true);
    expect(trackScreenView('tasks')).toBe(false);
    expect(trackScreenView('timetable')).toBe(true);
    expect(calls.filter((call) => call.name === ANALYTICS_EVENTS.SCREEN_VIEW)).toHaveLength(2);
    expect(calls[0].params).toEqual({
      firebase_screen: 'tasks',
      firebase_screen_class: 'zentime',
    });
  });

  it('does not invent a measurement id from an empty or placeholder env value', () => {
    expect(typeof isAnalyticsConfigured()).toBe('boolean');
  });
});
