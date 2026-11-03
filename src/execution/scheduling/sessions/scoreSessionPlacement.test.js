import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULING_CONFIG, resolveSchedulingConfig } from '../../config/schedulingConfig.js';
import {
  enumerateSessionStarts,
  fragmentsAfterPlacement,
  scoreSessionPlacement,
} from './scoreSessionPlacement.js';
import { candidateSessionStarts, selectSessionSlot } from './planDaySessions.js';
import { parsePeakRanges } from '../slotQuality.js';

const config = resolveSchedulingConfig();

describe('enumerateSessionStarts', () => {
  it('snaps unaligned window edges onto the 5-minute clock grid', () => {
    const window = { dateKey: '2026-08-05', startMinutes: 16 * 60 + 32, endMinutes: 20 * 60 };
    const starts = enumerateSessionStarts({ window, config });
    expect(starts[0]).toBe(16 * 60 + 35);
    expect(starts.every((start) => start % 5 === 0)).toBe(true);
    expect(starts).not.toContain(16 * 60 + 32);
  });

  it('offers every grid position in a long window, not just the edges', () => {
    const window = { dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 };
    const starts = enumerateSessionStarts({ window, config });

    expect(starts.length).toBeGreaterThan(10);
    expect(starts[0]).toBe(window.startMinutes);
    expect(starts).toContain(12 * 60);
    expect(starts).toContain(14 * 60);
    expect(starts[starts.length - 1]).toBeLessThanOrEqual(window.endMinutes - config.fill.minTaskMinutes);
  });

  it('matches candidateSessionStarts export', () => {
    const window = { dateKey: '2026-08-05', startMinutes: 480, endMinutes: 1020 };
    const peakRanges = parsePeakRanges(['09:00-12:00']);

    expect(candidateSessionStarts({ window, config, peakRanges }))
      .toEqual(enumerateSessionStarts({ window, config, peakRanges }));
  });
});

describe('scoreSessionPlacement', () => {
  const window = { dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 };

  it('prefers a balanced start over one that leaves a multi-hour hole', () => {
    const sessionMinutes = 90;
    const common = {
      window,
      sessionMinutes,
      slotQuality: 70,
      energyFit: 70,
      config,
      poolMinutes: 240,
      remainingCapacity: 300,
    };

    const edge = scoreSessionPlacement({ ...common, startMinutes: 8 * 60 });
    const middle = scoreSessionPlacement({ ...common, startMinutes: 11 * 60 + 15 });

    expect(middle.total).toBeGreaterThan(edge.total);
    expect(middle.gap).toBeGreaterThan(edge.gap);
  });

  it('scores edge placement worse when it strands most of the window unused', () => {
    const sessionMinutes = 45;
    const edge = scoreSessionPlacement({
      window,
      startMinutes: window.startMinutes,
      sessionMinutes,
      slotQuality: 60,
      energyFit: 60,
      config,
      poolMinutes: 180,
      remainingCapacity: 200,
    });
    const distributed = scoreSessionPlacement({
      window,
      startMinutes: 10 * 60,
      sessionMinutes,
      slotQuality: 60,
      energyFit: 60,
      config,
      poolMinutes: 180,
      remainingCapacity: 200,
    });

    const edgeFragments = fragmentsAfterPlacement(
      window,
      window.startMinutes - config.recovery.micro.minMinutes,
      window.startMinutes + sessionMinutes + config.recovery.micro.minMinutes,
      config.fill.minTaskMinutes
    );
    const distributedFragments = fragmentsAfterPlacement(
      window,
      10 * 60 - config.recovery.micro.minMinutes,
      10 * 60 + sessionMinutes + config.recovery.micro.minMinutes,
      config.fill.minTaskMinutes
    );

    expect(Math.max(...edgeFragments.map((f) => f.minutes)))
      .toBeGreaterThan(Math.max(...distributedFragments.map((f) => f.minutes)));
    expect(distributed.total).toBeGreaterThan(edge.total);
  });
});

