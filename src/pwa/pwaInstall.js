import {
  isIpadOsLike,
  readDisplayStandalone,
  readNavigatorStandalone,
} from '../auth/oauthEnvironment';

export const PWA_INSTALL_INTENT_KEY = 'zentime.pwaInstallIntent';
export const PWA_INSTALL_BANNER_DISMISSED_KEY = 'zentime.pwaInstallBannerDismissed';
export const IOS_INSTALL_INSTRUCTION =
  'To install ZenTime, tap Share → Add to Home Screen.';
export const DESKTOP_INSTALL_INSTRUCTION =
  'In Chrome or Edge, use the install icon in the address bar, or open the browser menu and choose Install ZenTime.';
export const ANDROID_INSTALL_INSTRUCTION =
  'In Chrome, open the browser menu and choose Install app, or use the install icon in the address bar.';

let deferredPrompt = null;
let installedOverride = null;
let listenersAttachedTo = null;
let mediaQueryCleanups = [];
let cachedSnapshot = null;
const subscribers = new Set();

const windowEventCleanups = [];

function sessionStore() {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function isIosInstallSurface({
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
} = {}) {
  const ua = String(userAgent);
  if (/iPhone|iPod/i.test(ua)) return true;
  return isIpadOsLike({ userAgent: ua, maxTouchPoints });
}

export function readAppInstalled({
  matchMedia,
  navigator: nav = typeof navigator !== 'undefined' ? navigator : undefined,
} = {}) {
  return readDisplayStandalone(matchMedia) || readNavigatorStandalone(nav);
}

function currentInstalled() {
  if (installedOverride === true) return true;
  return readAppInstalled();
}

export function getPwaInstallSnapshot() {
  const installed = currentInstalled();
  const canPrompt = Boolean(deferredPrompt) && !installed;
  const isIos = isIosInstallSurface();
  const store = sessionStore();
  const installIntent = store?.getItem(PWA_INSTALL_INTENT_KEY) === '1';
  const bannerDismissed = store?.getItem(PWA_INSTALL_BANNER_DISMISSED_KEY) === '1';
  const next = {
    installed,
    canPrompt,
    isIos,
    installIntent,
    showInstallIntentUi: installIntent && !installed && !bannerDismissed,
    presentation: getPwaInstallPresentation({ installed, canPrompt, isIos }),
  };
  if (snapshotsEqual(cachedSnapshot, next)) {
    return cachedSnapshot;
  }
  cachedSnapshot = next;
  return cachedSnapshot;
}

export function getServerPwaInstallSnapshot() {
  return SERVER_SNAPSHOT;
}

export function getPwaInstallPresentation({ installed, canPrompt, isIos }) {
  if (installed) {
    return { visible: false, mode: 'installed', buttonLabel: null, instruction: null };
  }
  if (canPrompt) {
    return {
      visible: true,
      mode: 'prompt',
      buttonLabel: 'Install ZenTime',
      instruction: null,
    };
  }
  if (isIos) {
    return {
      visible: true,
      mode: 'ios',
      buttonLabel: null,
      instruction: IOS_INSTALL_INSTRUCTION,
    };
  }
  const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  return {
    visible: true,
    mode: 'manual',
    buttonLabel: null,
    instruction: android ? ANDROID_INSTALL_INSTRUCTION : DESKTOP_INSTALL_INSTRUCTION,
  };
}

const SERVER_SNAPSHOT = Object.freeze({
  installed: false,
  canPrompt: false,
  isIos: false,
  installIntent: false,
  showInstallIntentUi: false,
  presentation: Object.freeze(getPwaInstallPresentation({
    installed: false,
    canPrompt: false,
    isIos: false,
  })),
});

function snapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.installed === b.installed
    && a.canPrompt === b.canPrompt
    && a.isIos === b.isIos
    && a.installIntent === b.installIntent
    && a.showInstallIntentUi === b.showInstallIntentUi
    && a.presentation?.visible === b.presentation?.visible
    && a.presentation?.mode === b.presentation?.mode
    && a.presentation?.buttonLabel === b.presentation?.buttonLabel
    && a.presentation?.instruction === b.presentation?.instruction;
}

