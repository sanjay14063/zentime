/**
 * Format a Date as a local YYYY-MM-DD key.
 * @param {Date|string|number} [date]
 * @returns {string}
 */
export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Add days to a date key and return a new date key.
 * @param {string} dateKey YYYY-MM-DD
 * @param {number} days
 * @returns {string}
 */
export function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(y, m - 1, d);
  next.setDate(next.getDate() + days);
  return toLocalDateKey(next);
}
