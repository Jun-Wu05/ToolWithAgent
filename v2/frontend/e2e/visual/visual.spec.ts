import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// O14 #526：视觉回归。/api/v2/* 全部回放真实接口响应快照（2026-12-14 真实栈录制，
// 含真实 LLM 日志分类执行的 49 条事件 SSE 回放），无后端可跑。
// 场景 × 主题 × 视口：原 5 × 2 × 2 = 20 张；#529 新增顶栏菜单展开 ×4 与窄屏长文件名 ×2，共 26 张；
// #537 新增我的任务 / 我的执行 / 结果面板 / 映射工作区 ×8 = 16 张，共 42 张。
// 阈值 0.2%（playwright.visual.config.ts）。

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(HERE, 'fixtures')

const readJson = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf-8')) as { items?: unknown[] } & Record<string, unknown>

const me = readJson('me.json')
const identities = readJson('identities.json')
const conversationsMain = readJson('conversations-list.json')
const conversationFirewall = readJson('conversation-firewall.json')
const conversationEmpty = readJson('conversation-empty.json')
// #529：窄屏长文件名场景的专用会话——真实验收里的长中文文件名（卡片内单行省略、悬停见全名）。
const conversationLongname = readJson('conversation-longname.json')

const FIREWALL_ID = conversationFirewall.id as string
const EMPTY_ID = conversationEmpty.id as string
const LONGNAME_ID = conversationLongname.id as string
const LONGNAME_FILE = (conversationLongname.files as Array<{ name: string }>)[0].name
// #537：四个此前无基线的视图。夹具 2026-12-21 真实栈录制——演示身份、sample-firewall.log 真实跑一遍
// 「日志类型提取 → 标准字段映射」（deepseek-v4-flash，16 次对话调用 + 1 次 embedding）。
const conversationMapping = readJson('conversation-mapping.json')
const conversationsMapping = readJson('conversations-list-mapping.json')
const tasksList = readJson('tasks-list.json')
const runsList = readJson('runs-list.json')

const MAPPING_ID = conversationMapping.id as string
const MAPPING_ARTIFACT_ID = (conversationMapping.artifacts as Array<{ id: string; kind: string }>).find(artifact => artifact.kind === 'field_mapping')!.id
const mappingView = readJson(`mapping-view-${MAPPING_ARTIFACT_ID}.json`)
// 映射工作区对有编辑权限的身份会新建草稿（POST …/mapping-drafts，确定性写、不调模型），摘要卡随后取草稿详情。
const mappingDraft = readJson(`mapping-draft-create-${MAPPING_ARTIFACT_ID}.json`)
const MAPPING_DRAFT_ID = mappingDraft.id as string
// 草稿就位后工作区为「选择标准字段」加载当前子规则（默认第 0 条）的标准字段目录。
const standardFields = readJson('standard-fields-subrule-0.json')

// 轨迹账本终态回填的数据源：GET /api/v2/runs/{id} 详情（含内嵌 events）。
const runsById = new Map<string, Record<string, unknown>>()
for (const run of [...conversationFirewall.runs, ...conversationMapping.runs] as Array<{ id: string }>) {
  runsById.set(run.id, readJson(`run-${run.id}.json`))
}
// 分类卡挂载即拉取明细：GET /api/v2/artifacts/{id}/content；映射会话的四个产物在结果面板里都可点开。
const artifactContentById = new Map<string, Record<string, unknown>>()
for (const artifact of [...conversationFirewall.artifacts, ...conversationMapping.artifacts] as Array<{ id: string; kind: string }>) {
  artifactContentById.set(artifact.id, readJson(`artifact-${artifact.id}.json`))
}

// SSE 回放：不走网络（fulfill 完即断会触发 onerror「正在重连」toast 闪现、截图非确定），
// 而是 addInitScript 注入假 EventSource——按序列回放真实录制的事件帧后保持打开，永不断开。
const ssePayloads = readFileSync(join(FIXTURES, 'conversation-firewall-events.sse'), 'utf-8')
  .split('\n')
  .filter(line => line.startsWith('data: '))
  .map(line => line.slice('data: '.length))

