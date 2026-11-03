import { describe, expect, it } from 'vitest';
import {
  MICROSOFT_AUTHORITY,
  MICROSOFT_CALLBACK_PATH,
  MICROSOFT_GRAPH_SCOPES,
  buildMsalConfig,
  getMicrosoftRedirectUri,
  isMicrosoftAuthCallbackPath,
} from './msalConfig.js';

describe('MSAL configuration', () => {
  it('requests only User.Read and Calendars.Read', () => {
    expect(MICROSOFT_GRAPH_SCOPES).toEqual(['User.Read', 'Calendars.Read']);
  });

  it('uses the common authority for work and personal Microsoft accounts', () => {
    expect(MICROSOFT_AUTHORITY).toBe('https://login.microsoftonline.com/common');
  });

  it('builds the redirect URI from the current origin', () => {
    expect(getMicrosoftRedirectUri('http://localhost:5173')).toBe(
      'http://localhost:5173/auth/microsoft/callback'
    );
    expect(getMicrosoftRedirectUri('https://zentime-87998.web.app')).toBe(
      'https://zentime-87998.web.app/auth/microsoft/callback'
    );
    expect(getMicrosoftRedirectUri('https://zentime-87998.firebaseapp.com')).toBe(
      'https://zentime-87998.firebaseapp.com/auth/microsoft/callback'
    );
  });

  it('recognizes the Microsoft callback path even without a signed-in Firebase user', () => {
    expect(isMicrosoftAuthCallbackPath('/auth/microsoft/callback')).toBe(true);
    expect(isMicrosoftAuthCallbackPath('/auth/microsoft/callback?code=abc')).toBe(true);
    expect(isMicrosoftAuthCallbackPath('/timetable')).toBe(false);
    expect(MICROSOFT_CALLBACK_PATH).toBe('/auth/microsoft/callback');
  });

  it('configures a public SPA client with localStorage cache and no secret', () => {
    const config = buildMsalConfig({
      clientId: 'test-client-id',
      origin: 'http://localhost:5173',
    });
    expect(config.auth.clientId).toBe('test-client-id');
    expect(config.auth.authority).toBe(MICROSOFT_AUTHORITY);
    expect(config.auth.redirectUri).toBe('http://localhost:5173/auth/microsoft/callback');
    expect(config.auth.navigateToLoginRequestUrl).toBe(false);
    expect(config.cache.cacheLocation).toBe('localStorage');
    expect(typeof config.system.loggerOptions.loggerCallback).toBe('function');
    expect(config.system.loggerOptions.piiLoggingEnabled).toBe(false);
    expect(JSON.stringify(config)).not.toMatch(/secret/i);
  });
});