describe('selectSessionSlot', () => {
  const peakRanges = parsePeakRanges(['09:00-12:00', '14:00-17:00']);
  const slotOptions = {
    peakHourRanges: ['09:00-12:00', '14:00-17:00'],
    energyProfiles: [],
    executionWindowProfiles: [],
    workingHoursEnd: 20 * 60,
    dateKey: '2026-08-05',
  };

  const pool = [
    {
      task: { id: 'a', title: 'Deep work', projectId: 'p1', status: 'pending' },
      duration: 90,
      segmentIndex: 0,
      segmentTotal: 1,
      energy: 'high',
      priorityScore: 80,
    },
    {
      task: { id: 'b', title: 'More work', projectId: 'p1', status: 'pending' },
      duration: 90,
      segmentIndex: 0,
      segmentTotal: 1,
      energy: 'high',
      priorityScore: 70,
    },
  ];

  it('opens the first session at the window start when later slots are only marginally better', () => {
    const windows = [{ dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 }];

    const slot = selectSessionSlot({
      windows,
      pool,
      config,
      slotOptions,
      peakRanges,
      remainingCapacity: 400,
      relaxEnergy: false,
      dateKey: '2026-08-05',
      dayPlannedMinutes: 0,
      dayTargetMinutes: 400,
    });

    // 08:00–09:30 already overlaps the 09:00 peak; waiting an hour buys little.
    expect(slot).not.toBeNull();
    expect(slot.startMinutes).toBe(windows[0].startMinutes);
  });

  it('still waits for a clearly better slot within reach', () => {
    const windows = [{ dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 }];

    const slot = selectSessionSlot({
      windows,
      pool: [pool[0]],
      config,
      slotOptions: { ...slotOptions, peakHourRanges: ['10:00-12:00'] },
      peakRanges: parsePeakRanges(['10:00-12:00']),
      remainingCapacity: 400,
      relaxEnergy: false,
      dateKey: '2026-08-05',
      dayPlannedMinutes: 0,
      dayTargetMinutes: 90,
    });

    expect(slot).not.toBeNull();
    expect(slot.startMinutes).toBeGreaterThan(windows[0].startMinutes);
    expect(slot.startMinutes + 90).toBeGreaterThan(10 * 60);
    expect(slot.startMinutes).toBeLessThanOrEqual(10 * 60);
  });

  it('does not hold the first session for a distant peak', () => {
    const windows = [{ dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 }];

    const slot = selectSessionSlot({
      windows,
      pool: [pool[0]],
      config,
      slotOptions: { ...slotOptions, peakHourRanges: ['15:00-17:00'] },
      peakRanges: parsePeakRanges(['15:00-17:00']),
      remainingCapacity: 400,
      relaxEnergy: false,
      dateKey: '2026-08-05',
      dayPlannedMinutes: 0,
      dayTargetMinutes: 90,
    });

    expect(slot).not.toBeNull();
    expect(slot.startMinutes).toBeLessThan(10 * 60);
  });

  it('breaks score ties by preferring placements that leave less idle gap', () => {
    // A later window keeps the first one from being the day's last, so its
    // trailing fragment still counts as a potential hole.
    const windows = [
      { dateKey: '2026-08-05', startMinutes: 8 * 60, endMinutes: 18 * 60 },
      { dateKey: '2026-08-05', startMinutes: 19 * 60, endMinutes: 20 * 60 },
    ];
    const adminPool = [
      {
        task: { id: 'x', title: 'Admin', status: 'pending' },
        duration: 45,
        segmentIndex: 0,
        segmentTotal: 1,
        energy: 'low',
        priorityScore: 50,
      },
      {
        task: { id: 'y', title: 'More admin', status: 'pending' },
        duration: 45,
        segmentIndex: 0,
        segmentTotal: 1,
        energy: 'low',
        priorityScore: 40,
      },
    ];

    const flatConfig = resolveSchedulingConfig({
      session: {
        startSelection: {
          seekPeakWindows: false,
          qualityWeight: 1,
          densityWeight: 0,
          flexibilityWeight: 0,
          gapPenaltyWeight: 0,
          delayPenaltyPerHour: 0,
        },
      },
    });

    const slot = selectSessionSlot({
      windows,
      pool: adminPool,
      config: flatConfig,
      slotOptions: { ...slotOptions, peakHourRanges: [] },
      peakRanges: [],
      remainingCapacity: 300,
      relaxEnergy: true,
      dateKey: '2026-08-05',
    });

    expect(slot).not.toBeNull();
    expect(slot.startMinutes).toBeGreaterThan(windows[0].startMinutes);
  });
});

describe('startSelection config', () => {
  it('penalises first-session delay and weights gap reduction', () => {
    expect(DEFAULT_SCHEDULING_CONFIG.session.startSelection.delayPenaltyPerHour).toBeGreaterThan(0);
    expect(Number.isFinite(DEFAULT_SCHEDULING_CONFIG.session.startSelection.maxDelayPenalty)).toBe(true);
    expect(DEFAULT_SCHEDULING_CONFIG.session.startSelection.gapPenaltyWeight).toBeGreaterThan(0);
    expect(DEFAULT_SCHEDULING_CONFIG.session.startSelection.densityWeight).toBeGreaterThan(0);
  });
});
