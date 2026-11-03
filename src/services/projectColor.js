/**
 * Visual-only project color helpers — no scheduling impact.
 */

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/** Shared mix ratios for project task surfaces across Timetable + Today's Plan */
export const PROJECT_COLOR_MIX = {
  surface: 26,
  surfaceActive: 32,
  surfaceMuted: 14,
  border: 45,
  chipBg: 12,
  chipBorder: 32,
  ring: 20,
};

const PROJECT_SURFACE_BASE = 'var(--surface-card, var(--secondary-bg, var(--bg-color)))';

/**
 * @param {string} color
 * @returns {Record<string, string>}
 */
export function buildProjectColorVariables(color) {
  const normalized = normalizeProjectColor(color);
  if (!normalized) return {};

  const mix = (pct, base) => `color-mix(in srgb, ${normalized} ${pct}%, ${base})`;

  return {
    '--project-accent': normalized,
    '--project-accent-surface': mix(PROJECT_COLOR_MIX.surface, PROJECT_SURFACE_BASE),
    '--project-accent-surface-active': mix(PROJECT_COLOR_MIX.surfaceActive, PROJECT_SURFACE_BASE),
    '--project-accent-surface-muted': mix(PROJECT_COLOR_MIX.surfaceMuted, PROJECT_SURFACE_BASE),
    '--project-accent-border-color': mix(PROJECT_COLOR_MIX.border, 'var(--border-color)'),
    '--project-accent-bg': mix(PROJECT_COLOR_MIX.chipBg, 'transparent'),
    '--project-accent-border': mix(PROJECT_COLOR_MIX.chipBorder, 'transparent'),
    '--project-accent-ring': mix(PROJECT_COLOR_MIX.ring, 'transparent'),
  };
}

/**
 * @param {string|null|undefined} color
 * @returns {string|null}
 */
export function normalizeProjectColor(color) {
  if (!color) return null;
  const value = String(color).trim();
  return HEX_COLOR_RE.test(value) ? value : null;
}

/**
 * @param {{ color?: string|null }|null|undefined} project
 * @returns {string|null}
 */
export function resolveProjectColor(project) {
  return normalizeProjectColor(project?.color);
}

/**
 * @param {string|null|undefined} projectId
 * @param {Map<string, { color?: string|null }>|null|undefined} projects
 * @returns {string|null}
 */
export function getProjectColorFromMap(projectId, projects) {
  if (!projectId || !(projects instanceof Map)) return null;
  return resolveProjectColor(projects.get(projectId));
}

/**
 * Subtle accent styles for cards, headers, and list rows.
 * @param {string|null|undefined} color
 * @returns {import('react').CSSProperties}
 */
export function getProjectAccentStyle(color) {
  return buildProjectColorVariables(color);
}

/**
 * Calendar / timetable block styling — sets shared CSS variables.
 * @param {string|null|undefined} color
 * @returns {import('react').CSSProperties}
 */
export function getProjectBlockStyle(color) {
  return buildProjectColorVariables(color);
}

/**
 * @param {Record<string, unknown>} block
 * @returns {boolean}
 */
export function isProjectColoredTaskBlock(block) {
  if (!block?.taskId) return false;
  if (block.type === 'recovery') return false;

  const sourceType = String(block.sourceType ?? '').toLowerCase();
  if (sourceType === 'calendar' || sourceType === 'google_calendar' || sourceType === 'microsoft_calendar' || sourceType === 'outlook' || sourceType === 'commitment') {
    return false;
  }

  return (
    sourceType === 'task'
    || block.isGeneratedSchedule
    || block.layer === 'generated'
    || block.type === 'scheduled'
  );
}

/**
 * Resolve visual color for a scheduled task block.
 * Manual timetable blocks keep their own category `color` field.
 * Always prefers the live project map so color changes apply immediately.
 *
 * @param {Record<string, unknown>} block
 * @param {Map<string, { color?: string|null }>|null|undefined} projects
 * @param {Map<string, { projectId?: string|null }>|null|undefined} [tasksById]
 * @returns {string|null}
 */
export function resolveBlockProjectColor(block, projects, tasksById) {
  if (!isProjectColoredTaskBlock(block)) return null;

  const task = block.taskId && tasksById instanceof Map
    ? tasksById.get(block.taskId)
    : null;
  const projectId = block.projectId ?? task?.projectId;
  const liveColor = getProjectColorFromMap(projectId, projects);
  if (liveColor) return liveColor;

  if (block.projectColor) return normalizeProjectColor(block.projectColor);
  return null;
}

/**
 * @param {unknown[]} blocks
 * @param {Map<string, { color?: string|null }>|null|undefined} projects
 * @param {Map<string, { projectId?: string|null }>|null|undefined} [tasksById]
 * @returns {unknown[]}
 */
export function enrichBlocksWithProjectColor(blocks, projects, tasksById) {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map((block) => {
    const color = resolveBlockProjectColor(block, projects, tasksById);
    if (!color) return block;
    const task = block.taskId && tasksById instanceof Map
      ? tasksById.get(block.taskId)
      : null;
    const projectId = block.projectId ?? task?.projectId ?? null;
    return { ...block, projectId, projectColor: color };
  });
}
