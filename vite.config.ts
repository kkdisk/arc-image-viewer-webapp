import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: ['pwa-icon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          name: '映匣 ArcView — 壓縮檔直覽看圖軟體',
          short_name: '映匣 ArcView',
          description:
            '免解壓縮直接瀏覽 ZIP、RAR、7Z、CBZ、CBR、CB7、EPUB、TAR 與 TAR.GZ 壓縮檔內圖片的桌面級看圖軟體',
          theme_color: '#0B0B0D',
          background_color: '#0B0B0D',
          display: 'standalone',
          scope: './',
          start_url: './',
          lang: 'zh-Hant',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
            { src: 'pwa-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,jpg,wasm,webmanifest}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
      }),
    ],
    // 確保 Vite 8 / Rolldown 打包 module Web Worker 與動態 chunk 相容
    worker: {
      format: 'es' as const,
    },
    // 啟動時預先打包核心依賴；排除 7z-wasm 以保留其動態 WASM 載入路徑。
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        '@tanstack/react-virtual',
      ],
      exclude: ['7z-wasm'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
