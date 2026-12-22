# Issue 实施 SOP：git worktree 隔离工作流

每个 issue 从 master 开短命分支实施、PR 合并后即删分支；**较大改动用独立 git worktree 隔离，小改动在主 worktree 直通**（判据见下）。允许多棵临时 worktree 并行，前提是：并行 issue 的改动面零相交、每棵 worktree 独立补第 2 步环境文件并显式使用树内 `--basetemp`、任一 PR 合并后立即清理对应 worktree。该流程已在 #178（worktree 五组删除）、#179（worktree bug 修复）、#176（主 worktree 直通小修复）上完整验证。跨 agent（多会话）并行时，另见下文「双 Agent 并行协作」。

## 是否需要建 worktree：自动判据

不是按"感觉大小"判断，按可客观检查的信号。**任一命中 → 建 worktree**：

| 信号 | 检查方式 |
|---|---|
| 预计改动 ≥3 个文件，或跨 ≥2 个模块目录（agent / application / web / contracts / skills） | 读 issue 的修复方案/影响清单 |
| issue 要求分组提交（含实现顺序、多阶段、"每组提交便于单独 revert"字样） | 读 issue 正文 |
| 主 worktree 有未提交 WIP，且改动文件可能与之相交 | `git status` + 文件清单比对 |
| 需要长时间在隔离目录跑基线/验收（如重复全量测试对比） | 实施计划 |

**全部不命中 → 直通**（小改动：单/双文件、单 commit 可完成、主 worktree 干净或零交集、issue 已给完整修复方案）：

```bat
git checkout -b codex/issue-<NNN>-<slug> master   & :: 主 worktree 内，未跟踪文件不受影响
:: …实现 → 全量 pytest 绿 →（动了生产 .py 则先重生成快照）…
git push github <分支> → PR（Closes #NNN）→ squash merge
git checkout master && git fetch github master:master
git branch -D <分支> && git push github --delete <分支>
```

两条路径共享不变式：**从 master 开分支、全量 pytest 绿、PR 带 `Closes #NNN`、做完删分支**；worktree 路径另需第 2 步补环境文件。

## 前提

- 远程：`github` = Jun-Wu05/ToolWithAgent（issue 与 PR 所在）；`origin` = gitcode 镜像，不用管。
- 主 worktree 默认驻留 master：更新用 `git pull --ff-only github master`；若主 worktree 临时切到特性分支（master 不被任何 worktree 占用），才可用 `git fetch github master:master` 直接更新引用。
- Python 用全局环境（无仓库内 venv）；测试全离线，但依赖两个 gitignore 的本地文件组（见第 2 步）。

## Tracker 发布前确认

Agent 往 tracker 发布任何产物（新建 issue、PR、spec）前，先在会话中给用户过目：

1. 未与用户讨论过的话题，先问清（grill / 澄清提问），不得擅自定稿发布；已讨论过的话题，只综合既有讨论，不新增未讨论的设计决策。
2. 成文（issue 正文、PR 正文、spec）先展示全文，用户确认后再发布。

已确认 issue 的机械执行（贴标签、按用户指示评论或关闭）不受此限。目的：防止 agent 替用户做设计决策或替双方立约。

## 流程

### 1. 领取与开分支

```bat
git fetch github master:master
git worktree add D:\Agent\agent_design\twa-<NNN> -b codex/issue-<NNN>-<slug> master
```

- worktree 目录名 `twa-<NNN>`，分支名沿用 `codex/issue-<NNN>-<slug>` 惯例。
- 文档类小改动（非 issue）分支用 `docs/<slug>`，其余同此 SOP。

### 2. 补环境（新 worktree 是干净 checkout，缺以下本地文件）

```bat
copy D:\Agent\agent_design\toolswithagent\config\标准字段_embeddings.npy  <worktree>\config\
copy D:\Agent\agent_design\toolswithagent\config\标准字段_records.json     <worktree>\config\
copy D:\Agent\agent_design\toolswithagent\config\标准字段_cache_meta.json  <worktree>\config\
copy D:\Agent\agent_design\toolswithagent\.env                             <worktree>\.env
```

