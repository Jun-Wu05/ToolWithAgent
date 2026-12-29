// 真浏览器冒烟（#459 回归位）：jsdom 无法覆盖「live FileList × React 延迟 updater」时序，
// 必须在真实 Chromium 中验证。需先 python v2/dev.py 启动栈，再运行：
//   npm run e2e                      （默认连 http://127.0.0.1:5173）
//   E2E_BASE_URL=... npm run e2e     （连其他实例）
// 退出语义（#502）：playwright 依赖未装 → SKIPPED 退出 0（不阻塞无浏览器环境）；
// 依赖已装但 dev 栈未运行 → FAIL 退出 1（门禁不允许静默通过）。
// 启动通道：优先 spawn 本机 Chrome/Edge 开 CDP 端口后 connectOverCDP——部分环境的
// --remote-debugging-pipe 启动会让 Chrome 进程级崩溃（0xC0000374）；CDP 不可用再回退 launch()。
import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

let chromium = null
for (const mod of ['playwright', 'playwright-core']) {
  try { ({ chromium } = await import(mod)); break } catch { /* 未安装则继续 */ }
}
if (!chromium) { console.log('[e2e] SKIPPED: 未安装 playwright（@playwright/test 已在 devDependencies，重跑 npm install 即可）'); process.exit(0) }

async function stackUp() {
  try { const r = await fetch(base, { signal: AbortSignal.timeout(2000) }); return r.ok } catch { return false }
}
if (!(await stackUp())) {
  console.error('[e2e] FAIL: dev 栈未运行——先执行 python v2/dev.py，再运行 npm run e2e。')
  process.exit(1)
}

function spawnChromiumCDP(executablePath) {
  return new Promise((resolveP, rejectP) => {
    const profile = mkdtempSync(join(tmpdir(), 'v2-e2e-cdp-'))
    const proc = spawn(executablePath, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    const timer = setTimeout(() => rejectP(new Error('CDP endpoint timeout')), 15000)
    proc.stderr.on('data', data => {
      stderr += data
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timer); resolveP({ proc, ws: match[1] }) }
    })
    proc.on('exit', code => { clearTimeout(timer); rejectP(new Error('chromium exited ' + code)) })
  })
}

const CHROMIUM_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
]

async function launchBrowser() {
  for (const executablePath of CHROMIUM_CANDIDATES.filter(existsSync)) {
    try {
      const { proc, ws } = await spawnChromiumCDP(executablePath)
      const browser = await chromium.connectOverCDP(ws)
      return { browser, cleanup: async () => { await browser.close().catch(() => {}); try { proc.kill() } catch { /* 已退出 */ } } }
    } catch { /* 试下一个候选 */ }
  }
  try {
    const browser = await chromium.launch({ headless: true })
    return { browser, cleanup: () => browser.close() }
  } catch { /* 无可用 Chromium */ }
  return null
}
const launched = await launchBrowser()
if (!launched) { console.log('[e2e] SKIPPED: 无可用 Chromium（本机需安装 Chrome 或 Edge）'); process.exit(0) }
const { browser, cleanup } = launched

// 假 xlsx 只测「待上传 chip 即时渲染」（纯前端行为，选完不上传）；发送链用必然校验通过的 txt。
const dir = mkdtempSync(join(tmpdir(), 'v2-e2e-'))
const fakeXlsx = join(dir, '枚举映射.xlsx'); writeFileSync(fakeXlsx, 'not-a-real-workbook')
const txtLog = join(dir, 'parser-sample.txt'); writeFileSync(txtLog, '2026-11-24 10:00:00 login ok src=1.2.3.4')
const txtLog2 = join(dir, 'parser-sample-2.txt'); writeFileSync(txtLog2, '2026-11-24 10:00:00 login ok src=1.2.3.4')

const page = await browser.newPage()
const timeline = []
page.on('request', req => {
  if (req.method() !== 'POST') return
  if (req.url().includes('/files')) timeline.push('upload')
  if (/\/messages(\?|$)/.test(req.url())) timeline.push('message')
})
let failed = false
const fail = msg => { console.error('[e2e] FAIL:', msg); failed = true }

