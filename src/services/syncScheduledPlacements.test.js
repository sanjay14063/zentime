import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateDoc = vi.fn(() => Promise.resolve());
vi.mock('firebase/firestore', () => ({
  doc: (_db, collection, id) => ({ path: `${collection}/${id}` }),
  updateDoc: (...args) => updateDoc(...args),
}));
vi.mock('../firebase/config', () => ({ db: {} }));

const {
  isSamePlacement,
  planScheduledPlacementWrites,
  previousSlotConflictsWithCommitment,
  syncScheduledPlacements,
} = await import('./syncScheduledPlacements.js');

const DAY = '2026-08-05';
const iso = (minutes, dateKey = DAY) => `${dateKey}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00.000Z`;

function taskBlock(taskId, startMinutes, endMinutes, dateKey = DAY) {
  return { id: `b-${taskId}-${startMinutes}`, type: 'TASK', taskId, dateKey, startMinutes, endMinutes };
}

function commitment(id, startMinutes, endMinutes, dateKey = DAY) {
  return { id, type: 'COMMITMENT', commitmentId: id, dateKey, startMinutes, endMinutes, title: id };
}

function storedTask(id, startMinutes, endMinutes) {
  return { id, title: id, status: 'todo', scheduledStart: iso(startMinutes), scheduledEnd: iso(endMinutes) };
}

beforeEach(() => updateDoc.mockClear());

describe('placement writes', () => {
  it('writes nothing when every placement is unchanged', () => {
    const timeline = { blocks: [taskBlock('a', 600, 660), taskBlock('b', 700, 760)] };
    const tasks = [storedTask('a', 600, 660), storedTask('b', 700, 760)];
    expect(planScheduledPlacementWrites({ timeline, tasks })).toEqual([]);
  });

  it('treats equivalent ISO formats as the same placement', () => {
    expect(isSamePlacement(
      { scheduledStart: '2026-08-05T10:00:00Z', scheduledEnd: '2026-08-05T11:00:00Z' },
      { scheduledStart: iso(600), scheduledEnd: iso(660) },
    )).toBe(true);
  });

  it('is idempotent once the first sync has been applied', () => {
    const timeline = { blocks: [taskBlock('a', 615, 675)] };
    const tasks = [storedTask('a', 600, 660)];
    const [first] = planScheduledPlacementWrites({ timeline, tasks });
    const applied = [{ ...tasks[0], ...first.payload }];
    expect(planScheduledPlacementWrites({ timeline, tasks: applied })).toEqual([]);
  });

  it('writes a first placement without any reschedule metadata', () => {
    const timeline = { blocks: [taskBlock('a', 600, 660)] };
    const [write] = planScheduledPlacementWrites({ timeline, tasks: [{ id: 'a', title: 'a', status: 'todo' }] });
    expect(write.payload).toMatchObject({ scheduledStart: iso(600), scheduledEnd: iso(660) });
    expect(write.payload).not.toHaveProperty('scheduleChangeReason');
  });

  it('does not label unrelated tasks as rescheduled after a commitment-only change', () => {
    const before = [storedTask('meeting-slot', 600, 660), storedTask('unrelated', 900, 960)];
    const timeline = {
      blocks: [
        commitment('new-meeting', 600, 660),
        taskBlock('meeting-slot', 680, 740),
        taskBlock('unrelated', 960, 1020),
      ],
    };
    const writes = Object.fromEntries(
      planScheduledPlacementWrites({ timeline, tasks: before }).map((w) => [w.taskId, w.payload]),
    );
    expect(writes['meeting-slot'].scheduleChangeReason).toBe('automatic_conflict_resolution');
    expect(writes['meeting-slot'].previousScheduledStart).toBe(iso(600));
    expect(writes.unrelated.scheduledStart).toBe(iso(960));
    expect(writes.unrelated).not.toHaveProperty('scheduleChangeReason');
    expect(writes.unrelated).not.toHaveProperty('previousScheduledStart');
  });

  it('does not label a task as conflict-resolved when time simply moved on', () => {
    const timeline = { blocks: [taskBlock('late', 615, 675)] };
    const [write] = planScheduledPlacementWrites({ timeline, tasks: [storedTask('late', 600, 660)] });
    expect(write.payload).not.toHaveProperty('scheduleChangeReason');
  });

  it('detects a stored slot that now overlaps a commitment', () => {
    const timeline = { blocks: [commitment('x', 630, 700)] };
    expect(previousSlotConflictsWithCommitment(storedTask('t', 600, 660), timeline)).toBe(true);
    expect(previousSlotConflictsWithCommitment(storedTask('t', 700, 760), timeline)).toBe(false);
  });

  it('skips completed tasks', () => {
    const timeline = { blocks: [taskBlock('done', 600, 660)] };
    expect(planScheduledPlacementWrites({
      timeline,
      tasks: [{ id: 'done', status: 'completed' }, { id: 'done2', completed: true }],
    })).toEqual([]);
  });
});

describe('syncScheduledPlacements', () => {
  const timeline = { blocks: [taskBlock('a', 615, 675)] };
  const tasks = [storedTask('a', 600, 660)];

  it('issues no Firestore writes for unchanged placements', async () => {
    const count = await syncScheduledPlacements({ timeline, tasks: [storedTask('a', 615, 675)], userId: 'u1' });
    expect(count).toBe(0);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('writes changed placements once', async () => {
    const count = await syncScheduledPlacements({ timeline, tasks, userId: 'u1' });
    expect(count).toBe(1);
    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(updateDoc.mock.calls[0][0]).toEqual({ path: 'tasks/a' });
  });

  it('does not write when a newer schedule has superseded this one', async () => {
    const count = await syncScheduledPlacements({ timeline, tasks, userId: 'u1', isStale: () => true });
    expect(count).toBe(0);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('does nothing without a signed-in user', async () => {
    expect(await syncScheduledPlacements({ timeline, tasks, userId: null })).toBe(0);
    expect(updateDoc).not.toHaveBeenCalled();
  });
});
