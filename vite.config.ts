import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { passwordGate } from './gate/plugin.ts'

const password = process.env.SITE_PASSWORD

export default defineConfig({
  base: './', // works from any sub-path, e.g. GitHub Pages
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    password ? passwordGate(password) : null,
    VitePWA({
      registerType: 'prompt', // src/update.ts asks before switching versions: never reloads the page mid-hike
      injectRegister: 'script-defer', // plain registration, because the password gate needs a single script
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Stempelrunde',
        short_name: 'Stempelrunde',
        lang: 'de',
        display: 'standalone',
        theme_color: '#1f4d36',
        background_color: '#f6f4ec',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        clientsClaim: true, // cache map tiles from the first visit on
        globPatterns: ['**/*.{js,css,html,svg,png,enc,bin}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        runtimeCaching: [
          {
            // Only tiles that were actually viewed; both providers forbid bulk downloads.
            urlPattern: /^https:\/\/([abc]\.)?tile\.(opentopomap|openstreetmap)\.org\//,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'map-tiles',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 24 * 3600, purgeOnQuotaError: true },
            },
          },
        ],
      },
    }),
  ],
})
