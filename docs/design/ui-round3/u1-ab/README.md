# U1 配色 A/B 对比图（第三轮 UI 美化）

对应 issue [#533](https://github.com/Jun-Wu05/ToolWithAgent/issues/533) 的 PR-1a。**2026-12-17 负责人已选定方案 B（暖中性底、主色深青）**，由 PR-1b 写进 `v2/frontend/src/styles.css`；定稿取值以 `docs/design/v2-visual-baseline.md` §3.3、§3.4 为准。

## 怎么生成的

- 2026-12-17，线顶 `80a584c8` 加 PR-1a 的令牌提交。一次性脚本（不入库）按 `v2/frontend/e2e/visual/visual.spec.ts` 同样的夹具回放接口，用 `page.addStyleTag` 注入候选配色，Edge 无头截 1440×900。
- 页面结构、字号、间距都是现状，两组图之间只有颜色不同；排版与消息形态的改动在 U2、U3。
- 12 张 = 对话页、空态、轨迹页 × 浅 / 深 × A / B，文件名 `<方案>-<主题>-<场景>.png`。

## 候选值（浅色）

| 令牌 | A 冷灰蓝 · 加强层次 | B 暖中性 |
|---|---|---|
| 页面底 `--surface-base` | `#F1F4F7` | `#FBFAF8` |
| 侧栏底 `--surface-navigation` | 同页面底 | `#F3F2EE` |
| 内嵌底 `--surface-inset` | `#E8EDF1` | `#EFEDE8` |
| 说明文字 `--muted-foreground`、辅助文字 `--faint` | `#586874` | `#5C6670` |
| 控件描边 `--border` / 细分隔线 `--border-subtle` | 不变 / `#DCE3EA` | `#DAD6CD` / `#E4E1DA` |
| 主色 `--primary` | 不变（`#315E7A`） | `#2F5D74` |
| 选中底 `--tint-primary` | 不变 | `#E1ECF1` |
| 成功色 `--success` | 不变 | `#266A4D` |
| 警告色 `--warning` | `#865A19` | `#8A5A12` |
| 失败色 `--danger` | 不变 | `#B0432D` |
| `--info` | 对齐主色 `#315E7A` | 对齐主色 `#2F5D74` |
| 图标点缀 `--accent` | 同主色 | 同主色 |

## 候选值（深色）

| 令牌 | A 冷灰蓝 · 加强层次 | B 暖中性 |
|---|---|---|
| 页面底、侧栏底 | `#131C22` | `#1C1B19` |
| 卡片、弹层底 | `#24333D` | `#262522` |
| 内嵌底 | `#1A252D` | `#201F1C` |
| 说明文字、辅助文字 | 不变（`#A8B7C0`） | `#ABA8A1` |
| 控件描边 / 细分隔线 | 不变 | `#4A4741` / `#383632` |
| 主色 | 不变（`#91B4C8`） | `#9CC0D0` |
| 选中底、信息浅底 | `#2B3C48` | `#2C3A40` |
| `--info` | 对齐主色 | 对齐主色 |
| 主文字 | 不变（`#EBF0F3`） | `#ECEAE6` |

B 深色的三个语义浅底（成功 `#243A31`、警告 `#40361F`、失败 `#462E2B`）与 B 浅色的四个浅底一并偏暖，完整取值以 PR-1b 写入样式表的为准。

## 对比度

两套都按 `npm run tokens:check` 的口径算过：文字令牌 × 背景令牌，浅、深各 81 对，全部 ≥ 4.5:1。最低值：A 浅 4.79、A 深 5.02、B 浅 4.74、B 深 4.95。做这两组图时的配色（线顶 `80a584c8`）同口径有 12 对不达标，明细见 issue #533「现状证据」，当时登记的清单保存在 [`1c9ac915` 版本的 `check-tokens.mjs`](https://github.com/Jun-Wu05/ToolWithAgent/blob/1c9ac915bcbd348006925bfb8ab8d2453cb9e5d9/v2/frontend/scripts/check-tokens.mjs)；方案 B 落地后清单已清空。

定稿值已由 PR-1b 写入 `v2/frontend/src/styles.css`（HEX），并在 `docs/design/v2-visual-baseline.md` §3.3、§3.4 列出 OKLCH 换算值。
