/**
 * Central keyboard shortcut catalog and helpers.
 * Handlers dispatch DOM events or navigation; keep keys out of leaf components.
 */

export const ZENTIME_EVENTS = {
  OPEN_DECISION: 'zentime:open-decision',
};

/** @type {{ id: string, label: string, items: { id: string, keys: string, description: string }[] }[]} */
export const SHORTCUT_CATEGORIES = [
  {
    id: 'productivity',
    label: 'Productivity',
    items: [
      {
        id: 'open-decision',
        keys: '?',
        description: 'Open “What should I do now?”',
      },
      {
        id: 'add-task',
        keys: 'T',
        description: 'Go to Tasks and open Add Task',
      },
      {
        id: 'pomodoro',
        keys: 'P',
        description: 'Open Pomodoro',
      },
      {
        id: 'timetable',
        keys: 'S',
        description: 'Open Timetable',
      },
      {
        id: 'search',
        keys: '/',
        description: 'Open global search',
      },
    ],
  },
  {
    id: 'distinction',
    label: 'Search vs filter',
    items: [
      {
        id: 'global-search',
        keys: '/ or header search',
        description: 'Search across tasks, projects, and timetable (Search page)',
      },
      {
        id: 'task-filter',
        keys: 'Tasks page toolbar',
        description: 'Filter the current task list only (local)',
      },
    ],
  },
];

/**
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isTypingContext(target) {
  if (!target || !(target instanceof Element)) return false;
  const el = target;
  const tag = el.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (el.isContentEditable) return true;
  if (el.getAttribute?.('role') === 'textbox') return true;
  return Boolean(el.closest?.('input, textarea, select, [contenteditable="true"]'));
}

/**
 * US QWERTY: "?" is Shift+"/".
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
export function isQuestionMarkShortcut(e) {
  return e.key === '?' || (e.key === '/' && e.shiftKey);
}
