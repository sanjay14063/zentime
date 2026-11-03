import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In-memory stand-in for one Firestore document. Transactions read a version and retry when
 * another commit landed first, like Firestore's optimistic transactions.
 */
const server = vi.hoisted(() => ({ doc: null, version: 0, transactions: 0 }));

const firestore = vi.hoisted(() => ({
  setDoc: vi.fn(async () => {}),
  doc: vi.fn((_db, collection, id) => ({ path: `${collection}/${id}` })),
  arrayUnion: vi.fn((...values) => ({ __op: 'arrayUnion', values })),
  runTransaction: vi.fn(),
}));

vi.mock('firebase/firestore', () => firestore);
vi.mock('../firebase/config', () => ({ db: {} }));

const {
  buildGraceLedgerUpdate,
  persistFlameAccent,
  persistGraceDates,
  readEarnedMilestones,
  readFlameAccent,
  readGraceLedger,
  recordMilestones,
} = await import('./streakPreferences.js');
const { computeStreak } = await import('./streaks.js');
const { reachedMilestones, unrecordedMilestones } = await import('./streakMilestones.js');

/** Firestore `setDoc(..., { merge: true })`: nested maps merge per field, arrayUnion appends unique values. */
function applyMerge(target, patch) {
  const next = { ...target };
  Object.entries(patch).forEach(([key, value]) => {
    if (value?.__op === 'arrayUnion') {
      const current = Array.isArray(next[key]) ? next[key] : [];
      next[key] = [...current, ...value.values.filter((v) => !current.includes(v))];
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      next[key] = applyMerge(next[key] && typeof next[key] === 'object' ? next[key] : {}, value);
    } else {
      next[key] = value;
    }
  });
  return next;
}

firestore.runTransaction.mockImplementation(async (_db, update) => {
  for (;;) {
    server.transactions += 1;
    const seen = server.version;
    const writes = [];
    const transaction = {
      get: async () => ({ exists: () => server.doc != null, data: () => server.doc }),
      set: (_ref, data, options) => {
        expect(options).toEqual({ merge: true });
        writes.push(data);
      },
    };
    const result = await update(transaction);
    await Promise.resolve();
    if (server.version !== seen) continue;
    if (writes.length > 0) {
      writes.forEach((data) => { server.doc = applyMerge(server.doc ?? {}, data); });
      server.version += 1;
    }
    return result;
  }
});

const sevenDays = ['2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-10-12'];
const reachedFor = (dates) => reachedMilestones(computeStreak({ activityDates: dates, todayKey: dates[dates.length - 1] }));

describe('streak preferences', () => {
  beforeEach(() => {
    firestore.setDoc.mockClear();
  });

  it('reads an empty ledger for users without streak preferences', () => {
    expect(readGraceLedger(undefined)).toEqual([]);
    expect(readGraceLedger({ onboardingCompleted: true })).toEqual([]);
    expect(readGraceLedger({ streak: null })).toEqual([]);
    expect(readGraceLedger({ streak: { graceDates: 'nope' } })).toEqual([]);
    expect(readGraceLedger({ streak: { graceDates: ['2026-10-11', 'bad', '2026-10-03'] } }))
      .toEqual(['2026-10-03', '2026-10-11']);
  });

  it('writes only the owner id and the grace ledger as a merge', async () => {
    await persistGraceDates('uid-1', ['2026-10-11', 'bad', '2026-10-11']);
    expect(firestore.setDoc).toHaveBeenCalledTimes(1);
    const [ref, payload, options] = firestore.setDoc.mock.calls[0];
    expect(ref.path).toBe('user_preferences/uid-1');
    expect(options).toEqual({ merge: true });
    expect(Object.keys(payload).sort()).toEqual(['streak', 'userId']);
    expect(Object.keys(payload.streak)).toEqual(['graceDates']);
    expect(payload.streak.graceDates).toEqual({ __op: 'arrayUnion', values: ['2026-10-11'] });
  });

  it('skips writes without a user or new dates', async () => {
    expect(await persistGraceDates(null, ['2026-10-11'])).toBe(false);
    expect(await persistGraceDates('uid-1', [])).toBe(false);
    expect(await persistGraceDates('uid-1', ['invalid'])).toBe(false);
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });

  it('leaves existing preference fields intact', () => {
    const existing = {
      userId: 'uid-1',
      onboardingCompleted: true,
      onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
      scheduleConflicts: { c1: { status: 'open' } },
      streak: { graceDates: ['2026-09-20'], futureFlag: true },
    };
    const merged = applyMerge(existing, buildGraceLedgerUpdate('uid-1', ['2026-10-11']));
    expect(merged).toEqual({
      ...existing,
      streak: { graceDates: ['2026-09-20', '2026-10-11'], futureFlag: true },
    });
  });

  it('creates the ledger for a document that has no streak field yet', () => {
    const merged = applyMerge({ userId: 'uid-1', onboardingCompleted: true }, buildGraceLedgerUpdate('uid-1', ['2026-10-11']));
    expect(merged).toEqual({ userId: 'uid-1', onboardingCompleted: true, streak: { graceDates: ['2026-10-11'] } });
  });

  it('does not grant extra grace when several tabs record the same day', () => {
    const history = ['2026-10-09', '2026-10-10', '2026-10-12'];
    let stored = { userId: 'uid-1', onboardingCompleted: true };
    for (let tab = 0; tab < 3; tab += 1) {
      const { graceToPersist } = computeStreak({ activityDates: history, graceLedger: [], todayKey: '2026-10-12' });
      stored = applyMerge(stored, buildGraceLedgerUpdate('uid-1', graceToPersist));
    }
    expect(stored.streak.graceDates).toEqual(['2026-10-11']);
    const after = computeStreak({ activityDates: history, graceLedger: readGraceLedger(stored), todayKey: '2026-10-12' });
    expect(after.graceToPersist).toEqual([]);
    expect(after.graceDates).toEqual(['2026-10-11']);
  });
});