- 3 个 embedding 缓存：`tests/test_standard_field_catalog_characterization.py` 需要。
- `.env`：3 个密钥相关测试（test_explicit_feature_field / test_log_coverage_info / test_provider_registry）依赖其中的 API key 链。

### 3. 基线必须全绿

```bat
cd /d <worktree> && python -X utf8 -m pytest -q --basetemp=.pytest-tmp-<NNN>-baseline
```

基线不绿不许开工——先查环境（第 2 步漏复制是最常见原因）。

在 Codex 的 `workspace-write` 沙箱中，独立 worktree 通常位于主 workspace 可写根之外。第一次运行 pytest 就必须申请该 worktree 的写权限，并显式传入位于 worktree 内的 `--basetemp`；不要先用受限权限试跑。若 `.pytest_cache`、`agent/logs` 或系统临时目录出现 `PermissionError`，应立即判定为环境失败并修正权限，不要把 Windows 临时目录探测造成的高 CPU/长时间等待误认为测试仍在正常执行。测试结束后只删除已核对绝对路径的本次 `.pytest-tmp-<NNN>-*` 目录。

### 4. 领取协议复核

issue 正文自带「领取协议」：逐项 `git grep` 复核其删除/修改清单的 file:line 证据。**代码漂移与证据矛盾 → 停止实施，在 issue 评论矛盾点并加 `needs-info` 标签**，不即兴改设计。

### 5. 实施

- bug 修复类测试先行：先写红测试，再修到绿。
- 改动面大的按逻辑组分组提交（便于单独 revert），每组提交前全量 pytest 绿。
- 只要动了生产 Python 文件（application/contracts/web/agent/skills），先 `python -X utf8 scripts/generate_source_code_analysis.py` 重新生成快照再跑测试，否则 `test_documentation_architecture` 门禁必红。
- 完成 issue 的「文档同步」节（架构文档 / README / CHANGELOG / five-evidence 等，以 issue 列的为准）。

### 6. PR 与合并

```bat
git push github codex/issue-<NNN>-<slug>
gh pr create --repo Jun-Wu05/ToolWithAgent --base master --title "..." --body "Closes #<NNN> ..."
```

- PR 正文必须含 `Closes #<NNN>`（合并自动关 issue）与领取协议复核结论。
- 单一目的改动 squash 合并；分组提交需要保留的用 merge commit 合并（如 #178）。

### 7. 人工 / 浏览器验收交接

只要验收运行在 worktree（包括多个 PR 汇总后的联合验收分支），交给人工测试前必须明确给出并核对：

- worktree 的绝对路径、分支名和完整 `HEAD`；联合验收时还要列出纳入的 PR / commit。
- 从该 worktree 启动服务的精确命令，以及预期日志目录 `<worktree>\agent\logs`。
- 当前端口是否仍被旧进程占用；如已占用，先让用户停止旧服务，再从正确目录启动。
- 浏览器使用全新聊天 / Session，避免旧会话状态污染结果。

交接清单至少包含以下可复制命令（路径替换为本次实际值）：

```powershell
Set-Location -LiteralPath '<worktree>'
git branch --show-current
git rev-parse HEAD
git status --short
Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
chainlit run web/chainlit_app.py --port 8000
```

启动后必须从新产生的日志确认源码路径或运行目录属于该 worktree；如果日志仍落在主目录，立即停止测试并修正启动目录。浏览器验收默认只交付详细人工步骤和预期结果；只有用户明确要求“自动化测试”“你来操作浏览器”或“你来跑 Web 测试”时，Agent 才能启动服务或操作浏览器。

### 8. 清理（做完即删）

```bat
git fetch github master:master
git worktree remove --force D:\Agent\agent_design\twa-<NNN>
git branch -d <分支>            （未合并时 -D）
git push github --delete <分支>
```

`--force` 是因为 worktree 里有复制的未跟踪文件（缓存/.env）；它们只是主目录的副本，无独有内容。

## 双 Agent 并行协作

