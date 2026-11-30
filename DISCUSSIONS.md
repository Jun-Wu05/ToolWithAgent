# DISCUSSIONS.md — 待讨论问题与优化方向

> 本文件存放**已提出、但尚未正式讨论定稿**的优化方向与开放问题，作为讨论排队区。
> 使用规则：
>
> - 新议题按 `D-NNN` 递增编号追加在「待讨论」下，写明提出日期、状态与关联文档。
> - 讨论定稿后：产出 ADR / PRD / Issue，然后把本条移入「已定稿归档」（保留一行结论与指向链接），不再保留全文。
> - 本文件只收未决议题，不收结论；结论的归宿是 `docs/adr/`、`docs/prd/` 或 GitHub Issue。

---

## 待讨论

### D-001: 重试机制升级——从「固定重试 N 次」到「模型自主判断 + 系统硬限制兜底」

- 提出日期：2026-09-20
- 状态：待讨论
- 关联：[ADR-0011 有界自恢复循环](docs/adr/0011-bounded-self-recovery.md)（已明确「全面 agent loop（L3）」在评估基线佐证前不放开，见其「排除的替代方案」与 agent-autonomy-evolution PRD Phase 4 门禁——本议题即重新打开该方向，需先回答门禁问题）

**目标**：将当前「固定重试 N 次」升级为「模型自主判断是否继续 + 系统硬限制兜底」。

核心循环参考 Claude Tool Use：

```text
Agent 判断下一步
→ 调用 Tool
→ Tool 返回结果
→ Agent 观察结果
→ 继续调用 Tool 或输出最终结果
```

当模型返回 `tool_use` 时继续执行工具；当模型不再调用工具并正常结束时，表示模型认为任务完成。Anthropic API 通过 `stop_reason` 区分 `tool_use`、`end_turn` 等状态。

ToolWithAgent 可改造为：

- **Tool 内部**：保留 timeout、429/5xx、少量确定性 retry。
- **Agent**：根据失败原因决定 `retry / switch_strategy / inspect_more / fallback / finish`。
- **Validator**：模型认为完成后再次检查结果；未通过则把错误反馈给 Agent 继续处理。
- **Runtime**：设置 `max_steps`、`max_tool_calls`、总耗时、同动作最大重试、用户取消等硬停止条件。

例如正则失败后，不再固定「再试一次」，而由 Agent 判断修改正则、增加样本、切换解析策略或结束。

原则：

> **模型决定「是否还值得继续、下一步做什么」；代码决定「最多允许继续多久」。**

参考：

- [Anthropic Tool Use 实现文档](https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/implement-tool-use)
- [Anthropic Tool Use 概览](https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/overview)

### D-002: CLAUDE.md 定位为 Claude Code 的项目级上下文说明书

- 提出日期：2026-09-20
- 状态：待讨论
- 关联：根目录现有 [CLAUDE.md](CLAUDE.md)、[AGENTS.md](AGENTS.md)、[CONTEXT.md](CONTEXT.md)

**目标**：将 `CLAUDE.md` 定位为 **Claude Code 的项目级上下文说明书**，用于统一项目开发方式，而不是系统提示词。

`CLAUDE.md` 会作为项目指令注入模型上下文，因此：

- 不能覆盖 Anthropic 的安全规则、系统限制或 deny 权限。
- 不能授权模型执行本身无权限或被禁止的操作。
- 可以约束编码风格、架构边界、测试要求、开发流程和项目 SOP。

ToolWithAgent 根目录 `CLAUDE.md` 建议补充：

- **项目定位与核心能力**：字段映射、威胁类型、枚举、日志解析、规则生成。
- **架构原则**：Frontend、Application、Agent Runtime、Tools、Knowledge、Provider 解耦。
- **开发原则**：固定流程使用 Workflow，不确定决策使用受控 Agent；业务逻辑不得直接堆入 Prompt。
- **常用命令**：启动、测试、评测、构建。
- **修改规范**：修改前检查 ADR/PRD，优先复用现有 Tool/Application，业务变更必须补测试。
- **已知约束**：SiliconFlow API 稳定性、Provider 解耦、缓存与重试策略。

同时建议增加目录级 `CLAUDE.md`：`agent/` 管 Agent/Tool/Prompt 规范，`application/` 管执行与状态，`web/` 管前端边界，`tests/` 管测试规范。

原则：

> **根目录写稳定总规则，目录级写局部规则，详细设计继续放 `docs/`。**

规则编写三原则（约束 CLAUDE.md 中每条规则的写法）：

