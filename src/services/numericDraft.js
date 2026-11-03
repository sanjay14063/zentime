const ALLOWED_DRAFT = /^-?\d*\.?\d*$/;

export function isAllowedNumericDraft(raw) {
  return raw === '' || ALLOWED_DRAFT.test(String(raw));
}

/**
 * Keep the field empty while editing. Never coerce "" to 0.
 */
export function toNumericDraftValue(value) {
  if (value === '' || value == null) return '';
  return String(value);
}

export function parseIntegerDraft(raw, { min, max } = {}) {
  if (raw === '' || raw == null) {
    return { ok: false, empty: true, value: null };
  }
  const n = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n)) {
    return { ok: false, empty: false, value: null, reason: 'invalid' };
  }
  if (min != null && n < min) {
    return { ok: false, empty: false, value: n, reason: 'min' };
  }
  if (max != null && n > max) {
    return { ok: false, empty: false, value: n, reason: 'max' };
  }
  return { ok: true, empty: false, value: n };
}

export function commitIntegerDraft(raw, { min, max, restoreValue } = {}) {
  const parsed = parseIntegerDraft(raw, { min, max });
  if (parsed.ok) return parsed;
  if (parsed.empty && restoreValue != null && restoreValue !== '') {
    const restored = parseIntegerDraft(restoreValue, { min, max });
    if (restored.ok) {
      return { ...restored, restored: true };
    }
  }
  return parsed;
}
