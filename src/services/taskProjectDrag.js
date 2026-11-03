import { closestCenter, pointerWithin } from '@dnd-kit/core';

export const PROJECT_DROP_PREFIX = 'project-drop:';
export const UNASSIGNED_PROJECT_DROP_ID = `${PROJECT_DROP_PREFIX}unassigned`;

export function getProjectDropId(projectId) {
  if (!projectId) return UNASSIGNED_PROJECT_DROP_ID;
  return `${PROJECT_DROP_PREFIX}${projectId}`;
}

/**
 * @param {string|number|undefined|null} overId
 * @returns {string|null|undefined} project id, `null` for unassigned, `undefined` if not a project drop
 */
export function parseProjectDropId(overId) {
  const id = String(overId ?? '');
  if (!id.startsWith(PROJECT_DROP_PREFIX)) return undefined;
  const value = id.slice(PROJECT_DROP_PREFIX.length);
  if (!value || value === 'unassigned') return null;
  return value;
}

export function isProjectDropId(overId) {
  return parseProjectDropId(overId) !== undefined;
}

export function projectDropCollisionDetection(args) {
  const pointerHits = pointerWithin(args);
  const projectHit = pointerHits.find((hit) => isProjectDropId(hit.id));
  if (projectHit) return [projectHit];
  return closestCenter(args);
}
