import {
  inferEnergyFromTitle,
  resolveTaskDuration,
  resolveTaskEnergy,
} from '../scheduling/heuristics.js';

/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */

/**
 * @typedef {Object} TaskContextEntry
 * @property {string} id
 * @property {string} title
 * @property {number} priority
 * @property {number} estimatedMinutes
 * @property {string|null} projectId
 * @property {'low'|'medium'|'high'} energy
 * @property {number} cognitiveLoad
 * @property {string[]} tags
 * @property {string[]} dependsOn
 * @property {number} unblockValue — count of tasks that directly depend on this one
 * @property {string|null} [dueDate]
 * @property {string|null} [earliestStartDate]
 * @property {string|null} [latestFinishDate]
 * @property {number|null} [earliestStartMinutes]
 * @property {number|null} [latestFinishMinutes]
 */

/**
 * Build lookup map for optimizer heuristics from normalized tasks.
 *
 * @param {ExecutionTask[]} [tasks]
 * @returns {Map<string, TaskContextEntry>}
 */
export function buildTaskContext(tasks = []) {
  /** @type {Map<string, TaskContextEntry>} */
  const map = new Map();

  for (const task of tasks) {
    const energy = resolveTaskEnergy(task);
    map.set(task.id, {
      id: task.id,
      title: task.title,
      priority: Number(task.priority) || 3,
      estimatedMinutes: resolveTaskDuration(task),
      projectId: task.projectId ?? null,
      energy,
      cognitiveLoad: resolveCognitiveLoad(task, energy),
      tags: task.tags ?? [],
      dependsOn: task.dependsOn ?? [],
      unblockValue: 0,
      dueDate: task.dueDate ?? null,
      earliestStartDate: task.earliestStartDate ?? null,
      latestFinishDate: task.latestFinishDate ?? null,
      earliestStartMinutes: task.earliestStartMinutes ?? null,
      latestFinishMinutes: task.latestFinishMinutes ?? null,
    });
  }

  for (const entry of map.values()) {
    for (const depId of entry.dependsOn) {
      const dep = map.get(depId);
      if (dep) dep.unblockValue += 1;
    }
  }

  return map;
}

/**
 * Infer cognitive load (0–100) from task metadata.
 *
 * @param {ExecutionTask} task
 * @param {'low'|'medium'|'high'} [energy]
 * @returns {number}
 */
export function resolveCognitiveLoad(task, energy) {
  if (Number(task.cognitiveLoadScore) > 0) {
    return Math.min(100, Math.max(0, task.cognitiveLoadScore));
  }

  const resolvedEnergy = energy ?? resolveTaskEnergy(task);
  const energyBase = { low: 22, medium: 48, high: 72 }[resolvedEnergy];
  const priorityBoost = (Number(task.priority) || 3) * 4;
  const duration = resolveTaskDuration(task);
  const durationBoost = Math.min(18, (duration / 90) * 18);
  const tagBoost = (task.tags ?? []).some((t) => /deep|hard|focus|complex/i.test(t)) ? 12 : 0;

  return Math.min(100, Math.max(0, Math.round(energyBase + priorityBoost + durationBoost + tagBoost)));
}

/**
 * Resolve task metadata for a timeline block.
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {TaskContextEntry|null}
 */
export function getBlockTaskMeta(block, taskContext) {
  if (!block.taskId) return null;
  const meta = taskContext.get(block.taskId);
  if (meta) return meta;

  const title = block.title ?? '';
  const energy = inferEnergyFromTitle(title);
  return {
    id: block.taskId,
    title,
    priority: 3,
    estimatedMinutes: Math.max(0, block.endMinutes - block.startMinutes),
    projectId: block.projectId ?? null,
    energy,
    cognitiveLoad: { low: 25, medium: 50, high: 75 }[energy],
    tags: [],
    dependsOn: [],
    unblockValue: 0,
    dueDate: null,
    earliestStartDate: null,
    latestFinishDate: null,
    earliestStartMinutes: null,
    latestFinishMinutes: null,
  };
}