多个 agent（会话）同时在本仓库工作时（如 master 维护线 + V2 开发线），在单 agent SOP 之上追加以下协议。**GitHub Issues 是唯一任务表**，不另建文件形式的任务表——避免出现第二份真相。跨 agent 协调只经 GitHub（issue 评论、远端分支状态）进行，不依赖会话记忆；凡未落 tracker 的约定对其他 agent 不存在。**用户的显式指派优先于先声明者优先**；协议只在没有明确指派时裁决 agent 间的自动领取。

### 领取与改动面申报

- 发领取声明前先 fetch 最新 master（及所在开发线基线），声明与零相交检查基于最新远端状态。
- 领取 issue 前先在其上发**领取声明**评论：声明者、工作分支/worktree、预计改动面（文件/模块清单）。先声明者优先；后声明者若改动面相交，让位重排队。
- **改动面零相交是并行前提**：领取声明清单与任一在途分支的改动面相交，即不得并行开工。
- 实施中发现需要改清单外文件时，先回 issue 评论**补报**更新声明；补报后与他人相交的，停止实施回到排队。
- 任务完成（PR 合并）或放弃时，领取人回 issue 更新声明状态（已完成/释放）；释放后排队者可按序接手。

### 依赖与排队

- 依赖关系用 issue 间的 blocked-by 表达；被依赖 issue 合并前，依赖方不领取。
- **契约先行**：两线共同需要的接口/数据结构，先落契约层（`contracts/` 或模块公共接口）+ 测试合入 master，双方都基于契约实施，不各自造私有接口。
- **堆叠分支护栏**：仅契约先行场景允许把开发分支堆在被依赖分支之上；被依赖分支合并后必须 rebase 回 master 并重跑全量测试。其余情况一律等依赖合并后从 master 重开。
- **THROWAWAY 原型例外**：探索/原型工作（不进 master 的 THROWAWAY 分支）可不立 issue，但须在分支 README 或首条提交注明 THROWAWAY 及目的，且同样不得与在途任务改动面相交。

### 集成方向

- 集成单向流动：开发线（如 V2）单向吸收 master；master 不从开发线摘 cherry-pick。开发线成果合回 master 由开发线发起，并保证全量 pytest 绿。

### 冲突处理（三层）

1. **任务冲突**：两 agent 声明了相交改动面或领取了同一 issue——后声明者让位，重排队或改选任务。
2. **文本冲突**：合并时的同文件 git 冲突。零相交前提下不应发生；发生即领取声明失真，按任务冲突处理（让位方调整）并回补申报清单。
3. **语义冲突**：文件不相交但行为相互破坏（如双方改了同一行为的两端）。以全量 pytest 兜底：回归红的一方在自己分支修到绿；双方都绿但行为仍异常的，提交用户裁决。

### 本地资源隔离

- 本地验收服务端口按线隔离（master 线 8000，V2 线 8112/5175）；启动前核对端口占用，不共用。
- 各 agent 的 worktree 与分支互不触碰；同一分支不得被两个 worktree 同时检出（git 自带拒绝，不要绕过）。

本协议对 ≥2 个 agent 通用；当前实例：master 维护线 + `codex/v2-development` V2 线。

## 速查：常见坑