// 返回 expectSettled()：等接口请求都结束、且随后 500ms 内没有新请求，再断言没有接口落到 404 兜底。
// 夹具覆盖不全时组件会以错误条降级渲染；晚到的请求若不等落定就断言，会漏掉并截到降级画面。
async function mockApi(page: Page, opts: { conversations: 'main' | 'empty' | 'longname' | 'mapping' }) {
  const conversations = opts.conversations === 'main' ? conversationsMain
    : opts.conversations === 'longname' ? { items: [conversationLongname] }
    : opts.conversations === 'mapping' ? conversationsMapping
    : { items: [] }
  const unmocked: string[] = []
  const traffic = { last: Date.now() }
  await page.route('**/api/v2/**', async route => {
    traffic.last = Date.now()
    const url = new URL(route.request().url())
    const path = url.pathname
    const json = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
    if (path === '/api/v2/me') return json(me)
    if (path === '/api/v2/dev/identities') return json(identities)
    if (path === '/api/v2/conversations' && !path.includes('/events')) return json(conversations)
    if (path === `/api/v2/conversations/${FIREWALL_ID}`) return json(conversationFirewall)
    if (path === `/api/v2/conversations/${EMPTY_ID}`) return json(conversationEmpty)
    if (path === `/api/v2/conversations/${LONGNAME_ID}`) return json(conversationLongname)
    if (path === `/api/v2/conversations/${MAPPING_ID}`) return json(conversationMapping)
    if (path === `/api/v2/conversations/${FIREWALL_ID}/events` || path === `/api/v2/conversations/${MAPPING_ID}/events`)
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': connected\n\nretry: 60000\n\n' })
    if (path === `/api/v2/artifacts/${MAPPING_ARTIFACT_ID}/mapping-view`) return json(mappingView)
    if (route.request().method() === 'POST' && path === `/api/v2/artifacts/${MAPPING_ARTIFACT_ID}/mapping-drafts`) return json(mappingDraft)
    if (path === `/api/v2/mapping-drafts/${MAPPING_DRAFT_ID}`) return json(mappingDraft)
    if (path === '/api/v2/standard-fields') return json(standardFields)
    if (path === '/api/v2/tasks') return json(tasksList)
    if (path === '/api/v2/runs') return json(runsList)
    const runMatch = path.match(/^\/api\/v2\/runs\/([0-9a-f-]+)$/)
    if (runMatch && runsById.has(runMatch[1])) return json(runsById.get(runMatch[1]))
    const artifactMatch = path.match(/^\/api\/v2\/artifacts\/([0-9a-f-]+)\/content$/)
    if (artifactMatch && artifactContentById.has(artifactMatch[1])) return json(artifactContentById.get(artifactMatch[1]))
    // 未覆盖的接口按空对象 404 兜底，避免真实网络外漏。
    unmocked.push(path)
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":"not_mocked"}}' })
  })
  return {
    async expectSettled() {
      await expect.poll(() => Date.now() - traffic.last >= 500).toBe(true)
      expect(unmocked).toEqual([])
    },
  }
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

