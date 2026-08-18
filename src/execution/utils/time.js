/**
 * Parse HH:mm or H:mm into minutes since midnight.
 * @param {string} value
 * @returns {number|null}
 */
export function timeStringToMinutes(value) {
  if (!value) return null;
  const [h, m] = String(value).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return (h * 60) + m;
}

/**
 * Format minutes since midnight as HH:mm.
 * @param {number} minutes
 * @returns {string}
 */
export function minutesToTimeString(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Return true if two minute ranges overlap (exclusive end).
 * @param {{ start: number, end: number }} a
 * @param {{ start: number, end: number }} b
 * @returns {boolean}
 */
export function rangesOverlap(a, b) {
  return a.start < b.end && b.start < a.end;
}
