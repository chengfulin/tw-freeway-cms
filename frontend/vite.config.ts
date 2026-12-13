import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// research R-6：production build 以 define 把 __FIXTURE_ENABLED__ 設為 false，
// 讓 `if (__FIXTURE_ENABLED__) import('./services/fakes/...')` 整段被 tree-shake，fake 模組不出貨。
// `vite build --mode test`（E2E，輸出 dist-test/）與 dev 則保留替身注入能力。
export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    __FIXTURE_ENABLED__: JSON.stringify(mode !== 'production'),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.{test,spec}.ts', 'src/**/*.{test,spec}.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
}))
