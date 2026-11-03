import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'zentime-rules-test';
const USER_A = 'userA';
const USER_B = 'userB';
const emulatorConfigured = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

/** @type {import('@firebase/rules-unit-testing').RulesTestEnvironment|null} */
let testEnv = null;

describe.skipIf(!emulatorConfigured)('Firestore security rules', () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv?.cleanup();
  });

  const authed = (uid) => testEnv.authenticatedContext(uid).firestore();
  const guest = () => testEnv.unauthenticatedContext().firestore();

  const seedOwned = async (collection, docId, data) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${collection}/${docId}`).set(data);
    });
  };

  describe('tasks', () => {
    it('denies unauthenticated read and write', async () => {
      await seedOwned('tasks', 'taskA', { userId: USER_A, title: 'Task A' });
      await assertFails(guest().doc('tasks/taskA').get());
      await assertFails(guest().doc('tasks/taskA').set({ userId: USER_A, title: 'x' }));
    });

    it('allows owner create/update and denies ownership transfer', async () => {
      const dbA = authed(USER_A);
      await assertSucceeds(dbA.collection('tasks').doc('taskA').set({
        userId: USER_A,
        title: 'Task A',
      }));
      await assertSucceeds(dbA.doc('tasks/taskA').update({ title: 'Updated' }));
      await assertFails(dbA.doc('tasks/taskA').update({ userId: USER_B }));
    });

    it('denies creating a task owned by another user', async () => {
      await assertFails(authed(USER_A).collection('tasks').doc('stolen').set({
        userId: USER_B,
        title: 'Stolen',
      }));
    });

    it('denies cross-user read/update/delete', async () => {
      await seedOwned('tasks', 'taskA', { userId: USER_A, title: 'Task A' });
      const dbB = authed(USER_B);
      await assertFails(dbB.doc('tasks/taskA').get());
      await assertFails(dbB.doc('tasks/taskA').update({ title: 'Hacked' }));
      await assertFails(dbB.doc('tasks/taskA').delete());
    });
  });

  describe.each([
    ['projects', 'projA', { userId: USER_A, name: 'Study' }],
    ['pomodoro_sessions', 'pomoA', { userId: USER_A, duration: 25, completed: true }],
    ['recurring_anchors', 'anchorA', { userId: USER_A, title: 'Gym' }],
  ])('%s ownership', (collection, docId, payload) => {
    it('enforces owner-only access and immutable userId', async () => {
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc(`${collection}/${docId}`).set(payload));
      await assertFails(dbB.doc(`${collection}/${docId}`).get());
      await assertFails(dbB.doc(`${collection}/${docId}`).update({ title: 'x', name: 'x' }));
      await assertFails(dbB.doc(`${collection}/${docId}`).delete());
      await assertFails(dbA.doc(`${collection}/${docId}`).update({ userId: USER_B }));
      await assertSucceeds(dbA.doc(`${collection}/${docId}`).delete());
    });
  });

  describe('daily_plans', () => {
    it('allows only uid-prefixed plan documents for the owner', async () => {
      const planId = `${USER_A}_2026-09-01`;
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc(`daily_plans/${planId}`).set({
        userId: USER_A,
        date: '2026-09-01',
        timetable: [],
      }));
      await assertFails(dbB.doc(`daily_plans/${planId}`).get());
      await assertFails(dbA.doc(`daily_plans/${USER_B}_2026-09-01`).set({
        userId: USER_A,
        date: '2026-09-01',
      }));
      await assertFails(dbA.doc(`daily_plans/${planId}`).update({ userId: USER_B }));
    });
  });

  describe('user_preferences', () => {
    it('requires matching path uid and userId', async () => {
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc(`user_preferences/${USER_A}`).set({
        userId: USER_A,
        onboardingCompleted: true,
      }));
      await assertFails(dbA.doc(`user_preferences/${USER_B}`).set({
        userId: USER_A,
        onboardingCompleted: true,
      }));
      await assertFails(dbA.doc(`user_preferences/${USER_A}`).set({
        userId: USER_B,
        onboardingCompleted: true,
      }));
      await assertFails(dbB.doc(`user_preferences/${USER_A}`).get());
    });
  });

  describe('calendar_connections', () => {
    it('allows owner metadata and rejects token fields', async () => {
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc(`calendar_connections/${USER_A}`).set({
        userId: USER_A,
        provider: 'google_calendar',
        status: 'connected',
      }));
      await assertFails(dbB.doc(`calendar_connections/${USER_A}`).get());
      await assertFails(dbA.doc(`calendar_connections/${USER_A}`).set({
        userId: USER_A,
        accessToken: 'should-not-be-stored',
      }, { merge: true }));
    });
  });

  describe('microsoft_calendar_connections', () => {
    it('allows owner metadata and rejects token fields without touching Google docs', async () => {
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc(`calendar_connections/${USER_A}`).set({
        userId: USER_A,
        provider: 'google_calendar',
        status: 'connected',
      }));
      await assertSucceeds(dbA.doc(`microsoft_calendar_connections/${USER_A}`).set({
        userId: USER_A,
        provider: 'microsoft_calendar',
        status: 'connected',
        readOnly: true,
      }));
      await assertFails(dbB.doc(`microsoft_calendar_connections/${USER_A}`).get());
      await assertFails(dbA.doc(`microsoft_calendar_connections/${USER_A}`).set({
        userId: USER_A,
        refreshToken: 'should-not-be-stored',
      }, { merge: true }));
      const googleSnap = await dbA.doc(`calendar_connections/${USER_A}`).get();
      expect(googleSnap.data().provider).toBe('google_calendar');
    });
  });

  describe('microsoft_calendar_events', () => {
    it('enforces owner-only access and rejects secrets', async () => {
      const dbA = authed(USER_A);
      const dbB = authed(USER_B);
      await assertSucceeds(dbA.doc('microsoft_calendar_events/evtA').set({
        userId: USER_A,
        sourceType: 'microsoft_calendar',
        externalEventId: 'AAMkA',
        title: 'Standup',
      }));
      await assertFails(dbB.doc('microsoft_calendar_events/evtA').get());
      await assertFails(dbA.doc('microsoft_calendar_events/evtA').set({
        userId: USER_A,
        accessToken: 'nope',
      }, { merge: true }));
      await assertSucceeds(dbA.doc('microsoft_calendar_events/evtA').delete());
    });
  });
});
