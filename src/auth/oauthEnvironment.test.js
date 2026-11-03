import { describe, expect, it } from 'vitest';
import {
  isIpadOsLike,
  shouldUseRedirectOAuth,
} from './oauthEnvironment.js';

describe('shouldUseRedirectOAuth', () => {
  it('keeps popups in a normal desktop browser tab', () => {
    expect(shouldUseRedirectOAuth({
      displayStandalone: false,
      navigatorStandalone: false,
    })).toBe(false);
  });

  it('uses redirect in an installed standalone PWA', () => {
    expect(shouldUseRedirectOAuth({
      displayStandalone: true,
      navigatorStandalone: false,
    })).toBe(true);
  });

  it('uses redirect for iOS Home Screen standalone', () => {
    expect(shouldUseRedirectOAuth({
      displayStandalone: false,
      navigatorStandalone: true,
    })).toBe(true);
  });

  it('uses redirect when display-mode is fullscreen (installed PWA)', () => {
    expect(shouldUseRedirectOAuth({
      matchMedia: (query) => ({ matches: query.includes('fullscreen') }),
    })).toBe(true);
  });

  it('does not treat an iPad Safari tab as standalone by user agent alone', () => {
    expect(shouldUseRedirectOAuth({
      displayStandalone: false,
      navigatorStandalone: false,
    })).toBe(false);
    expect(isIpadOsLike({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      maxTouchPoints: 5,
    })).toBe(true);
  });
});