| 症状 | 原因 |
|------|------|
| 新 worktree 3 个测试红（Bearer 空密钥 / coverage KeyError / 密钥解析） | 没复制 `.env` |
| characterization 测试红（FileNotFoundError *.npy） | 没复制 3 个 embedding 缓存 |
| test_documentation_architecture 红（行数不一致） | 改了生产文件没重新生成 source-code-analysis 快照 |
| 独立 worktree 中 pytest 报 `.pytest_cache` / `agent/logs` / tempfile `PermissionError`，或高 CPU 久不结束 | 首次调用未取得 worktree 写权限；用获批权限并显式指定 worktree 内的 `--basetemp` 重跑，结束后清理该精确目录 |
| `gh pr create` 报 No commits between master and ... | push 没成功，检查 `git ls-remote github` 后重推 |
| CMD 下 `head`/`tail`/管道转义报错 | Windows CMD 无这些命令；grep 正则含引号/竖线时拆成单条 `git grep -n -E ...` 跑 |
| 多行 `python -c` 无输出、看似没执行也不报错 | CMD 引号解析静默吞掉多行脚本；文件改写一律用 Read/Write/Edit 工具，确需脚本就写临时 .py 再执行或压成单行 |
| 命令链里 `;`、`2>nul;` 后半段被跳过 | CMD 不认 `;` 作分隔符（用 `&`/`&&`），`2>nul;` 会截断整条命令；删除/清理类命令单独执行 |
| 链式 `& echo EXIT=%ERRORLEVEL%` 显示 0 但命令实际失败 | `%ERRORLEVEL%` 在整行解析时展开（早于命令执行）；判成败直接看输出里的 F/E 标记，或把回显单独跑 |
| CMD `for` 循环体内用 `&` 串联命令，导致写操作重复提交推送（#395、#402，靠 soft reset + force push 修复）或查询/回显随每次迭代重复执行（W0 轮次再中招） | `&` 绑定的整串命令随每次迭代逐条执行，写操作与查询命令均会成倍触发；循环体严格只放单条命令，多步操作写 `.bat` 脚本或分步执行，提交/推送绝不放进带 `&` 的循环体 |
| 基线对照/复现旧行为的 checkout 文件 dance 一跑，刚写的未提交实现消失 | `git checkout HEAD -- <file>` 直接清掉工作区未提交改动且不进 stash；切基线前先把当前实现提交（WIP commit 即可），验完再恢复 |
| Agent 浏览器（IAB）批量截图超时 | 截图服务单页签限流、重页面加载慢；等待后重试或重开页签，必要时单页签逐张截 |
| PR 评论 `@sourcery-ai review` 触发不了审查 | 免费额度墙（7 天 25 万 diff 字符）超限后冻结约一周，冻结期手动触发未必生效；PR 正文注明跳过原因，额度恢复后补审（#486/#487 即此情形） |
| CMD 下 `gh --jq` 表达式含竖线被拆成 shell 管道（报语法错/结果异常） | CMD 把 jq 表达式里的竖线当管道符；改用无管道 jq 写法（select/逗号过滤），或 `--json` 原始输出落盘再处理 |
| V2 worktree 独立 venv 跑测试在收集阶段报 `ImportError` | 仅装了单侧依赖；V2 worktree 的 venv 需装齐双套依赖（`pip install -e v2/backend[test]` + 根目录 `pip install -r requirements.txt`） |
| Playwright MCP 托管 Chrome 进程级崩溃（如 `0xC0000374`），删 profile 仍无法恢复 | 宿主托管浏览器进程级崩损，不要反复清 profile 死磕；改切 Agent 内置浏览器（IAB）通道继续页面查验与截图 |
| Agent 内置浏览器（IAB）可 `goto`/截图/`evaluate`，但点击/输入全部被吞，无法走通交互验收 | IAB 交互输入链路失效时，改走「API 造数 + 身份切换 + 页面刷新」取证（会话按 `sessionStorage`/列表首项自动打开）；纯点击交互交由 vitest 覆盖，并向用户明确标注真浏览器点击验收欠账 |
| pytest 根套件跑到 100% 后解释器退出段崩溃，丢 summary 末行 | 退出段崩溃（两次复现）；判绿以 exit code + lastfailed 为准，勿因缺 summary 误判红 |
| 共享 venv（`V2_VENV_DIR`）editable 映射指向已删的 worktree，import 解析悬空 | worktree 收工即删是常态；新 worktree 第一步用共享 venv `pip install -e v2/backend[test]` 重指向（映射在 site-packages `__editable__*_finder.py` 可查证） |
| 按 v2/README 的端口（8112/5175）探测服务不通 | `dev.py` 实际用 `API_PORT=8100 / WEB_PORT=5173`（文档端口漂移）；健康路径是 `/health/live` |
| v2 后端 pytest 从 `v2/backend` 目录跑，收集阶段 28 错（ModuleNotFoundError: agent/contracts/application） | 根包导入靠 CWD 注入 sys.path；必须从仓库根跑 `python -m pytest v2/backend` |
| worktree 预置 node_modules junction 致 dev.py 跳过 npm install，playwright 缺失致 e2e 假 SKIPPED 且退出码 0 | junction 共享让依赖检查失效；worktree 内独立 npm install，e2e 退出码必须显式核对 |
| Playwright 无头 Chrome 启动即崩（0xC0000354），Edge 正常 | 本机 Chrome 无头进程级崩损；测试配置改 `channel: 'msedge'`（#526，与 MCP 托管 Chrome 0xC0000374 崩损同族不同码） |
| vitest 全量偶发红，每次红不同用例，单跑该文件全绿 | 默认并行在本机有负载型偶发；门禁统一 `--no-file-parallelism` 串行口径 |
| vitest 误把 e2e 目录的 playwright `*.spec.ts` 当单测收集执行 | vitest 默认 include 捡全部 spec；`vite.config` 的 `test.exclude` 必须排除 `e2e/**`（#526） |
| Playwright route.fulfill 回放 SSE「完即断」，EventSource onerror →「正在重连」toast 闪现，截图基线非确定 | 流式回放不用网络 mock：addInitScript 注入假 EventSource，回放录制帧后保持 OPEN（#526） |
| 截图基线混入降级态（卡片渲染错误条+重试按钮）但断言仍全绿 | 夹具覆盖不全时组件以 `role="alert"` 错误条渲染；截图前补断言 `[role="alert"]` 计数为 0（#526，Sourcery 发现） |
| PR 合入 `codex/v2-development` 后 `Closes #NNN` 不自动关 | GitHub 只对默认分支合并触发自动关；非默认分支合并后手动 close + 收口评论（#522/#524/#526 连续三例） |
| `taskkill /IM chrome.exe` 把机器上所有 Chrome 连用户开着的窗口一起杀掉（此前会话截图清理误操作，当场致歉） | 映像名级全杀波及用户进程；清理浏览器只按 PID `/T /F` 杀自己启动的进程树，Playwright/浏览器实例随 close 自行退出 |
| vitest 基线/门禁后台运行期间编辑了 src 或测试文件，部分文件以旧模块执行——结果既非纯基线也非纯新代码（#529 实施两次踩中：新加的拖拽手柄测试在旧组件模块下假红、上传断言 3 参/4 参混跑） | vitest 在每个测试文件执行时才加载模块图，不是启动时统一快照；后台套件运行期间不得编辑 src/与测试文件，误编辑后对涉事文件单独重跑验证，最终以干净重跑为准 |
| xlsx 技能 `recalc.py` 在 Windows 一跑即崩（`AttributeError: module 'socket' has no attribute 'AF_UNIX'`）；openpyxl 编辑后保存还会丢汇总表公式缓存值（`data_only=True` 读回为 None） | 技能 recalc 仅适配 Linux/macOS；Windows 备援走 pywin32 + Excel COM——`app.CalculateFullRebuild()` 后 `wb.Save()`（本机 Excel COM 12.0 可用），改完以 `data_only=True` 读回校验缓存值与备注文本 |
| 真栈重放「文件+文本同发」上传后立即 POST 文本，user_request 被版本守卫拒绝，回复变成「输入或配置版本已变化，请重新发起操作」（#529 重放首跑踩中） | 消息创建时冻结的输入快照落后于随后落库的文件校验结果；重放脚本须模仿前端 #457 链路——轮询文件 `parse_status=succeeded` 后再发文本（同发不插引导语由 with_text 承担，与该守卫无关） |
| 换配色后视觉回归 26 张全部通过，`--update-snapshots` 也不重写基线，但页面实际变了（#533 PR-1b 实测：浅色对话页 26.7%、深色 99.97% 的像素不同） | `toHaveScreenshot` 默认逐像素容差 `threshold: 0.2`，轻微的全局配色变化按 YIQ 色差全在容差内（最大 0.117 / 0.089）。#537 已把 `threshold` 收到 0.02（同一组差异变成 3.45%，能拦住；比例线仍 0.2%）；幅度更小的调色刷新基线仍用 `--update-snapshots=all`，别把容差改回默认 |
| 别的 worktree 起的页面被拿来比对，视觉回归结果不可信且不报错（#533 实施排查时发生过一次） | `webServer.reuseExistingServer: true` 时 5176 上只要有服务就被复用，不区分是谁起的。#537 已改为 `false`，端口被占时直接报错；不同 worktree 不能同时跑 visual |