// #529：点菜单项前先断言菜单项完整在视口内——旧实现只露出 6px 边条也能点中，基线拦不住遮挡回归。
async function expectFullyInViewport(page: Page, item: ReturnType<Page['getByRole']>) {
  await expect(item).toBeVisible()
  const box = await item.boundingBox()
  expect(box).not.toBeNull()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
}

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
        await expect(page.getByRole('heading', { level: 3, name: '日志分类结果' }).first()).toBeVisible()
        // 防降级基线：夹具覆盖不全时卡片会以 role=alert 错误条渲染，此处必须为零。
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })

      test('trajectory', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByRole('heading', { level: 3, name: '日志分类结果' }).first()).toBeVisible()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        // #529：跳转入口已改行尾图标「在轨迹中查看」。
        await page.getByRole('button', { name: '在轨迹中查看' }).first().click()
        await expect(page.getByRole('heading', { name: '执行轨迹' })).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      test('upload-staging', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        // U5 #546：composer-toolbar 已随输入坞重排退场，就绪锚点改整个 dock 容器。
        const composer = page.locator('.composer')
        await expect(composer).toBeVisible()
        await page.setInputFiles('input[aria-label="选择文件"]', join(HERE, '..', '..', 'public', 'samples', 'sample-firewall.log'))
        await expect(page.getByRole('group', { name: '待上传 sample-firewall.log' })).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      test('header-menu', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByRole('heading', { level: 3, name: '日志分类结果' }).first()).toBeVisible()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        // #529：顶栏「···」菜单展开态——portal 到 body + 固定定位，必须完整可见（含 danger 项错误色）。
        await page.getByRole('button', { name: '会话操作' }).click()
        await expectFullyInViewport(page, page.getByRole('menuitem', { name: '清空业务数据（保留历史）' }))
        await expect(page).toHaveScreenshot()
      })

      test('clear-confirm-dialog', async ({ page }) => {
        await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByRole('heading', { level: 3, name: '日志分类结果' }).first()).toBeVisible()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await page.getByRole('button', { name: '会话操作' }).click()
        await expectFullyInViewport(page, page.getByRole('menuitem', { name: '清空业务数据（保留历史）' }))
        await page.getByRole('menuitem', { name: '清空业务数据（保留历史）' }).click()
        await expect(page.getByText('清空当前业务数据将取消活动执行和待确认事项、丢弃未应用草稿。历史文件与结果仍可查看和下载，未发送文本会保留。确认清空？')).toBeVisible()
        await expect(page).toHaveScreenshot()
      })

      // #537：以下四个视图此前没有基线。等接口请求落定后，断言 [role="alert"] 为零、没有接口落到 404 兜底。
      test('tasks', async ({ page }) => {
        const traffic = await mockApi(page, { conversations: 'mapping' })
        await openWorkspace(page, theme, null)
        await page.getByRole('button', { name: '我的任务' }).click()
        await expect(page.getByRole('heading', { level: 1, name: '我的任务' })).toBeVisible()
        await expect(page.getByRole('button', { name: /^回到原会话/ }).first()).toBeVisible()
        await traffic.expectSettled()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })

      test('runs', async ({ page }) => {
        const traffic = await mockApi(page, { conversations: 'mapping' })
        await openWorkspace(page, theme, null)
        await page.getByRole('button', { name: '我的执行' }).click()
        await expect(page.getByRole('heading', { level: 1, name: '我的执行' })).toBeVisible()
        await expect(page.getByRole('button', { name: /^回到原会话/ }).first()).toBeVisible()
        await traffic.expectSettled()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })

      test('results-panel', async ({ page }) => {
        const traffic = await mockApi(page, { conversations: 'main' })
        await openWorkspace(page, theme, FIREWALL_ID)
        await expect(page.getByRole('heading', { level: 3, name: '日志分类结果' }).first()).toBeVisible()
        // 顶栏「结果与产物」打开资源工作区，在产物列表里点开第一个分类产物。
        await page.getByRole('button', { name: '结果与产物' }).click()
        const results = page.getByRole('region', { name: '结果与产物' })
        await expect(results).toBeVisible()
        await results.locator('.resource-artifact-list button').first().click()
        const detail = page.locator('.resource-artifact-detail')
        await expect(detail.getByRole('heading', { level: 3, name: /^日志类型提取 · 版本 / })).toBeVisible()
        await expect(detail.getByRole('button', { name: '下载产物' })).toBeVisible()
        await traffic.expectSettled()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })

      test('mapping-workspace', async ({ page }) => {
        const traffic = await mockApi(page, { conversations: 'mapping' })
        await openWorkspace(page, theme, MAPPING_ID)
        // #548：先等懒加载内容（各产物明细）落定，再点「查看完整结果」。此前摘要卡标题一出现就点：
        // 按钮上方的卡片还在流入，Playwright 把按钮滚入视口的落点随那一刻的渲染进度漂移，面板打开后的
        // 滚动锚定跟着抖动（实测同一组合的对话列 scrollTop 多值落点；U6 顶栏变矮后在门禁里约 1/4 概率
        // 失配）。对产物接口注入 0–400ms 随机延迟可在改动前后两版复现，改为落定后点击则恒定。
        await traffic.expectSettled()
        await page.getByRole('button', { name: '查看完整结果' }).click()
        const workspace = page.getByRole('region', { name: '字段映射结果' })
        await expect(workspace.getByRole('heading', { level: 2, name: '字段映射结果' })).toBeVisible()
        await expect(workspace.getByRole('tablist', { name: '子规则' })).toBeVisible()
        await expect(page.locator('.mapping-loading')).toHaveCount(0)
        await traffic.expectSettled()
        await expect(page.locator('[role="alert"]')).toHaveCount(0)
        await expect(page).toHaveScreenshot()
      })
    })
  }
}

// #529：窄屏长文件名——文件卡头部两列网格下任何宽度单行省略、不溢出不换行。
for (const theme of themes) {
  test.describe(`420x800 long-filename ${theme}`, () => {
    test.use({ viewport: { width: 420, height: 800 } })

    test('long-filename', async ({ page }) => {
      await mockApi(page, { conversations: 'longname' })
      await openWorkspace(page, theme, LONGNAME_ID)
      await expect(page.getByRole('heading', { level: 3, name: LONGNAME_FILE })).toBeVisible()
      await expect(page.locator('[role="alert"]')).toHaveCount(0)
      await expect(page).toHaveScreenshot()
    })
  })
}
