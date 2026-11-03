/* ZenTime service worker — injectManifest source */
import { clientsClaim } from 'workbox-core'
import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies'

self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

const navigationHandler = createHandlerBoundToURL('/index.html')
registerRoute(new NavigationRoute(navigationHandler, {
  denylist: [
    /^\/privacy\.html$/i,
    /^\/terms\.html$/i,
    /^\/google8f730bac01ebc741\.html$/i,
    /^\/__\//,
    /^\/sw\.js$/i,
    /^\/registerSW\.js$/i,
    /\.(?:js|css|map|webmanifest|png|ico|svg|woff2)$/i,
  ],
}))

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
    plugins: [new ExpirationPlugin({ maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 30 })],
  }),
)

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
)

const networkOnlyHosts = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebaseappcheck.googleapis.com',
  'oauth2.googleapis.com',
  'content.googleapis.com',
  'firebaselogging.googleapis.com',
  'www.googleapis.com',
  'accounts.google.com',
  'apis.google.com',
  'graph.microsoft.com',
  'login.microsoftonline.com',
  'login.live.com',
  'login.windows.net',
]

registerRoute(({ url }) => {
  if (networkOnlyHosts.includes(url.hostname)) return true
  if (url.hostname.endsWith('.googleusercontent.com')) return true
  if (url.hostname.endsWith('.firebaseio.com')) return true
  if (url.hostname.endsWith('.cloudfunctions.net')) return true
  if (url.pathname.startsWith('/__/') && url.hostname.endsWith('.firebaseapp.com')) return true
  if (url.hostname.endsWith('.msauth.net') || url.hostname.endsWith('.msftauth.net')) return true
  if (url.hostname.endsWith('.microsoftonline.com') || url.hostname.endsWith('.microsoftonline.net')) return true
  return false
}, new NetworkOnly())
