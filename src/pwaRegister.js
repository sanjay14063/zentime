/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register'

const UPDATE_INTERVAL_MS = 60 * 60 * 1000

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return undefined
    const poll = () => {
      registration.update().catch(() => {})
    }
    poll()
    window.setInterval(poll, UPDATE_INTERVAL_MS)
    return undefined
  },
})