try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 })
  await page.getByRole('button', { name: '新建会话' }).click({ timeout: 10000 })
  await page.getByRole('button', { name: '添加文件' }).waitFor({ timeout: 10000 })

  // 1) #459 回归位：选择后 chip 行必须立即渲染（含假 xlsx chip）
  await page.setInputFiles('input[aria-label="选择文件"]', [fakeXlsx, txtLog])
  let chipsVisible = true
  await page.locator('div.composer-chips').waitFor({ timeout: 3000 }).catch(() => { chipsVisible = false })
  if (!chipsVisible) fail('待上传 chip 行未即时渲染（#459 回归）')
  else console.log('[e2e] PASS: 待上传 chip 行即时渲染（含 xlsx 默认用途 chip）')

  // 1b) #511 O2：仅附件无文本——发送按钮变「上传」。
  const uploadOnlyVisible = await page.getByRole('button', { name: '上传', exact: true }).isVisible().catch(() => false)
  if (!uploadOnlyVisible) fail('仅附件无文本时发送按钮未变「上传」（O2）')
  else console.log('[e2e] PASS: 仅附件态发送按钮变「上传」')

  // 移除假 xlsx（其内容非法，上传会被校验拒绝而阻断发送链），仅携带 txt 走全链。
  await page.getByRole('button', { name: '移除 枚举映射.xlsx' }).click()

  // 2) #511 O2：仅附件点「上传」→ 只执行上传，不发消息。
  await page.getByRole('button', { name: '上传', exact: true }).click({ timeout: 5000 })
  const uploadDeadline = Date.now() + 20000
  while (Date.now() < uploadDeadline && !timeline.includes('upload')) await page.waitForTimeout(500)
  if (!timeline.includes('upload')) fail('仅附件「上传」请求未发出')
  await page.locator('div.composer-chips').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
  if (timeline.includes('message')) fail('仅附件「上传」误发了消息（O2）')
  else if (timeline.includes('upload')) console.log('[e2e] PASS: 仅附件「上传」只上传不发消息')

  // 3) 发送即携带（#457）：文本 + 新暂存 1 份，一次发送 → 上传与校验完成后才发消息。
  await page.setInputFiles('input[aria-label="选择文件"]', [txtLog2])
  await page.getByLabel('消息内容').fill('请解析这份日志')
  await page.getByRole('button', { name: '发送', exact: true }).click({ timeout: 5000 })
  const deadline = Date.now() + 40000
  while (Date.now() < deadline) {
    if (timeline.includes('upload') && timeline.includes('message')) break
    await page.waitForTimeout(500)
  }
  if (!timeline.includes('upload')) fail('上传请求未发出')
  else if (!timeline.includes('message')) fail('消息未在文件校验后发出（等待校验超时或链路断裂）')
  else if (timeline.indexOf('upload') > timeline.indexOf('message')) fail('消息先于上传发出（携带链路时序错误）')
  else console.log('[e2e] PASS: 发送即携带全链（upload → 等待校验 → message）')

  // 发送链收尾后等 textarea 恢复可用，再做 U5 的拖拽与粘贴（disabled 时不响应）。
  const inputReady = Date.now() + 10000
  while (Date.now() < inputReady && await page.getByLabel('消息内容').isDisabled().catch(() => true)) await page.waitForTimeout(300)

  // 4) U5 #546：整页拖拽——dragenter 显示覆盖层，drop 进入待上传 chip。
  // transfer 对象在浏览器页内构造；本脚本 eslint 按纯 node 环境检查，需显式声明该浏览器全局。
  /* global DataTransfer, document */
  const dragTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['2026-11-24 10:00:00 login ok src=1.2.3.4'], 'dragged-file.txt', { type: 'text/plain' }))
    return transfer
  })
  await page.dispatchEvent('.app', 'dragenter', { dataTransfer: dragTransfer })
  const overlayVisible = await page.getByText('松开以添加文件').isVisible().catch(() => false)
  if (!overlayVisible) fail('拖入时未出现整页覆盖层（U5）')
  else console.log('[e2e] PASS: 拖拽覆盖层显示')
  await page.dispatchEvent('.app', 'drop', { dataTransfer: dragTransfer })
  await page.getByRole('group', { name: '待上传 dragged-file.txt' }).waitFor({ timeout: 5000 })
  console.log('[e2e] PASS: 拖放文件进入待上传 chip')
  await page.getByRole('button', { name: '移除 dragged-file.txt' }).click()

  // 5) U5 #546：粘贴文件进入待上传 chip。
  // Chromium 的 ClipboardEvent 构造器不收 clipboardData（Playwright eventInit 同源限制），
  // 故页内以普通 Event + defineProperty 注入（与 vitest 同口径），React 合成事件从 nativeEvent 读到该属性。
  await page.evaluate(() => {
    const textarea = document.querySelector('textarea[aria-label="消息内容"]')
    const transfer = new DataTransfer()
    transfer.items.add(new File(['2026-11-24 10:00:00 login ok src=8.8.8.8'], 'pasted-file.txt', { type: 'text/plain' }))
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: transfer })
    textarea.dispatchEvent(event)
  })
  await page.getByRole('group', { name: '待上传 pasted-file.txt' }).waitFor({ timeout: 5000 })
  console.log('[e2e] PASS: 粘贴文件进入待上传 chip')
  await page.getByRole('button', { name: '移除 pasted-file.txt' }).click()
} catch (error) {
  fail('脚本异常: ' + String(error).slice(0, 300))
}

rmSync(dir, { recursive: true, force: true })
await cleanup()
if (failed) process.exit(1)
console.log('[e2e] ALL PASS')
