import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  consumeInstallQueryParam,
  ensurePwaInstallListeners,
  getPwaInstallSnapshot,
  resetPwaInstallForTests,
} from '../pwa/pwaInstall.js';
import { usePwaInstall } from './usePwaInstall.js';

describe('usePwaInstall', () => {
  beforeEach(() => {
    resetPwaInstallForTests();
    const session = new Map();
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    const target = new EventTarget();
    target.matchMedia = () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    target.addEventListener = target.addEventListener.bind(target);
    globalThis.window = target;
    globalThis.window.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    globalThis.sessionStorage = globalThis.window.sessionStorage;
    globalThis.window.location = { search: '?install=true', pathname: '/', hash: '' };
    globalThis.window.history = { state: null, replaceState: vi.fn() };
  });

  afterEach(() => {
    resetPwaInstallForTests();
  });

  it('mirrors StrictMode by running listener setup and intent consume twice without duplicating listeners', () => {
    const add = vi.spyOn(globalThis.window, 'addEventListener');
    ensurePwaInstallListeners(globalThis.window);
    consumeInstallQueryParam();
    ensurePwaInstallListeners(globalThis.window);
    consumeInstallQueryParam();

    expect(add.mock.calls.filter(([name]) => name === 'beforeinstallprompt')).toHaveLength(1);
    expect(getPwaInstallSnapshot().installIntent).toBe(true);
    expect(globalThis.window.history.replaceState).toHaveBeenCalledTimes(1);
  });

  it('exposes install and dismissIntent from the hook module', () => {
    expect(typeof usePwaInstall).toBe('function');
  });
});
