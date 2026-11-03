/**
 * Detect installed / iOS Home Screen PWAs that cannot host Google auth popups.
 * Desktop browser tabs must keep using popups.
 */

const INSTALLED_DISPLAY_MODES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: window-controls-overlay)',
];

export function readDisplayStandalone(media = typeof window !== 'undefined' ? window.matchMedia : null) {
  if (typeof media !== 'function') return false;
  try {
    return INSTALLED_DISPLAY_MODES.some((query) => Boolean(media(query)?.matches));
  } catch {
    return false;
  }
}

export function readNavigatorStandalone(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return nav?.standalone === true;
}

/**
 * iPadOS 13+ often reports as Macintosh. Home Screen still sets standalone
 * flags; this helper is for tests and diagnostics, not a blanket iPad redirect.
 */
export function isIpadOsLike({ userAgent = '', maxTouchPoints = 0 } = {}) {
  const ua = String(userAgent);
  if (/iPad/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && Number(maxTouchPoints) > 1;
}

/**
 * @param {object} [env]
 * @returns {boolean}
 */
export function shouldUseRedirectOAuth(env = {}) {
  const displayStandalone = env.displayStandalone ?? readDisplayStandalone(env.matchMedia);
  const navigatorStandalone = env.navigatorStandalone ?? readNavigatorStandalone(env.navigator);
  return Boolean(displayStandalone || navigatorStandalone);
}
