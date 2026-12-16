import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';
  const rawBase = isCapacitorBuild ? './' : env.VITE_APP_BASE_PATH || '/';
  const normalizedBase =
    rawBase === './' ? './' : rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

  return {
    base: normalizedBase,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: isCapacitorBuild,
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icon-192.svg', 'icon-512.svg'],
        manifest: {
          name: 'TempoHQ',
          short_name: 'TempoHQ',
          description:
            'Distance running coaching platform for high school teams and private coaches — training schedules, VDOT paces, and workout logs',
          theme_color: '#0B1D3A',
          background_color: '#F4F6FA',
          display: 'standalone',
          orientation: 'portrait',
          start_url: normalizedBase,
          scope: normalizedBase,
          icons: [
            {
              src: 'https://tempohq.foundrylift.com/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any maskable',
            },
            {
              src: 'https://tempohq.foundrylift.com/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
            {
              src: 'icon-192.svg',
              sizes: '192x192',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
            {
              src: 'icon-512.svg',
              sizes: '512x512',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallbackDenylist: [/\/(privacy|terms)\.html$/],
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
        },
      }),
    ],
    test: {
      environment: 'node',
      globals: true,
      include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    },
  };
});
