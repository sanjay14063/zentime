import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const dist = resolve(process.cwd(), 'dist')
const swPath = resolve(dist, 'sw.js')
const indexPath = resolve(dist, 'index.html')

if (!existsSync(swPath)) {
  console.error('PWA build failed: dist/sw.js was not generated.')
  process.exit(1)
}

const sw = readFileSync(swPath, 'utf8')
if (sw.includes('<!doctype html') || sw.includes('<html')) {
  console.error('PWA build failed: dist/sw.js is HTML, not a service worker.')
  process.exit(1)
}

if (!sw.includes('precacheAndRoute') && !sw.includes('precache')) {
  console.error('PWA build failed: dist/sw.js does not look like a Workbox worker.')
  process.exit(1)
}

if (!/index\.html/.test(sw)) {
  console.error('PWA build failed: dist/sw.js does not precache index.html.')
  process.exit(1)
}

if (!/index\.html/.test(sw)) {
  console.error('PWA build failed: dist/sw.js does not precache index.html.')
  process.exit(1)
}

const indexHtml = readFileSync(indexPath, 'utf8')
if (indexHtml.includes('/registerSW.js')) {
  console.error('PWA build failed: index.html still injects /registerSW.js; use virtual:pwa-register only.')
  process.exit(1)
}

console.log('PWA build ok: dist/sw.js generated.')
