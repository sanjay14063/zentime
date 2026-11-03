import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANDROID_INSTALL_INSTRUCTION,
  DESKTOP_INSTALL_INSTRUCTION,
  IOS_INSTALL_INSTRUCTION,
  PWA_INSTALL_INTENT_KEY,
  consumeInstallQueryParam,
  dismissInstallIntentBanner,
  ensurePwaInstallListeners,
  getPwaInstallPresentation,
  getPwaInstallSnapshot,
  promptPwaInstall,
  resetPwaInstallForTests,
  subscribePwaInstall,
} from './pwaInstall.js';

function createSession() {
  const session = new Map();
  return {
    getItem: (key) => session.get(key) ?? null,
    setItem: (key, value) => session.set(key, String(value)),
    removeItem: (key) => { session.delete(key); },
  };
}

function createTarget({ standalone = false } = {}) {
  const target = new EventTarget();
  const mediaByQuery = new Map();
  target.matchMedia = (query) => {
    if (!mediaByQuery.has(query)) {
      const media = {
        matches: standalone && String(query).includes('standalone'),
        addEventListener: (type, fn) => {
          media._listeners.push(fn);
        },
        removeEventListener: (type, fn) => {
          media._listeners = media._listeners.filter((item) => item !== fn);
        },
        emit: () => {
          media._listeners.forEach((fn) => fn());
        },
        _listeners: [],
      };
      mediaByQuery.set(query, media);
    }
    return mediaByQuery.get(query);
  };
  target.location = { search: '', pathname: '/', hash: '', href: 'https://zentime.example/' };
  target.history = {
    state: null,
    replaceState: vi.fn(),
  };
  return target;
}

function dispatchInstallPrompt(target, { outcome = 'accepted' } = {}) {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  event.prompt = vi.fn(async () => {});
  event.userChoice = Promise.resolve({ outcome });
  target.dispatchEvent(event);
  return event;
}

