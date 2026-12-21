# v2/frontend

V2 前端工作台（React + Vite + vitest + @playwright/test）。

## 常用命令

```bat
npm ci            & :: 安装依赖（以 package-lock.json 为准）
npm run dev       & :: vite 开发服务 http://127.0.0.1:5173（/api/v2 代理到 127.0.0.1:8100）
npm test          & :: vitest 单测（jsdom，不需要浏览器与后端）
npm run build     & :: tsc -b + vite build
npm run lint      & :: eslint
npm run check     & :: 一键串联全部门禁：tsc -b、eslint、vitest（串行口径）、build、visual；不含需要真栈的 e2e
```

## 视觉回归（O14 #526）

`npm run visual` —— Playwright 截图对比本地门禁，**无后端可跑**：`/api/v2/*` 由
`e2e/visual/fixtures/` 下的真实接口响应快照回放（2026-12-14 真实栈录制，含真实 LLM
日志分类执行的 49 条事件 SSE；2026-12-21 补录映射会话，见下），前端页由 config 内置
webServer 拉起 vite dev；5176 端口被占时直接报错，不复用现成服务。

- 覆盖矩阵：10 场景（空态 / 对话 / 轨迹 / 上传暂存态 / 顶栏菜单 / 清空确认弹窗 / 我的任务 /
  我的执行 / 结果面板 / 映射工作区）× 2 主题（浅/深）× 2 视口（1440×900、1024x768），
  另有 420×800 长文件名 × 2 主题，共 42 张基线，位于 `e2e/visual/baselines/`。
- 浏览器：本机 Edge（`channel: 'msedge'`，不下载 chromium）。本机 Chrome 无头模式
  进程级崩损（0xC0000354，2026-12-14 实测），故选 Edge；Chrome 修好后把
  `playwright.visual.config.ts` 改回 `channel: 'chrome'` 即可。
- 阈值：逐像素容差 `threshold: 0.02`（默认的 0.2 看不见轻微的全局配色变化），比例线
  `maxDiffPixelRatio: 0.002`（0.2%）；失败时 diff 图输出在 `test-results/`（已 gitignore）。

```bat
npm run visual                          & :: 全量对比（首次需先固化基线，见下）
npx playwright test --config playwright.visual.config.ts --update-snapshots        & :: 只重写「有变化」的基线
npx playwright test --config playwright.visual.config.ts --update-snapshots=all    & :: 无条件重写全部基线
npx playwright test --config playwright.visual.config.ts -g "1440x900 light conversation"   & :: 只跑某个组合
```

**改了界面之后**：确认改动是预期后，用 `--update-snapshots` 重新固化受影响场景的基线，
基线图随改动同一 PR 提交并在 PR 正文注明「已更新视觉基线」。
配色、对比度这类变化幅度小的改动建议用 `--update-snapshots=all`：低于逐像素容差的变化不会被判为
「有变化」，既不报失败，也不重写基线（U1 换配色时按默认容差实测，见 #533）。

**录制新夹具**：`e2e/visual/fixtures/` 由真实栈导出——起 `python v2/dev.py` 后按会话/身份
接口逐个保存响应 JSON 与 SSE 回放（可参考仓库历史 `tmp/recording/` 脚本思路）；夹具里
`conversation-firewall.json` 的 `id` 与 spec 内路由回放一一对应，替换后同步改 `visual.spec.ts`。

映射会话的夹具（`conversation-mapping.json`、`mapping-view-*.json`、`tasks-list.json`、
`runs-list.json` 等）2026-12-21 录自空数据的临时栈：演示身份、`sample-firewall.log` 真实跑一遍
「日志类型提取 → 标准字段映射」（deepseek-v4-flash，16 次对话调用 + 1 次 embedding）；映射草稿与
标准字段目录两个不调模型的接口另行补录。新场景都断言没有接口落到 404 兜底（`mockApi` 返回
未覆盖的路径），夹具缺项时测试直接失败，不会截到降级画面。