describe('milestone persistence', () => {
  beforeEach(() => {
    server.doc = null;
    server.version = 0;
    server.transactions = 0;
    firestore.setDoc.mockClear();
  });

  it('records reached milestones for a user with no reward history', async () => {
    server.doc = { userId: 'uid-1', onboardingCompleted: true };
    expect(readEarnedMilestones(server.doc)).toEqual({});
    const recorded = await recordMilestones('uid-1', reachedFor(sevenDays));
    expect(recorded.map((m) => m.days)).toEqual([3, 7]);
    expect(server.doc).toEqual({
      userId: 'uid-1',
      onboardingCompleted: true,
      streak: {
        milestones: {
          3: { reachedOn: '2026-10-08', graceDays: 0 },
          7: { reachedOn: '2026-10-12', graceDays: 0 },
        },
      },
    });
  });

  it('creates the record when the preferences document does not exist', async () => {
    const recorded = await recordMilestones('uid-1', reachedFor(sevenDays.slice(0, 3)));
    expect(recorded.map((m) => m.days)).toEqual([3]);
    expect(server.doc.userId).toBe('uid-1');
  });

  it('keeps existing preference fields and streak state intact', async () => {
    const existing = {
      userId: 'uid-1',
      onboardingCompleted: true,
      scheduleConflicts: { c1: { status: 'open' } },
      streak: {
        graceDates: ['2026-09-20'],
        flameAccent: 'twilight',
        milestones: { 3: { reachedOn: '2026-09-03', graceDays: 0 } },
      },
    };
    server.doc = structuredClone(existing);
    const recorded = await recordMilestones('uid-1', reachedFor(sevenDays));
    expect(recorded.map((m) => m.days)).toEqual([7]);
    expect(server.doc).toEqual({
      ...existing,
      streak: {
        ...existing.streak,
        milestones: {
          3: { reachedOn: '2026-09-03', graceDays: 0 },
          7: { reachedOn: '2026-10-12', graceDays: 0 },
        },
      },
    });
  });

  it('never awards a milestone twice across repeated calculations and reloads', async () => {
    const first = await recordMilestones('uid-1', reachedFor(sevenDays));
    expect(first).toHaveLength(2);
    const versionAfterFirst = server.version;

    for (let reload = 0; reload < 3; reload += 1) {
      const earned = readEarnedMilestones(server.doc);
      const pending = unrecordedMilestones(reachedFor(sevenDays), earned);
      expect(pending).toEqual([]);
      expect(await recordMilestones('uid-1', reachedFor(sevenDays))).toEqual([]);
    }
    expect(server.version).toBe(versionAfterFirst);
  });

  it('lets only one of several concurrent tabs record and announce a milestone', async () => {
    server.doc = { userId: 'uid-1' };
    const results = await Promise.all([1, 2, 3].map(() => recordMilestones('uid-1', reachedFor(sevenDays))));
    const announced = results.filter((recorded) => recorded.length > 0);
    expect(announced).toHaveLength(1);
    expect(announced[0].map((m) => m.days)).toEqual([3, 7]);
    expect(server.transactions).toBeGreaterThan(3);
    expect(Object.keys(server.doc.streak.milestones)).toEqual(['3', '7']);
  });

  it('keeps earned rewards when another device has less history loaded', async () => {
    await recordMilestones('uid-1', reachedFor(sevenDays));
    const recorded = await recordMilestones('uid-1', reachedFor(['2026-10-12']));
    expect(recorded).toEqual([]);
    expect(Object.keys(readEarnedMilestones(server.doc))).toEqual(['3', '7']);
  });

  it('skips the transaction when there is nothing to record', async () => {
    expect(await recordMilestones('uid-1', [])).toEqual([]);
    expect(await recordMilestones(null, reachedFor(sevenDays))).toEqual([]);
    expect(server.transactions).toBe(0);
  });

  it('stores only unlockable flame accents as a field merge', async () => {
    expect(await persistFlameAccent('uid-1', 'tide')).toBe(true);
    const [ref, payload, options] = firestore.setDoc.mock.calls[0];
    expect(ref.path).toBe('user_preferences/uid-1');
    expect(payload).toEqual({ userId: 'uid-1', streak: { flameAccent: 'tide' } });
    expect(options).toEqual({ merge: true });
    expect(await persistFlameAccent('uid-1', 'gold-plated')).toBe(false);
    expect(readFlameAccent({ streak: { flameAccent: 'tide' } })).toBe('tide');
    expect(readFlameAccent({ streak: { flameAccent: 'nope' } })).toBeNull();
    expect(readFlameAccent(undefined)).toBeNull();
  });
});
