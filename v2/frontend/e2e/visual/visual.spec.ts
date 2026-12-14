import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// O14 #526：视觉回归。/api/v2/* 全部回放真实接口响应快照（2026-12-14 真实栈录制，
// 含真实 LLM 日志分类执行的 49 条事件 SSE 回放），无后端可跑。
// 场景 × 主题 × 视口 = 5 × 2 × 2 = 20 张基线；阈值 0.2%（playwright.visual.config.ts）。

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(HERE, 'fixtures')

const readJson = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf-8')) as { items?: unknown[] } & Record<string, unknown>

const me = readJson('me.json')
const identities = readJson('identities.json')
const conversationsMain = readJson('conversations-list.json')
const conversationFirewall = readJson('conversation-firewall.json')
const conversationEmpty = readJson('conversation-empty.json')

const FIREWALL_ID = conversationFirewall.id as string
const EMPTY_ID = conversationEmpty.id as string

// 轨迹账本终态回填的数据源：4 个 run 的 GET /api/v2/runs/{id} 详情（含内嵌 events，合计 36 条）。
const runsById = new Map<string, Record<string, unknown>>()
for (const run of conversationFirewall.runs as Array<{ id: string }>) {
  runsById.set(run.id, readJson(`run-${run.id}.json`))
}
// 分类卡挂载即拉取明细：GET /api/v2/artifacts/{id}/content（两个 log_classification 产物）。
const artifactContentById = new Map<string, Record<string, unknown>>()
for (const artifact of conversationFirewall.artifacts as Array<{ id: string; kind: string }>) {
  if (artifact.kind === 'log_classification') artifactContentById.set(artifact.id, readJson(`artifact-${artifact.id}.json`))
}

// SSE 回放：不走网络（fulfill 完即断会触发 onerror「正在重连」toast 闪现、截图非确定），
// 而是 addInitScript 注入假 EventSource——按序列回放真实录制的事件帧后保持打开，永不断开。
const ssePayloads = readFileSync(join(FIXTURES, 'conversation-firewall-events.sse'), 'utf-8')
  .split('\n')
  .filter(line => line.startsWith('data: '))
  .map(line => line.slice('data: '.length))

async function mockApi(page: Page, opts: { conversations: 'main' | 'empty' }) {
  const conversations = opts.conversations === 'main' ? conversationsMain : { items: [] }
  await page.route('**/api/v2/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const json = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
    if (path === '/api/v2/me') return json(me)
    if (path === '/api/v2/dev/identities') return json(identities)
    if (path === '/api/v2/conversations' && !path.includes('/events')) return json(conversations)
    if (path === `/api/v2/conversations/${FIREWALL_ID}`) return json(conversationFirewall)
    if (path === `/api/v2/conversations/${EMPTY_ID}`) return json(conversationEmpty)
    if (path === `/api/v2/conversations/${FIREWALL_ID}/events`)
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': connected\n\nretry: 60000\n\n' })
    const runMatch = path.match(/^\/api\/v2\/runs\/([0-9a-f-]+)$/)
    if (runMatch && runsById.has(runMatch[1])) return json(runsById.get(runMatch[1]))
    const artifactMatch = path.match(/^\/api\/v2\/artifacts\/([0-9a-f-]+)\/content$/)
    if (artifactMatch && artifactContentById.has(artifactMatch[1])) return json(artifactContentById.get(artifactMatch[1]))
    // 未覆盖的接口按空对象 404 兜底，避免真实网络外漏。
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":"not_mocked"}}' })
  })
}

async function openWorkspace(page: Page, theme: 'light' | 'dark', activeId: string | null) {
  await page.addInitScript(
    ({ theme, activeId, events }) => {
      localStorage.setItem('twa-v2-theme', theme)
      if (activeId) sessionStorage.setItem('twa-v2-active', activeId)
      // 假 EventSource：回放一次录制事件帧后保持 OPEN，不触发 onerror/重连，截图窗口内零抖动。
      class FakeEventSource {
        static CONNECTING = 0
        static OPEN = 1
        static CLOSED = 2
        readyState = 0
        onopen: (() => void) | null = null
        onmessage: ((event: { data: string; lastEventId: string }) => void) | null = null
        onerror: (() => void) | null = null
        constructor() {
          setTimeout(() => {
            this.readyState = FakeEventSource.OPEN
            this.onopen?.()
            for (const data of events) this.onmessage?.({ data, lastEventId: '' })
          }, 30)
        }
        close() { this.readyState = FakeEventSource.CLOSED }
      }
      ;(window as unknown as { EventSource: unknown }).EventSource = FakeEventSource
    },
    { theme, activeId, events: activeId === FIREWALL_ID ? ssePayloads : [] },
  )
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
}

const sizes = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
]
const themes = ['light', 'dark'] as const

for (const size of sizes) {
  for (const theme of themes) {
    test.describe(`${size.name} ${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height } })

      test('empty-state', async ({ page }) => {
        await mockApi(page, { conversations: 'empty' })
        await openWorkspace(page, theme, null)
        await expect(page.getByRole('heading', { name: '从一句话或一个文件开始' })).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      test('conversation', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByText('日志类型提取完成').first()).toBeVisible()
        // 防降级基线：夹具覆盖不全时卡片会以 role=alert 错误条渲染，此处必须为零。
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })

      test('trajectory', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByText('日志类型提取完成').first()).toBeVisible()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await page.getByRole('button', { name: '查看本次执行' }).first().click()
        await expect(page.getByRole('heading', { name: '执行轨迹' })).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      test('upload-staging', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        const composer = page.locator('.composer-toolbar')
        await expect(composer).toBeVisible()
        await page.setInputFiles('input[aria-label="选择文件"]', join(HERE, '..', '..', 'public', 'samples', 'sample-firewall.log'))
        await expect(page.getByRole('group', { name: '待上传 sample-firewall.log' })).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      test('clear-confirm-dialog', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByText('日志类型提取完成').first()).toBeVisible()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await page.getByRole('button', { name: '会话操作' }).click()
        await page.getByRole('menuitem', { name: '清空业务数据（保留历史）' }).click()
        await expect(page.getByText('清空当前业务数据将取消活动执行和待确认事项、丢弃未应用草稿。历史文件与结果仍可查看和下载，未发送文本会保留。确认清空？')).toBeVisible()
        await expect(page).toHaveScreenshot()
      })
    })
  }
}