1. **写约束不写愿望**——「不要加注释」比「写简洁的代码」更有用，模型对禁止性规则的遵守远强于建议性规则。
2. **写具体不写抽象**——「函数名用驼峰」比「遵循项目风格」更有用，模型需要明确的判断标准。
3. **写原因不写指令**——「VuePress 1.x 插件版本必须统一为 1.5.3，混用会导致运行时错误」比「注意插件版本」更有用，知道原因模型才能举一反三。

### D-003: 上传语义晚绑定——文件一律为附件，用途在使用时解析

- 提出日期：2026-11-26
- 状态：待讨论
- 关联：上传用途内容嗅探切片（近期规划，待立项）、[docs/design/2026-11-25-agent-workbench-ux-blueprint.md](docs/design/2026-11-25-agent-workbench-ux-blueprint.md)、#453（附件顺序与主数据替换语义）、#454（多文件上传）

**目标**：对齐通用 agent 的「上传即缓存」体验——文件上传时不预设用途；用户以自然语言发起「用刚上传的表填充 X 字段」时，由 planner 把来源解析为具体文件引用（晚绑定），而不是要求用户预先声明主数据 / 枚举映射附件。

需先回答的门禁问题：

1. `session_facts.enum_mapping_target_fields` 目前按附件角色预计算——晚绑定后改为运行时聚合，还是保留双轨？
2. `_freeze_business` 的主数据 / 附件冻结语义（#453）如何在无角色标签下表达？
3. planner 误绑定的可撤销性与代价。

近期切片（上传时内容嗅探：xlsx 按映射表必需列结构判定自动分派，role 增加 `auto`）落地后，再评估晚绑定的边际收益，避免为体验小增量支付全链路改造。

### D-004: 前端设计纪律升级——借鉴 deepseek-harness 文档方法与 Claude 视觉词汇

- 提出日期：2026-11-30
- 状态：待讨论
- 关联：[docs/design/workbench-redesign/ui-review-checklist.md](docs/design/workbench-redesign/ui-review-checklist.md)（A 档已落档，本文收 B/C 档）、[docs/design/workbench-redesign/README.md](docs/design/workbench-redesign/README.md)、deepseek-ai/deepseek-harness `docs/ui-design-review-cases.zh.md` 与 `docs/web-styling.zh.md`、vechooool Claude 模板 design.md（免费已取）

**背景**：#473 验收会话对 deepseek-harness 的 UI 文档做了方法提炼。A 档（整页验收、空状态居中、状态叠加、密度、组件选型）已提炼为上列审查清单；本文挂账其余两档，供批次后讨论。

**B 档（工程纪律，可机械化）**：

1. **规则所有方表**——圆角/样式/组件各归其主，实施前先查归属；「由不同组件实现」不能作为不一致的理由。可为本仓补一张小表：VisualPrimitives 管卡壳与 OverflowMenu、workbench.css 管布局节奏、quiet-precision 管视觉语言。
2. **样式硬约束 lint**——语义 token 强制（拒绝新增颜色字面量）、中性边框统一 0.5px 发丝线、`:hover` 包进 `@media (hover: hover)`、字号必配行高、带键选择器。workbench.css 已有 token 体系但无强制。

**C 档（文档写法）**：

3. **案例四段式**——「场景与问题 → 设计判断 → 对照 → 验收」；workbench-redesign 的截图验收文档可吸收，避免截图墙。
4. **证据分级与覆盖边界**——真实场景确认的缺陷 > 官方系统案例 > 原创示意图；验收结论区分「已检查无新增 / 发现未修复 / 未检查」。

**视觉词汇参考（vechooool Claude 模板 design.md，仅借鉴不照抄）**：暖纸底 #FAF9F5 + 白面层 #FFFFFF、陶土橙 #CC785C 只做小面积点缀（发送/头像/激活态）、暖发丝线 rgba(96,77,54,0.16) 分组不用阴影、选中行用 inset 白底描边不位移、4px 基准节奏、字重细粒度 400/430/560（页面最重 560，不用 700）、主操作 9999px 胶囊、动效仅 hover 色变与 0.22s 侧栏收合。与我们 quiet-precision 语言同族，可作为 W 批次后视觉刷新（针对「AI 感强」的整改）的对齐基线。

**待讨论**：哪些 B 档约束进 lint（成本 vs 收益）；视觉刷新是独立立项还是搭 W0 空状态顺势做。

---

## 已定稿归档

（讨论定稿的议题在此保留一行结论 + 产出链接；无）
