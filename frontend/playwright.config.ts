/**
 * Playwright E2E（T054；research R-6、R-12、quickstart §5）。
 * webServer：先 `npm run build:test`（vite build --mode test → frontend/dist-test/），再由 FastAPI
 * （APP_ENV=test TDX_MODE=fixture STATIC_DIR=frontend/dist-test）同源提供 SPA 與 /api/v1/*。
 * 不使用 Vite dev server／preview（Dockerfile 只用 production build）。
 * port 讀環境變數 E2E_PORT（未設時 8181），讓多個 E2E 可並行。
 */
import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.E2E_PORT ?? 8181)
const BASE_URL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  outputDir: 'test-results/artifacts',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'webkit',
      grep: /@smoke/,
      testIgnore: /compare\.spec\.ts/,
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'pixel7',
      grep: /@smoke/,
      testIgnore: /compare\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'iphone14',
      grep: /@smoke/,
      testIgnore: /compare\.spec\.ts/,
      use: { ...devices['iPhone 14'] },
    },
  ],
  webServer: {
    command:
      'npm run build:test && cd ../backend && ' +
      // E2E 密集請求不受正式速率限制（120/分）影響；429 行為以 page.route 製造
      `APP_ENV=test TDX_MODE=fixture STATIC_DIR=frontend/dist-test RATE_LIMIT_PER_MINUTE=${process.env.E2E_RATE_LIMIT ?? 6000} uv run uvicorn app.main:app --host 127.0.0.1 --port ${PORT}`,
    url: `${BASE_URL}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
