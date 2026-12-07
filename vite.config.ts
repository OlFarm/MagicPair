import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Относительные пути: сборку можно положить в любую папку на сервере,
  // в том числе на GitHub Pages по адресу /MagicPair/ — менять base не нужно.
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'MagicPair — паринги для драфта и Commander',
        short_name: 'MagicPair',
        description: 'Рассадка, паринги и таблица для турниров по настольным карточным играм.',
        lang: 'ru',
        display: 'standalone',
        id: './',
        start_url: './',
        scope: './',
        theme_color: '#0d0b1a',
        background_color: '#0d0b1a',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'] },
});
