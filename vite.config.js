import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { assertProductionMeasurementId } from './src/firebase/measurementId.js'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, projectRoot, 'VITE_')
  assertProductionMeasurementId(env.VITE_FIREBASE_MEASUREMENT_ID, { command, mode })

  return {
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: false,
      minify: false,
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
      ],
      manifest: {
        id: '/',
        name: 'ZenTime',
        short_name: 'ZenTime',
        description: 'Plan tasks, schedule your week around your commitments, and run focus sessions.',
        lang: 'en',
        categories: ['productivity'],
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#0f766e',
        background_color: '#0c1218',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['index.html', '**/*.{js,css,ico,png,svg,woff2,webmanifest}'],
        globIgnores: ['**/privacy.html', '**/terms.html', '**/google*.html', '**/sw.js', '**/workbox-*.js'],
      },
    }),
  ],
}
})