describe('pwaInstall', () => {
  beforeEach(() => {
    resetPwaInstallForTests();
    const store = createSession();
    globalThis.sessionStorage = store;
    const target = createTarget();
    target.sessionStorage = store;
    globalThis.window = target;
    globalThis.matchMedia = target.matchMedia;
  });

  afterEach(() => {
    resetPwaInstallForTests();
    vi.restoreAllMocks();
    try {
      delete navigator.standalone;
    } catch {
      Object.defineProperty(navigator, 'standalone', {
        configurable: true,
        value: undefined,
      });
    }
  });

  it('captures beforeinstallprompt once and prevents the mini-infobar', () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    ensurePwaInstallListeners(target);
    const event = dispatchInstallPrompt(target);
    expect(event.defaultPrevented).toBe(true);
    expect(getPwaInstallSnapshot().canPrompt).toBe(true);
    expect(getPwaInstallSnapshot().presentation.buttonLabel).toBe('Install ZenTime');
  });

  it('does not attach duplicate window listeners under repeated ensure calls', () => {
    const target = globalThis.window;
    const add = vi.spyOn(target, 'addEventListener');
    ensurePwaInstallListeners(target);
    ensurePwaInstallListeners(target);
    const beforeCount = add.mock.calls.filter(([name]) => name === 'beforeinstallprompt').length;
    const installedCount = add.mock.calls.filter(([name]) => name === 'appinstalled').length;
    expect(beforeCount).toBe(1);
    expect(installedCount).toBe(1);
  });

  it('calls prompt() and records an accepted installation', async () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    const event = dispatchInstallPrompt(target, { outcome: 'accepted' });
    const result = await promptPwaInstall();
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, outcome: 'accepted' });
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    expect(getPwaInstallSnapshot().installed).toBe(true);
    expect(getPwaInstallSnapshot().presentation.visible).toBe(false);
  });

  it('handles a dismissed installation and clears the retained prompt', async () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    const event = dispatchInstallPrompt(target, { outcome: 'dismissed' });
    const result = await promptPwaInstall();
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: false, outcome: 'dismissed' });
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    expect(getPwaInstallSnapshot().installed).toBe(false);
  });

  it('clears the retained prompt after it is used so it cannot be replayed', async () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    dispatchInstallPrompt(target, { outcome: 'dismissed' });
    await promptPwaInstall();
    const second = await promptPwaInstall();
    expect(second).toEqual({ ok: false, outcome: 'unavailable' });
  });

  it('marks the app installed on appinstalled and clears the prompt', () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    dispatchInstallPrompt(target);
    expect(getPwaInstallSnapshot().canPrompt).toBe(true);
    target.dispatchEvent(new Event('appinstalled'));
    expect(getPwaInstallSnapshot().installed).toBe(true);
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    expect(getPwaInstallSnapshot().presentation.visible).toBe(false);
  });

  it('detects standalone display-mode and updates when the media query changes', () => {
    const store = createSession();
    const target = createTarget({ standalone: false });
    target.sessionStorage = store;
    globalThis.window = target;
    globalThis.sessionStorage = store;
    globalThis.matchMedia = target.matchMedia;
    ensurePwaInstallListeners(target);
    expect(getPwaInstallSnapshot().installed).toBe(false);

    const standaloneMedia = target.matchMedia('(display-mode: standalone)');
    standaloneMedia.matches = true;
    standaloneMedia.emit();
    expect(getPwaInstallSnapshot().installed).toBe(true);
  });

  it('detects iOS navigator.standalone as installed', () => {
    Object.defineProperty(navigator, 'standalone', {
      configurable: true,
      value: true,
    });
    globalThis.window.matchMedia = () => ({ matches: false });
    expect(getPwaInstallSnapshot().installed).toBe(true);
  });

  it('returns unavailable without crashing when the install API is missing', async () => {
    ensurePwaInstallListeners(globalThis.window);
    await expect(promptPwaInstall()).resolves.toEqual({ ok: false, outcome: 'unavailable' });
  });

  it('uses the iOS Add to Home Screen instruction when programmatic install is unavailable', () => {
    expect(getPwaInstallPresentation({
      installed: false,
      canPrompt: false,
      isIos: true,
    })).toEqual({
      visible: true,
      mode: 'ios',
      buttonLabel: null,
      instruction: IOS_INSTALL_INSTRUCTION,
    });
  });

  it('uses a desktop fallback instruction for unsupported browsers', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)');
    expect(getPwaInstallPresentation({
      installed: false,
      canPrompt: false,
      isIos: false,
    }).instruction).toBe(DESKTOP_INSTALL_INSTRUCTION);
  });

  it('uses an Android menu instruction when the native prompt is unavailable', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14)');
    expect(getPwaInstallPresentation({
      installed: false,
      canPrompt: false,
      isIos: false,
    }).instruction).toBe(ANDROID_INSTALL_INSTRUCTION);
  });

  it('consumes ?install=true once per session and strips it from the URL', () => {
    const historyApi = {
      state: { keep: true },
      replaceState: vi.fn(),
    };
    const store = createSession();
    const first = consumeInstallQueryParam({
      search: '?install=true&tab=profile',
      pathname: '/settings',
      hash: '',
      historyApi,
      store,
    });
    expect(first).toBe(true);
    expect(store.getItem(PWA_INSTALL_INTENT_KEY)).toBe('1');
    expect(historyApi.replaceState).toHaveBeenCalledWith(
      { keep: true },
      '',
      '/settings?tab=profile',
    );

    const second = consumeInstallQueryParam({
      search: '?tab=profile',
      pathname: '/settings',
      historyApi,
      store,
    });
    expect(second).toBe(true);
    expect(historyApi.replaceState).toHaveBeenCalledTimes(1);
  });

  it('does not auto-invoke prompt() merely because ?install=true is present', async () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    const event = dispatchInstallPrompt(target);
    consumeInstallQueryParam({
      search: '?install=true',
      pathname: '/',
      historyApi: { state: null, replaceState: vi.fn() },
      store: globalThis.sessionStorage,
    });
    expect(event.prompt).not.toHaveBeenCalled();
    expect(getPwaInstallSnapshot().installIntent).toBe(true);
    expect(getPwaInstallSnapshot().showInstallIntentUi).toBe(true);
  });

  it('hides the install-intent banner after dismiss without clearing the session intent flag', () => {
    const store = globalThis.sessionStorage;
    consumeInstallQueryParam({
      search: '?install=true',
      pathname: '/',
      historyApi: { state: null, replaceState: vi.fn() },
      store,
    });
    dismissInstallIntentBanner({ store });
    expect(getPwaInstallSnapshot().installIntent).toBe(true);
    expect(getPwaInstallSnapshot().showInstallIntentUi).toBe(false);
  });

  it('notifies subscribers and unsubscribes cleanly', () => {
    const target = globalThis.window;
    ensurePwaInstallListeners(target);
    const listener = vi.fn();
    const unsubscribe = subscribePwaInstall(listener);
    dispatchInstallPrompt(target);
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    unsubscribe();
    target.dispatchEvent(new Event('appinstalled'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('returns a cached snapshot object when install state has not changed', () => {
    const first = getPwaInstallSnapshot();
    const second = getPwaInstallSnapshot();
    expect(first).toBe(second);
  });
});
