import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In-memory stand-in for one `user_preferences` document with Firestore's `merge: true`
 * semantics: maps merge deeply, other values (including arrays) replace, `arrayUnion` appends.
 */
const server = vi.hoisted(() => ({ doc: null }));

const firestore = vi.hoisted(() => {
  const isOp = (value) => value && typeof value === 'object' && value.__op === 'arrayUnion';
  const isMap = (value) => value && typeof value === 'object' && !Array.isArray(value) && !isOp(value);
  const merge = (target = {}, patch = {}) => {
    const out = { ...target };
    for (const [key, value] of Object.entries(patch)) {
      if (isOp(value)) {
        const current = Array.isArray(out[key]) ? out[key] : [];
        out[key] = [...current, ...value.values.filter((v) => !current.includes(v))];
      } else if (isMap(value)) {
        out[key] = merge(isMap(out[key]) ? out[key] : {}, value);
      } else {
        out[key] = value;
      }
    }
    return out;
  };
  return {
    merge,
    setDoc: vi.fn(async (_ref, update, options) => {
      if (!options?.merge) throw new Error('tutorial writes must merge');
      server.doc = merge(server.doc ?? {}, update);
    }),
    doc: vi.fn((_db, collection, id) => ({ path: `${collection}/${id}` })),
    arrayUnion: vi.fn((...values) => ({ __op: 'arrayUnion', values })),
  };
});

vi.mock('firebase/firestore', () => firestore);
vi.mock('../firebase/config', () => ({ db: {} }));

const {
  buildOnboardingFinishUpdate,
  buildOnboardingSkipUpdate,
  buildTipDismissalUpdate,
  buildTipsEnabledUpdate,
  persistOnboardingFinish,
  persistOnboardingSkip,
  persistTipDismissal,
  persistTipsEnabled,
} = await import('./tutorialPreferences.js');
const { WIZARD_MODE, readTutorialPrefs, resolveOnboardingGate, ONBOARDING_GATE } = await import('./tutorialState.js');

const NOW = new Date('2026-10-12T09:30:00.000Z');

/** A long-time user: onboarding predates this feature and other features own most of the doc. */
const EXISTING_USER = {
  userId: 'u1',
  scheduleConflicts: { items: [{ id: 'c1', status: 'open' }], updatedAt: '2026-10-10T08:00:00.000Z' },
  streak: {
    graceDates: ['2026-10-03'],
    milestones: { 3: { reachedOn: '2026-10-05', graceDays: 0 } },
    flameAccent: 'twilight',
  },
};

beforeEach(() => {
  server.doc = null;
  firestore.setDoc.mockClear();
});

describe('update builders', () => {
  it('first-run finish marks onboarding complete and starts tips fresh', () => {
    expect(buildOnboardingFinishUpdate({ uid: 'u1', mode: WIZARD_MODE.FIRST_RUN, tipsEnabled: true, now: NOW })).toEqual({
      userId: 'u1',
      onboardingCompleted: true,
      onboardingCompletedAt: NOW.toISOString(),
      tutorial: { tipsEnabled: true, dismissedTips: [] },
    });
  });

  it('a restarted walkthrough keeps the original completion time', () => {
    const update = buildOnboardingFinishUpdate({ uid: 'u1', mode: WIZARD_MODE.RESTART, tipsEnabled: false, now: NOW });
    expect(update).not.toHaveProperty('onboardingCompletedAt');
    expect(update.tutorial).toEqual({ tipsEnabled: false, dismissedTips: [] });
  });

  it('skipping the first run completes onboarding; skipping a restart writes nothing', () => {
    expect(buildOnboardingSkipUpdate({ uid: 'u1', mode: WIZARD_MODE.FIRST_RUN, now: NOW })).toEqual({
      userId: 'u1',
      onboardingCompleted: true,
      onboardingCompletedAt: NOW.toISOString(),
      tutorial: { tipsEnabled: true },
    });
    expect(buildOnboardingSkipUpdate({ uid: 'u1', mode: WIZARD_MODE.RESTART, now: NOW })).toBeNull();
  });

  it('only records known tips, and always includes userId for the security rules', () => {
    expect(buildTipDismissalUpdate('u1', 'stats-monthly')).toEqual({
      userId: 'u1',
      tutorial: { dismissedTips: { __op: 'arrayUnion', values: ['stats-monthly'] } },
    });
    expect(buildTipDismissalUpdate('u1', 'not-a-tip')).toBeNull();
    expect(buildTipsEnabledUpdate('u1', 0)).toEqual({ userId: 'u1', tutorial: { tipsEnabled: false } });
  });
});

describe('merge-safe persistence', () => {
  it('a new user who finishes gets a document that keeps onboarding closed after refresh', async () => {
    await persistOnboardingFinish('u1', { mode: WIZARD_MODE.FIRST_RUN, tipsEnabled: true, now: NOW });
    expect(server.doc.onboardingCompleted).toBe(true);
    const prefs = { uid: 'u1', data: server.doc, fromCache: false };
    expect(resolveOnboardingGate('u1', prefs)).toBe(ONBOARDING_GATE.HIDE);
    expect(readTutorialPrefs(server.doc)).toEqual({ tipsEnabled: true, dismissedTips: [] });
  });

  it('an existing user’s schedule conflicts and streak data survive finishing, skipping and tips', async () => {
    server.doc = structuredClone(EXISTING_USER);

    await persistOnboardingSkip('u1', { mode: WIZARD_MODE.FIRST_RUN, now: NOW });
    await persistTipDismissal('u1', 'tasks-capture');
    await persistTipDismissal('u1', 'tasks-capture');
    await persistTipsEnabled('u1', false);

    expect(server.doc.scheduleConflicts).toEqual(EXISTING_USER.scheduleConflicts);
    expect(server.doc.streak).toEqual(EXISTING_USER.streak);
    expect(server.doc.onboardingCompleted).toBe(true);
    expect(server.doc.tutorial).toEqual({ tipsEnabled: false, dismissedTips: ['tasks-capture'] });
    for (const [, , options] of firestore.setDoc.mock.calls) expect(options).toEqual({ merge: true });
  });

  it('restarting and finishing again brings dismissed tips back without touching other fields', async () => {
    server.doc = {
      ...structuredClone(EXISTING_USER),
      onboardingCompleted: true,
      onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
      tutorial: { tipsEnabled: false, dismissedTips: ['tasks-capture', 'stats-monthly'] },
    };

    await persistOnboardingFinish('u1', { mode: WIZARD_MODE.RESTART, tipsEnabled: true, now: NOW });

    expect(server.doc.onboardingCompletedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(server.doc.tutorial).toEqual({ tipsEnabled: true, dismissedTips: [] });
    expect(server.doc.streak).toEqual(EXISTING_USER.streak);
  });

  it('skipping a restarted walkthrough leaves the document alone', async () => {
    server.doc = { userId: 'u1', onboardingCompleted: true, tutorial: { tipsEnabled: false } };
    const wrote = await persistOnboardingSkip('u1', { mode: WIZARD_MODE.RESTART });
    expect(wrote).toBe(false);
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });

  it('writes nothing without a signed-in user', async () => {
    expect(await persistTipsEnabled(null, true)).toBe(false);
    expect(await persistTipDismissal('', 'tasks-capture')).toBe(false);
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });

  it('writes go to the signed-in account’s own document', async () => {
    await persistTipDismissal('u2', 'streak-flame');
    expect(firestore.doc).toHaveBeenLastCalledWith({}, 'user_preferences', 'u2');
    expect(firestore.setDoc.mock.calls[0][1].userId).toBe('u2');
  });
});
