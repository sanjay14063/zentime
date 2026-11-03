import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const firestore = vi.hoisted(() => ({
  addDoc: vi.fn(async () => ({ id: 'new' })),
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  setDoc: vi.fn(async () => {}),
  arrayUnion: vi.fn((...values) => ({ values })),
}));

vi.mock('firebase/firestore', () => firestore);
vi.mock('../firebase/config', () => ({ db: {} }));
vi.mock('../contexts/AuthContext.jsx', () => ({ useAuth: () => ({ user: { uid: 'u1' } }) }));
vi.mock('../services/schedulingPreferences', () => ({
  loadSchedulingPreferences: () => ({ executionIntensity: 'PRODUCTIVE' }),
  saveSchedulingPreferences: vi.fn(),
}));

const { default: OnboardingWizard } = await import('./OnboardingWizard.jsx');
const { WIZARD_MODE } = await import('../services/tutorialState.js');
const { ONBOARDING_STEP_IDS } = await import('../services/tutorialContent.js');

const render = (props = {}) => renderToStaticMarkup(
  <OnboardingWizard onFinish={() => {}} onSkip={() => {}} {...props} />,
);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('OnboardingWizard', () => {
  it('is an accessible modal dialog with a labelled title and description', () => {
    const html = render();
    expect(html).toMatch(/role="dialog"/);
    expect(html).toMatch(/aria-modal="true"/);
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)[1];
    const describedBy = html.match(/aria-describedby="([^"]+)"/)[1];
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toMatch(/<h2[^>]*tabindex="-1"[^>]*>Welcome to ZenTime<\/h2>/);
  });

  it('shows progress, Continue and Skip on the first step, without Back', () => {
    const html = render();
    expect(text(html)).toContain(`Step 1 of ${ONBOARDING_STEP_IDS.length}`);
    expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="1"/);
    expect(html).toContain(`aria-valuetext="Step 1 of ${ONBOARDING_STEP_IDS.length}: Welcome to ZenTime"`);
    expect(text(html)).toContain('Continue');
    expect(text(html)).toContain('Skip tour');
    expect(html).toContain('aria-label="Skip walkthrough"');
    expect(text(html)).not.toContain('Back');
    expect(text(html)).not.toContain('Finish');
  });

  it('explains how tasks, commitments, the timetable and focus sessions connect', () => {
    const body = text(render());
    for (const label of ['Tasks', 'Commitments', 'Timetable', 'Focus sessions']) expect(body).toContain(label);
    expect(body).toContain('Nothing is created for you');
  });

  it('walks through each feature in order', () => {
    const titles = ONBOARDING_STEP_IDS.map((_, index) => {
      const html = render({ initialStep: index });
      return html.match(/<h2[^>]*>([^<]+)<\/h2>/)[1];
    });
    expect(titles).toEqual([
      'Welcome to ZenTime',
      'Create and organise tasks',
      'Add fixed commitments',
      'Set your availability',
      'Read your timetable',
      'Run a focus session',
      'Track progress and streaks',
    ]);
  });

  it('keeps the commitment templates and custom commitment form', () => {
    const html = render({ initialStep: 2 });
    for (const template of ['Work', 'School', 'Gym', 'Sleep']) {
      expect(html).toContain(`aria-label="Add ${template},`);
    }
    expect(html).toContain('aria-label="Commitment name"');
    expect(html).toMatch(/type="time"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Mon</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Sun</);
    expect(text(html)).toContain('This step is optional');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add commitment<\/button>/);
  });

  it('offers execution intensity on the availability step', () => {
    const body = text(render({ initialStep: 3 }));
    expect(body).toContain('execution window');
    expect(body).toContain('Execution intensity');
    expect(body).toContain('Add a Sleep commitment');
  });

  it('ends with Finish, Back and an opt-out for tips instead of Skip', () => {
    const html = render({ initialStep: ONBOARDING_STEP_IDS.length - 1 });
    const body = text(html);
    expect(body).toContain('Finish');
    expect(body).toContain('Back');
    expect(body).not.toContain('Skip tour');
    expect(body).not.toContain('Continue');
    expect(html).toMatch(/<input type="checkbox" checked=""\/>/);
    expect(body).toContain('Show short tips as I explore');
    expect(body).toContain('Settings → Learn ZenTime');
  });

  it('labels the exit as Close when replayed from Learn ZenTime', () => {
    const html = render({ mode: WIZARD_MODE.RESTART });
    expect(text(html)).toContain('Close');
    expect(text(html)).not.toContain('Skip tour');
    expect(html).toContain('aria-label="Close walkthrough"');
  });

  it('creates no tasks or commitments just by being shown', () => {
    for (let step = 0; step < ONBOARDING_STEP_IDS.length; step += 1) render({ initialStep: step });
    expect(firestore.addDoc).not.toHaveBeenCalled();
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });
});
