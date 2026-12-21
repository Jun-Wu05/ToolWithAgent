import { defineConfig } from '@playwright/test'

// O14 #526 视觉回归：仅本地门禁（仓库无 CI）。npm run visual 无后端可跑——
// /api/v2/* 全部由 e2e/visual/fixtures 回放（真实接口响应快照，2026-12-14 录制）；
// 前端页由下方 webServer 拉起 vite dev；5176 端口被占时直接报错，不复用现成服务。
// 浏览器：本机 Edge 无头（本机 Chrome 无头进程级崩损 0xC0000354，见 #526 实施记录；
// Chrome 可用时改回 channel: 'chrome' 即可）。
export default defineConfig({
  testDir: './e2e/visual',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  snapshotPathTemplate: '{testDir}/baselines/{testName}{ext}',
  use: {
    baseURL: 'http://127.0.0.1:5176',
    channel: 'msedge',
    headless: true,
    timezoneId: 'Asia/Shanghai',
  },
  expect: {
    toHaveScreenshot: {
      // 逐像素容差由默认 0.2 收到 0.02：默认值看不见轻微的全局配色变化（#533 换配色时实测，
      // 浅色对话页 26.7% 的像素不同却全部判通过），0.02 才能看见；比例线保持 0.2%。
      threshold: 0.02,
      maxDiffPixelRatio: 0.002,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  webServer: {
    // 专属端口 5176：与常规 dev 服务（5173）隔离。端口被占时直接报错，不复用现成服务——
    // 复用会拿别的 worktree 的页面来比对而不报错（#533 实测）。
    command: 'npm run dev -- --strictPort --port 5176',
    url: 'http://127.0.0.1:5176',
    reuseExistingServer: false,
    timeout: 60_000,
    cwd: '.',
  },
})
