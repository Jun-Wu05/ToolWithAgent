import { defineConfig } from '@playwright/test'

// O14 #526 视觉回归：仅本地门禁（仓库无 CI）。npm run visual 无后端可跑——
// /api/v2/* 全部由 e2e/visual/fixtures 回放（真实接口响应快照，2026-12-14 录制）；
// 前端页由下方 webServer 拉起 vite dev（已起则复用）。
// 浏览器：本机 Edge 无头（本机 Chrome 无头进程级崩损 0xC0000354，见 #526 实施记录；
// Chrome 可用时改回 channel: 'chrome' 即可）。
export default defineConfig({
  testDir: './e2e/visual',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  snapshotPathTemplate: '{testDir}/visual/baselines/{testName}{ext}',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    channel: 'msedge',
    headless: true,
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.002,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  webServer: {
    command: 'npm run dev -- --strictPort',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 60_000,
    cwd: '.',
  },
})
