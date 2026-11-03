import { PublicClientApplication, BrowserCacheLocation, LogLevel } from '@azure/msal-browser';

export const MICROSOFT_CALLBACK_PATH = '/auth/microsoft/callback';
export const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com/common';
export const MICROSOFT_GRAPH_SCOPES = Object.freeze(['User.Read', 'Calendars.Read']);

let msalInstance = null;
let initializePromise = null;
let lastRedirectResult = null;

export function getMsalClientId() {
  return String(import.meta.env?.VITE_MSAL_CLIENT_ID ?? '').trim();
}

export function isMicrosoftAuthCallbackPath(pathname) {
  const path = String(pathname ?? '').split('?')[0].replace(/\/$/, '') || '/';
  return path === MICROSOFT_CALLBACK_PATH;
}

export function getMicrosoftRedirectUri(origin = typeof window !== 'undefined' ? window.location.origin : '') {
  return `${String(origin || '').replace(/\/$/, '')}${MICROSOFT_CALLBACK_PATH}`;
}

export function buildMsalConfig({ clientId, redirectUri, origin } = {}) {
  return {
    auth: {
      clientId: clientId || getMsalClientId(),
      authority: MICROSOFT_AUTHORITY,
      redirectUri: redirectUri || getMicrosoftRedirectUri(origin),
      navigateToLoginRequestUrl: false,
    },
    cache: {
      cacheLocation: BrowserCacheLocation.LocalStorage,
      storeAuthStateInCookie: false,
    },
    system: {
      loggerOptions: {
        logLevel: LogLevel.Error,
        piiLoggingEnabled: false,
        loggerCallback: (level, message, containsPii) => {
          if (containsPii || !message) return;
          if (level === LogLevel.Error) {
            console.error('[MSAL]', message);
          }
        },
      },
    },
  };
}

export function getMsalInstance() {
  if (typeof window === 'undefined') {
    throw new Error('Microsoft authentication is only available in the browser.');
  }
  if (!getMsalClientId()) {
    throw new Error('Outlook Calendar is not configured. Set VITE_MSAL_CLIENT_ID.');
  }
  if (!msalInstance) {
    msalInstance = new PublicClientApplication(buildMsalConfig());
  }
  return msalInstance;
}

export function peekMicrosoftRedirectResult() {
  return lastRedirectResult;
}

export function consumeMicrosoftRedirectResult() {
  const result = lastRedirectResult;
  lastRedirectResult = null;
  return result;
}

export function initializeMsal() {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (!getMsalClientId()) {
    return Promise.resolve(null);
  }
  if (!initializePromise) {
    const pca = getMsalInstance();
    initializePromise = pca.initialize()
      .then(() => pca.handleRedirectPromise())
      .then((result) => {
        lastRedirectResult = result;
        return result;
      })
      .catch((error) => {
        initializePromise = null;
        throw error;
      });
  }
  return initializePromise;
}

export function resetMsalForTests() {
  msalInstance = null;
  initializePromise = null;
  lastRedirectResult = null;
}
