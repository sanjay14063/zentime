import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import {
  annotateWindowsWithQuality,
  computeEffectiveAvailableMinutes,
  historicalQualityFromProfiles,
  MIN_ENERGY_PROFILE_SAMPLES,
  MIN_EXECUTION_WINDOW_SAMPLES,
  scoreSlotQuality,
  scoreTaskEnergyFit,
} from './slotQuality.js';

const BASE = '2026-08-04';

describe('slotQuality', () => {
  it('scores peak windows higher than late evening', () => {
    const afternoonPeak = scoreSlotQuality(
      { startMinutes: 840, endMinutes: 990 },
      { peakHourRanges: ['14:00-17:00'] }
    );
    const lateEvening = scoreSlotQuality(
      { startMinutes: 1140, endMinutes: 1260 },
      { peakHourRanges: ['14:00-17:00'] }
    );

    expect(afternoonPeak).toBeGreaterThan(lateEvening);
    expect(afternoonPeak).toBeGreaterThanOrEqual(80);
    expect(lateEvening).toBeLessThan(55);
  });

  it('weights effective capacity by slot quality', () => {
    const windows = [
      { startMinutes: 840, endMinutes: 930 },
      { startMinutes: 1140, endMinutes: 1230 },
    ];
    const scored = annotateWindowsWithQuality(windows, {
      peakHourRanges: ['14:00-17:00'],
    });
    const effective = computeEffectiveAvailableMinutes(scored, {
      peakHourRanges: ['14:00-17:00'],
    });

    expect(effective).toBeGreaterThan(0);
    expect(effective).toBeLessThan(180);
    expect(effective).toBeGreaterThan(60);
  });

  it('prefers high-energy tasks in high-quality slots', () => {
    const peakFit = scoreTaskEnergyFit('high', 90);
    const peakPoor = scoreTaskEnergyFit('high', 40);
    const adminPeak = scoreTaskEnergyFit('low', 90);
    const adminOffPeak = scoreTaskEnergyFit('low', 40);

    expect(peakFit).toBeGreaterThan(peakPoor);
    expect(adminOffPeak).toBeGreaterThan(adminPeak);
  });

  it('blends learned energy profiles when sample size is sufficient', () => {
    const preferenceOnly = scoreSlotQuality(
      { startMinutes: 540, endMinutes: 660 },
      { peakHourRanges: ['09:00-12:00'], dateKey: BASE }
    );

    const withHistory = scoreSlotQuality(
      { startMinutes: 540, endMinutes: 660 },
      {
        peakHourRanges: ['09:00-12:00'],
        dateKey: BASE,
        energyProfiles: [{
          dayOfWeek: 'tuesday',
          startTime: '9:00',
          endTime: '12:00',
          averageEnergy: 'low',
          sampleSize: MIN_ENERGY_PROFILE_SAMPLES,
        }],
      }
    );

    expect(withHistory).toBeLessThan(preferenceOnly);
  });

  it('ignores learned energy profiles below minimum sample size', () => {
    const profiles = [{
      dayOfWeek: 'tuesday',
      startTime: '9:00',
      endTime: '12:00',
      averageEnergy: 'high',
      sampleSize: MIN_ENERGY_PROFILE_SAMPLES - 1,
    }];

    expect(
      historicalQualityFromProfiles({ startMinutes: 600, endMinutes: 660 }, BASE, profiles)
    ).toBeNull();
  });

  it('blends execution performance profiles when sample size is sufficient', () => {
    const strongProfiles = [{
      dayOfWeek: 'tuesday',
      startTime: '14:00',
      endTime: '17:00',
      completionRate: 0.9,
      slipRate: 0.1,
      durationAccuracy: 0.85,
      performanceScore: 88,
      sampleSize: MIN_EXECUTION_WINDOW_SAMPLES,
    }];
    const weakProfiles = [{
      dayOfWeek: 'tuesday',
      startTime: '17:00',
      endTime: '20:00',
      completionRate: 0.4,
      slipRate: 0.6,
      durationAccuracy: 0.4,
      performanceScore: 35,
      sampleSize: MIN_EXECUTION_WINDOW_SAMPLES,
    }];

    const strong = scoreSlotQuality(
      { startMinutes: 900, endMinutes: 990, dateKey: BASE },
      { dateKey: BASE, executionWindowProfiles: strongProfiles }
    );
    const weak = scoreSlotQuality(
      { startMinutes: 1050, endMinutes: 1140, dateKey: BASE },
      { dateKey: BASE, executionWindowProfiles: weakProfiles }
    );

    expect(strong).toBeGreaterThan(weak);
  });
});

describe('energy-aware scheduling', () => {
  it('places demanding work in user peak hours when the peak is within reach', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T08:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      preferences: { peakHourRanges: ['10:00-12:00'] },
      schedulingConfig: { lunch: { enabled: false } },
      tasks: [{ id: 'deep', title: 'Research thesis', estimatedDuration: 90, energy: 'high' }],
    }));

    const result = runSchedulerV1(context);
    const deep = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'deep'
    );

    expect(deep).toBeTruthy();
    expect(deep.startMinutes).toBeGreaterThan(480);
    const overlap = Math.min(deep.endMinutes, 720) - Math.max(deep.startMinutes, 600);
    expect(overlap).toBeGreaterThanOrEqual(45);
  });

  it('does not leave the day idle for hours waiting for a distant peak', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      preferences: { peakHourRanges: ['14:00-17:00'] },
      schedulingConfig: { lunch: { enabled: false } },
      tasks: [
        { id: 'deep', title: 'Research thesis', estimatedDuration: 90, energy: 'high' },
        { id: 'admin', title: 'Quick email', estimatedDuration: 15, energy: 'low' },
        { id: 'inbox', title: 'Sort inbox', estimatedDuration: 20, energy: 'low' },
        { id: 'standup-prep', title: 'Prep notes', estimatedDuration: 30, energy: 'low' },
        { id: 'expense', title: 'File expenses', estimatedDuration: 15, energy: 'low' },
      ],
    }));

    const result = runSchedulerV1(context);
    const today = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    expect(result.unscheduledTasks).toHaveLength(0);
    expect(today).toHaveLength(5);
    // Work begins within half an hour of "now"; nothing waits four hours for 14:00.
    expect(today[0].startMinutes).toBeLessThanOrEqual(10 * 60 + 30);
    expect(today[today.length - 1].endMinutes).toBeLessThanOrEqual(14 * 60);
  });

  it('records slot quality on placement records', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      preferences: { peakHourRanges: ['09:00-12:00'] },
      tasks: [{ id: 't1', title: 'Write essay', estimatedDuration: 60, energy: 'high' }],
    }));

    const result = runSchedulerV1(context);
    const placement = result.placements.find((p) => p.taskId === 't1');

    expect(placement?.slotQuality).toBeGreaterThan(0);
    expect(typeof placement?.peakAligned).toBe('boolean');
  });

  it('keeps multiple short tasks on today', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [
        { id: 'a', title: 'Homework assignment', estimatedDuration: 45 },
        { id: 'b', title: 'Reply to email', estimatedDuration: 15 },
      ],
    }));

    const result = runSchedulerV1(context);
    const today = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE)
      .map((b) => b.taskId);

    expect(result.unscheduledTasks).toHaveLength(0);
    expect(today).toContain('a');
    expect(today).toContain('b');
  });
});
