import { describe, expect, it } from 'vitest';
import {
  computeDailyCapacityModel,
  computePeakDeepWorkMinutes,
  estimateExecutionProbability,
  estimateEnergyPreservation,
  estimateRecoveryRequirement,
  getDeepWorkShare,
  getSustainableUtilizationTarget,
  updateDailyCapacityLoad,
} from './dailyCapacity.js';
import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';

describe('Daily Capacity Model', () => {
  it('computes full capacity profile for a normal weekday', () => {
    const model = computeDailyCapacityModel({
      dateKey: '2026-08-05',
      availableMinutes: 480,
      effectiveAvailableMinutes: 420,
      commitmentMinutes: 60,
    });

    expect(model.availableMinutes).toBe(480);
    expect(model.commitmentLoadMinutes).toBe(60);
    expect(model.targetWorkloadMinutes).toBeGreaterThan(200);
    expect(model.hardCeilingMinutes).toBeGreaterThan(model.targetWorkloadMinutes);
    expect(model.deepWorkCapacityMinutes).toBeGreaterThan(0);
    expect(model.adminCapacityMinutes).toBeGreaterThan(0);
    expect(model.deepWorkCapacityMinutes + model.adminCapacityMinutes).toBe(model.targetWorkloadMinutes);
    expect(model.recoveryRequirementMinutes).toBeGreaterThan(0);
    expect(model.executionProbability).toBeGreaterThan(0.5);
    expect(model.energyPreservationScore).toBeGreaterThan(0.5);
  });

  it('reduces deep-work share on heavy commitment days', () => {
    const heavyShare = getDeepWorkShare({
      dateKey: '2026-08-05',
      availableMinutes: 240,
      commitmentMinutes: 240,
    });
    const normalShare = getDeepWorkShare({
      dateKey: '2026-08-05',
      availableMinutes: 480,
      commitmentMinutes: 60,
    });

    expect(heavyShare).toBeLessThan(normalShare);
  });

  it('tracks remaining capacity as work is placed', () => {
    const base = computeDailyCapacityModel({
      dateKey: '2026-08-05',
      availableMinutes: 400,
      commitmentMinutes: 60,
    });

    const updated = updateDailyCapacityLoad(base, {
      plannedMinutes: 120,
      plannedDeepMinutes: 90,
      plannedAdminMinutes: 30,
    });

    expect(updated.currentTaskLoadMinutes).toBe(120);
    expect(updated.remainingTargetMinutes).toBe(base.targetWorkloadMinutes - 120);
    expect(updated.remainingDeepCapacityMinutes).toBe(base.deepWorkCapacityMinutes - 90);
    expect(updated.remainingAdminCapacityMinutes).toBe(base.adminCapacityMinutes - 30);
  });

  it('estimates recovery from target workload and lunch config', () => {
    const recovery = estimateRecoveryRequirement({
      targetWorkloadMinutes: 300,
      availableMinutes: 480,
      commitmentMinutes: 60,
      dateKey: '2026-08-05',
      config: DEFAULT_SCHEDULING_CONFIG,
    });

    expect(recovery).toBeGreaterThanOrEqual(DEFAULT_SCHEDULING_CONFIG.recovery.micro.minMinutes);
  });

  it('penalizes execution probability when overloaded past target', () => {
    const onTarget = estimateExecutionProbability({
      plannedMinutes: 280,
      targetWorkloadMinutes: 300,
    });
    const overloaded = estimateExecutionProbability({
      plannedMinutes: 360,
      targetWorkloadMinutes: 300,
      cognitiveLoad: 80,
    });

    expect(onTarget).toBeGreaterThan(overloaded);
  });

  it('rewards energy preservation when planning near target not ceiling', () => {
    const balanced = estimateEnergyPreservation({
      plannedMinutes: 280,
      targetWorkloadMinutes: 300,
      hardCeilingMinutes: 380,
      dateKey: '2026-08-05',
    });
    const overCeiling = estimateEnergyPreservation({
      plannedMinutes: 370,
      targetWorkloadMinutes: 300,
      hardCeilingMinutes: 380,
      dateKey: '2026-08-05',
    });

    expect(balanced).toBeGreaterThan(overCeiling);
  });

  it('measures peak deep-work minutes from quality windows', () => {
    const peak = computePeakDeepWorkMinutes([
      { startMinutes: 540, endMinutes: 630, qualityScore: 80 },
      { startMinutes: 1200, endMinutes: 1260, qualityScore: 30 },
    ]);

    expect(peak).toBe(90);
  });

  it('lowers utilization target on heavy days', () => {
    const heavy = getSustainableUtilizationTarget({
      availableMinutes: 240,
      commitmentMinutes: 240,
      dateKey: '2026-08-05',
    });
    const light = getSustainableUtilizationTarget({
      availableMinutes: 480,
      commitmentMinutes: 30,
      dateKey: '2026-08-05',
    });

    expect(light).toBeGreaterThan(heavy);
  });
});
