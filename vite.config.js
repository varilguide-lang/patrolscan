import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'patrolscanimg.png',
        'patrolscanimg-192.png',
        'patrolscanimg-512.png',
        'patrolscanimg-maskable-512.png',
        'robots.txt',
        'splash/patrolscan-splash-phone.mp4',
        'splash/patrolscan-splash-desktop.mp4',
        'splash/patrolscan-splash-phone.jpg',
        'splash/patrolscan-splash-desktop.jpg',
      ],
      manifest: false, // Using custom manifest files in public folder
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff2,mp4}'],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'document',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'documents',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 7
              }
            }
          },
          {
            urlPattern: ({ request }) => request.destination === 'style' ||
                                        request.destination === 'script' ||
                                        request.destination === 'worker',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'assets',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 * 24 * 30
              }
            }
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'images',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 * 24 * 30
              }
            }
          }
        ]
      },
      injectRegister: false, // registered in src/utils/pwaUpdate.js
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
    })
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  base: '/',
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom']
        }
      }
    }
  }
})