function emit() {
  const snapshot = getPwaInstallSnapshot();
  subscribers.forEach((listener) => listener(snapshot));
}

export function subscribePwaInstall(listener) {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function consumeInstallQueryParam({
  search = typeof window !== 'undefined' ? window.location.search : '',
  historyApi = typeof window !== 'undefined' ? window.history : null,
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  hash = typeof window !== 'undefined' ? window.location.hash : '',
  store = sessionStore(),
} = {}) {
  const raw = String(search || '');
  const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
  const already = store?.getItem(PWA_INSTALL_INTENT_KEY) === '1';
  if (params.get('install') === 'true' && store && !already) {
    store.setItem(PWA_INSTALL_INTENT_KEY, '1');
    params.delete('install');
    const nextSearch = params.toString();
    const url = `${pathname}${nextSearch ? `?${nextSearch}` : ''}${hash || ''}`;
    try {
      historyApi?.replaceState?.(historyApi.state ?? null, '', url);
    } catch {
      // Ignore environments that block history mutation.
    }
  }
  return store?.getItem(PWA_INSTALL_INTENT_KEY) === '1';
}

export function dismissInstallIntentBanner({ store = sessionStore() } = {}) {
  store?.setItem(PWA_INSTALL_BANNER_DISMISSED_KEY, '1');
  emit();
}

function handleBeforeInstallPrompt(event) {
  event.preventDefault();
  deferredPrompt = event;
  emit();
}

function handleAppInstalled() {
  installedOverride = true;
  deferredPrompt = null;
  emit();
}

function attachMediaQueryListeners(target) {
  mediaQueryCleanups.forEach((cleanup) => cleanup());
  mediaQueryCleanups = [];
  if (typeof target?.matchMedia !== 'function') return;

  const queries = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: window-controls-overlay)',
  ];
  queries.forEach((query) => {
    try {
      const media = target.matchMedia(query);
      const onChange = () => emit();
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onChange);
        mediaQueryCleanups.push(() => media.removeEventListener('change', onChange));
      } else if (typeof media.addListener === 'function') {
        media.addListener(onChange);
        mediaQueryCleanups.push(() => media.removeListener(onChange));
      }
    } catch {
      // Ignore matchMedia failures.
    }
  });
}

export function ensurePwaInstallListeners(target = typeof window !== 'undefined' ? window : null) {
  if (!target || listenersAttachedTo === target) return;
  if (listenersAttachedTo && listenersAttachedTo !== target) {
    teardownPwaInstallListeners();
  }
  target.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  target.addEventListener('appinstalled', handleAppInstalled);
  windowEventCleanups.push(() => {
    target.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    target.removeEventListener('appinstalled', handleAppInstalled);
  });
  attachMediaQueryListeners(target);
  listenersAttachedTo = target;
}

export function teardownPwaInstallListeners() {
  windowEventCleanups.splice(0).forEach((cleanup) => cleanup());
  mediaQueryCleanups.splice(0).forEach((cleanup) => cleanup());
  listenersAttachedTo = null;
}

export async function promptPwaInstall() {
  const event = deferredPrompt;
  if (!event || typeof event.prompt !== 'function') {
    return { ok: false, outcome: 'unavailable' };
  }

  deferredPrompt = null;
  emit();

  try {
    await event.prompt();
    const choice = await event.userChoice;
    const outcome = choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
    if (outcome === 'accepted') {
      installedOverride = true;
    }
    emit();
    return { ok: outcome === 'accepted', outcome };
  } catch {
    emit();
    return { ok: false, outcome: 'unavailable' };
  }
}

export function resetPwaInstallForTests() {
  teardownPwaInstallListeners();
  deferredPrompt = null;
  installedOverride = null;
  cachedSnapshot = null;
  subscribers.clear();
}

if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  ensurePwaInstallListeners();
}
