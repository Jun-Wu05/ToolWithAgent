import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type Artifact, type Conversation, type EnumPreview, type FieldChangeSummary, type FieldMappingArtifact, type FileRecord, type Message, type ProgressSummary, type Run, type RunEvent, type Suggestion } from './api'
import { businessName, phaseName, pipelineStageName, pipelineErrorName } from './BusinessWorkspace'
import { CopyButton, Icon, ResultCard, StatusDot, StatusText, type IconName } from './VisualPrimitives'
import { summarizeArtifact } from './workbench/summarizeArtifact'

const statusName: Record<string, string> = {
  queued: '排队中', pending: '排队中', running: '运行中', cancelling: '取消中', succeeded: '已完成',
  waiting_confirmation: '待确认', completed: '已完成', failed: '失败', cancelled: '已取消'
}
const readableTime = (value?: string) => value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
const usageName = (role?: string) => role === 'enum_mapping' ? '枚举映射附件' : '主数据'
/** U3 #542：文件卡图标按类型选择——文本日志 file-text，表格附件 table，其余 file。 */
const fileIconName = (name: string): IconName => {
  const suffix = name.split('.').pop()?.toLowerCase() || ''
  if (['xlsx', 'xls', 'csv'].includes(suffix)) return 'table'
  if (['log', 'txt', 'json', 'jsonl', 'md'].includes(suffix)) return 'file-text'
  return 'file'
}
const sizeText = (size?: number) => size != null ? (size / 1024).toFixed(1) + ' KB' : '已上传'
/** U3 #542：本地日期键与分隔条标签——轮次头部时间缺失或无效时不插日期分隔。 */
const localDayKey = (value?: string) => {
  const date = value ? new Date(value) : null
  return date && !isNaN(date.getTime()) ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : null
}
const dayLabel = (value: string, referenceYear: number | null) => {
  const date = new Date(value)
  const sameYear = referenceYear == null || date.getFullYear() === referenceYear
  return date.toLocaleDateString('zh-CN', sameYear ? { month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' })
}
const yearOf = (value?: string) => {
  const date = value ? new Date(value) : null
  return date && !isNaN(date.getTime()) ? date.getFullYear() : null
}

export type Turn = {
  message: Message
  artifacts: Artifact[]
  fieldChanges: FieldChangeSummary[]
  runs: Run[]
}

export type Round = { head: Message; members: Turn[] }

/** 轮次分组（#472）：用户输入开启轮次；助手回复经其 run 的 message_id 回挂到发起请求的轮次
 *  （后端串行队列下，上一请求的回复可能晚于下一请求落库，不能按相邻顺序串轮）；
 *  run 链缺失的历史消息按相邻顺序归入最近轮次；助手先行的孤儿串以首消息为轮次头。 */
export function buildRounds(turns: Turn[], runs: Run[] = []): Round[] {
  const rounds: Round[] = []
  const roundByMessageId = new Map<string, Round>()
  for (const turn of turns) {
    const message = turn.message
    if (message.actor === 'user' || !rounds.length) {
      const round: Round = { head: message, members: [turn] }
      rounds.push(round)
      roundByMessageId.set(message.id, round)
      continue
    }
    const run = message.run_id ? runs.find(item => item.id === message.run_id) : undefined
    const origin = run?.message_id ? roundByMessageId.get(run.message_id) : undefined
    ;(origin ?? rounds.at(-1)!).members.push(turn)
  }
  return rounds
}

export type UnlinkedInputs = { files: FileRecord[]; artifacts: Artifact[]; fieldChanges: FieldChangeSummary[]; runs: Run[] }

/** 按消息建立轮次：输入记录、回复、产物与 Run 全部经稳定标识关联；时间相同按 id 稳定排序，不按相邻时间猜测。 */
export function buildTurns(conversation: Conversation): { turns: Turn[]; unlinked: UnlinkedInputs } {
  const messages = [...conversation.messages].sort((left, right) => (left.created_at || '').localeCompare(right.created_at || '') || left.id.localeCompare(right.id))
  const turns = messages.map(message => ({ message, artifacts: [] as Artifact[], fieldChanges: [] as FieldChangeSummary[], runs: [] as Run[] }))
  const byId = new Map(turns.map(turn => [turn.message.id, turn]))
  const byRunId = new Map(turns.filter(turn => turn.message.run_id).map(turn => [turn.message.run_id!, turn]))
  const linkedFileIds = new Set(messages.flatMap(message => (message.kind === 'file' && message.payload?.file_id) ? [String(message.payload.file_id)] : []))
  const linkedRunIds = new Set(messages.flatMap(message => message.run_id ? [message.run_id] : []))
  for (const artifact of conversation.artifacts || []) {
    // 优先显式 result_message_id；log_classification 等明细不总携带该字段，
    // 回退用产物 run_id 关联同 Run 的完成消息（同为稳定标识，不按时间猜测）。
    const turn = ('result_message_id' in artifact && artifact.result_message_id ? byId.get(artifact.result_message_id) : undefined)
      || byRunId.get(artifact.run_id)
    if (turn) turn.artifacts.push(artifact)
  }
  for (const change of conversation.field_changes || []) {
    const turn = change.run_id ? byRunId.get(change.run_id) : undefined
    if (turn) turn.fieldChanges.push(change)
  }
  for (const run of conversation.runs) {
    const turn = (run.message_id ? byId.get(run.message_id) : undefined) || (run.id ? byRunId.get(run.id) : undefined)
    if (turn) turn.runs.push(run)
  }
  const linkedArtifactIds = new Set(turns.flatMap(turn => turn.artifacts.map(artifact => artifact.id)))
  const linkedChangeRunIds = new Set(turns.flatMap(turn => turn.fieldChanges.map(change => change.run_id)))
  const unlinked: UnlinkedInputs = {
    files: conversation.files.filter(file => !linkedFileIds.has(file.id)),
    artifacts: (conversation.artifacts || []).filter(artifact => !linkedArtifactIds.has(artifact.id)),
    fieldChanges: (conversation.field_changes || []).filter(change => !linkedChangeRunIds.has(change.run_id)),
    runs: conversation.runs.filter(run => !linkedRunIds.has(run.id) && !(run.message_id && byId.has(run.message_id)) && !linkedChangeRunIds.has(run.id)),
  }
  return { turns, unlinked }
}

export const operationParamText = (payload: Record<string, unknown>) => {
  const parts: string[] = []
  if (typeof payload.feature_field === 'string' && payload.feature_field) parts.push(`分类特征字段 ${payload.feature_field}`)
  if (typeof payload.product === 'string') parts.push(`产品 ${payload.product}`)
  if (typeof payload.log_vendor === 'string') parts.push(`厂商 ${payload.log_vendor}`)
  if (typeof payload.data_source === 'string' && payload.data_source) parts.push(`数据源 ${payload.data_source}`)
  const step = payload.step
  if (step && typeof step === 'object') {
    const spec = step as Record<string, unknown>
    if (typeof spec.target_field === 'string') parts.push(`目标字段 ${spec.target_field}`)
    if (Array.isArray(spec.target_fields)) parts.push(`目标字段 ${spec.target_fields.join('、')}`)
    if (spec.fill_kind === 'enum') parts.push('来源：枚举映射附件')
    if (spec.fill_kind === 'threat') parts.push('来源：威胁映射结果')
  }
  if (payload.source_artifact_id || payload.classification_artifact_id) parts.push('来源：已有结果')
  if (payload.config_artifact_id) parts.push('目标配置：已选当前结果')
  return parts.join(' · ')
}

export type TimelineActions = {
  onOpenRun: (runId: string) => void
  onParseLog: (file: FileRecord) => void
  onFeatureField: (fileId: string, value: string) => void
  featureFields: Record<string, string>
  actionBusy: string | null
  onMappingSource: (source: { id: string; kind: 'file' | 'classification'; label: string }) => void
  onOpenFieldChanges: (runId: string) => void
  onSuggestion?: (suggestion: Suggestion, message: Message) => void
  onStartFill?: (fileId: string) => void
  onOpenEnumRules: (fileId: string) => void
  canOperate: boolean
}

/** 助手消息内的下一步建议芯片（#435）：动作接既有 API，prompt 只填输入框。
 * #476：建议流可关闭（业界约束「建议可停」）——×隐藏本组，不拦截重发与输入。 */
export function SuggestionChips({ message, actions }: { message: Message; actions: TimelineActions }) {
  const [dismissed, setDismissed] = useState(false)
  const raw = message.payload?.suggestions
  const suggestions = Array.isArray(raw) ? raw as Suggestion[] : []
  if (dismissed || !suggestions.length || !actions.onSuggestion) return null
  return <div className="suggestion-chips" role="group" aria-label="下一步建议">
    {suggestions.map((suggestion, index) => (
      <button key={suggestion.id + ':' + index} className="suggestion-chip" type="button"
        disabled={!!actions.actionBusy && suggestion.type === 'action'}
        onClick={() => actions.onSuggestion?.(suggestion, message)}>{suggestion.label}</button>
    ))}
    <button className="suggestion-chip-dismiss" type="button" aria-label="关闭建议" title="关闭建议"
      onClick={() => setDismissed(true)}><Icon name="close" size={12} /></button>
  </div>
}

// #510 O1：文件卡随状态收敛——已有分类/映射产物，或该文件仍有活跃执行时收成一行；
// 后续动作只由分类结果卡承担（#472 J2：同一动作不重复出现）。
export function fileHasResult(file: { id: string }, conversation: Conversation): boolean {
  const hasArtifact = (conversation.artifacts || []).some(item => (item.kind === 'log_classification' || item.kind === 'field_mapping') && item.file_id === file.id)
  const hasActiveRun = conversation.runs.some(run => run.file_id === file.id && ACTIVE_RUN_STATUSES.includes(run.status))
  return hasArtifact || hasActiveRun
}

export function FileRow({ file, actions, compact = false }: { file: FileRecord; actions: TimelineActions; compact?: boolean }) {
  const suffix = file.name.split('.').pop()?.toLowerCase() || ''
  const parseEligible = !compact && actions.canOperate && file.active !== false && file.role !== 'enum_mapping' && file.parse_status === 'succeeded' && ['txt', 'log', 'json', 'jsonl', 'csv', 'xlsx'].includes(suffix)
  const mappingEligible = !compact && actions.canOperate && file.active !== false && file.role !== 'enum_mapping' && file.mapping_eligible
  const source = { id: file.id, kind: 'file' as const, label: file.name }
  return <ResultCard className="file-row" title={file.name} titleText={file.name}
    leading={<span className="file-icon" aria-hidden="true"><Icon name={fileIconName(file.name)} size={16} /></span>}
    meta={<><span>{file.active === false ? '历史输入 · ' : ''}{usageName(file.role)} · {sizeText(file.size)}</span><StatusText status={file.parse_status || ''} label={statusName[file.parse_status || ''] || '已登记'} /></>}
    actions={<>{parseEligible && <button className="button-primary" onClick={() => actions.onParseLog(file)} disabled={!!actions.actionBusy}>{actions.actionBusy === file.id ? '启动中…' : '提取日志类型'}</button>}{mappingEligible && <button className={parseEligible ? 'button-secondary mapping-entry' : 'button-primary mapping-entry'} onClick={() => actions.onMappingSource(source)} disabled={!!actions.actionBusy}>标准字段映射</button>}</>}>
    {/* #510 O1：分类特征字段属低频输入，收进「高级选项」折叠区；契约（onFeatureField）不变。 */}
    {parseEligible && <details className="file-advanced">
      <summary>高级选项</summary>
      <div className="file-actions"><label>分类特征字段（可选）<input aria-label={file.name + ' 分类特征字段'} placeholder="自动识别" value={actions.featureFields[file.id] || ''} onChange={event => actions.onFeatureField(file.id, event.target.value)} disabled={!!actions.actionBusy} /></label></div>
    </details>}
  </ResultCard>
}

/** 操作记录：右对齐 chip（U3 #542）——还原用户真实提交的业务动作与参数，不以用户口吻伪造文本；身份与时间由轮次头统一提供（#472）。
 *  可访问名带业务名与状态；完成态视觉上只有状态点，进行中 / 待确认 / 失败在点旁显示状态字。有 Run 时点击打开执行详情。
 *  活跃 Run 的执行步骤就地可见（#474）：运行中的映射/解析在对话流内可见当前步骤与批次进度，不切视图；
 *  #496 B2/B7：failed 终态且无回复行披露时就地渲染披露保住失败原因；waiting_confirmation 归回复行承担。
 *  #529：明细行移出气泡——披露行与 chip 同栈（chat-stack）；跳转统一为行尾图标「在轨迹中查看」。 */
function OperationCard({ message, runs, liveEvents, actions, coveredRunIds }: { message: Message; runs: Run[]; liveEvents?: Record<string, LiveRunEvent[]>; actions: TimelineActions; coveredRunIds: Set<string> }) {
  const payload = message.payload || {}
  const action = String(payload.action || '')
  const current = runs.find(run => ACTIVE_RUN_STATUSES.includes(run.status)) || runs.at(-1)
  const disclose = !!current && (ACTIVE_RUN_STATUSES.includes(current.status) || current.status === 'failed') && !coveredRunIds.has(current.id)
  const params = operationParamText(payload)
  const settled = !current || current.status === 'succeeded' || current.status === 'completed'
  // U3 #542 复审：未知状态也要有可访问与可见的状态字（StatusDot 是 aria-hidden 的装饰）。
  const statusLabel = current ? (statusName[current.status] || '未知状态') : ''
  return <div className="chat-stack chat-stack-operation">
    <article className="message from-user operation-record" aria-label={'操作记录：' + businessName(action)}>
      <button type="button" className="operation-chip" aria-label={businessName(action) + (current ? '，' + statusLabel : '')}
        onClick={() => current && actions.onOpenRun(current.id)} disabled={!current}>
        <Icon name="chevron-right" size={12} />
        {businessName(action)}
        {current && <StatusDot status={current.status} />}
        {current && !settled && <span className="operation-chip-status">{statusLabel}</span>}
      </button>
      {params && <p className="operation-params">{params}</p>}
      {runs.length > 1 && <small>共 {runs.length} 次尝试</small>}
    </article>
    {disclose && current && <div className="chat-run-row"><RunDisclosure key={current.id} run={current} liveEvents={liveEvents?.[current.id]} /><RunJumpButton onOpen={() => actions.onOpenRun(current.id)} /></div>}
  </div>
}

function FileMessageCard({ message, conversation, liveEvents, actions }: { message: Message; conversation: Conversation; liveEvents?: Record<string, LiveRunEvent[]>; actions: TimelineActions }) {
  const fileId = String(message.payload?.file_id || '')
  const live = conversation.files.find(file => file.id === fileId)
  const file: FileRecord = live || { id: fileId, name: String(message.payload?.name || '附件'), size: typeof message.payload?.size === 'number' ? message.payload.size : undefined, role: message.payload?.role as FileRecord['role'], parse_status: 'queued' }
  // #496 B4：附件卡的活跃 Run 披露按 file_id 关联，上传校验进度在对话流内可见。
  const activeRun = conversation.runs.find(run => run.file_id === fileId && ACTIVE_RUN_STATUSES.includes(run.status))
  // #510 O1：已有产物或活跃执行时文件卡收成一行（无按钮无输入框），动作由结果卡承担。
  const compact = fileHasResult(file, conversation)
  // #529：明细行移出气泡——附件卡与披露行同栈（chat-stack）等宽左缘对齐；跳转统一为行尾图标。
  return <div className="chat-stack">
    <article className="message from-user file-message" aria-label={'输入附件：' + file.name}><FileRow file={file} actions={actions} compact={compact} /></article>
    {activeRun && <div className="chat-run-row"><RunDisclosure key={activeRun.id} run={activeRun} liveEvents={liveEvents?.[activeRun.id]} /><RunJumpButton onOpen={() => actions.onOpenRun(activeRun.id)} /></div>}
  </div>
}

/** 上传枚举附件的只读摘要卡（#473 W4）：完整规则表迁入结果工作区「枚举附件」视图（EnumAttachmentView），
 *  填充入口仍走 onStartFill 契约，历史附件不提供当前填充入口。 */
function EnumPreviewCard({ fileId, actions }: { fileId: string; actions: TimelineActions }) {
  const [result, setResult] = useState<EnumPreview | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const sequence = useRef(0)
  useEffect(() => {
    const request = ++sequence.current
    api.enumPreview(fileId, { page: 1, size: 1 })
      .then(value => { if (request === sequence.current) { setResult(value); setError('') } })
      .catch(() => { if (request === sequence.current) setError('结果读取失败') })
  }, [fileId, retry])
  // 三态与成功态共用同一卡壳，避免加载/失败/空结果时卡片在时间线里失去身份（Sourcery #472）。
  if (error) return <ResultCard className="enum-result" label="枚举映射预览" title="枚举映射预览"><p role="alert">{error} <button className="button-text" onClick={() => setRetry(retry + 1)}>重试</button></p></ResultCard>
  if (!result) return <ResultCard className="enum-result" label="枚举映射预览" title="枚举映射预览"><p role="status">正在读取枚举映射预览…</p></ResultCard>
  if (!result.sheets.length) return <ResultCard className="enum-result" label="枚举映射预览" title="枚举映射预览"><p>未读取到有效映射规则</p></ResultCard>
  const fillEntry = result.current && actions.canOperate && actions.onStartFill
    ? <button className="button-primary" onClick={() => actions.onStartFill?.(fileId)}>开始填充</button>
    : null
  return <ResultCard className="enum-result" label="枚举映射预览" title="枚举映射预览" meta={result.current ? <StatusText status="completed" label="待填充" className="enum-result-state" /> : <span>历史预览</span>}
    actions={<>{fillEntry}<button className={fillEntry ? 'button-secondary' : 'button-primary'} onClick={() => actions.onOpenEnumRules(fileId)}>查看全部规则</button></>}>
    <p className="enum-result-meta">附件：{result.name} · 本次上传 {result.sheets.length} 个工作表 · 共 {result.sheets.reduce((total, item) => total + item.count, 0)} 条规则</p>
  </ResultCard>
}

function FieldChangeCard({ change, actions }: { change: FieldChangeSummary; actions: TimelineActions }) {
  return <ResultCard title="字段变更" actions={<button className="button-primary" onClick={() => actions.onOpenFieldChanges(change.run_id)}>查看变更</button>}>
    <p>{{ ready: '待选择与应用', applying: '正在应用', applied: '已应用，可查看或撤销本次变更', undone: '已撤销，历史版本保留', cancelled: '已取消' }[change.status] || change.status}</p>
  </ResultCard>
}

/** U4 #544：有结果卡的助手回复只留一句结论，原文经「复制原文」可得（复制后端原文）；纯文本回复不变。
 *  恰好带一个产物且可摘要（log_classification / field_mapping，非填充操作）才替换——
 *  轮次还带其他产物时替换会遮蔽其他结果的确认，保守保留原文；用户消息不带产物，恒走原文。
 *  复制可能失败（剪贴板不可用/被拒），原文同时折叠在「查看原文」里展开可得，不依赖复制成功。 */
function ReplyBody({ content, artifacts }: { content: string; artifacts: Artifact[] }) {
  const summary = artifacts.length === 1 ? summarizeArtifact(artifacts[0]!) : null
  if (!summary) return <p>{content}</p>
  return <>
    <p>{summary}</p>
    <div className="reply-original">
      <CopyButton text={content} label="复制原文" />
      <details><summary>查看原文</summary><pre>{content}</pre></details>
    </div>
  </>
}

export type StepLine = { label: string; detail: string; failed: boolean; running: boolean }

/** 同一步骤的重复进度事件按 scope 合并取最新；末尾并入 Run 的真实失败原因，不逐条回放原始事件。 */
export function dedupeStepLines(events: RunEvent[], run: Run): StepLine[] {
  const latestByScope = new Map<string, RunEvent>()
  for (const event of events) {
    if (event.event_type === 'run_progress' && event.scope_id) latestByScope.set(event.scope_id + ':' + (event.summary?.pipeline_stage || ''), event)
  }
  const lines: StepLine[] = [...latestByScope.values()].map(event => {
    const summary = event.summary || {}
    const parts = [pipelineStageName[summary.pipeline_stage || ''] || phaseName[summary.phase || ''] || '']
    if (summary.current_batch && summary.total_batches) parts.push(`第 ${summary.current_batch}/${summary.total_batches} 批`)
    if (summary.elapsed_seconds) parts.push(`${Math.round(summary.elapsed_seconds)} 秒`)
    if (summary.error_code) parts.push(pipelineErrorName[summary.error_code] || summary.error_code)
    return {
      label: businessName(summary.operation || ''),
      detail: parts.filter(Boolean).join(' · '),
      failed: summary.progress_status === 'failed',
      running: summary.progress_status === 'running',
    }
  })
  if (run.status === 'failed' && run.error_message) {
    lines.push({ label: '失败原因', detail: run.error_message, failed: true, running: false })
  }
  return lines
}

export type LiveRunEvent = { runId: string; sequence: number; scopeId: string; summary: ProgressSummary }

// #529：折叠行的实时说明——「正在<当前步骤> · 第 2/5 批」；无进行中事件时回退最后一个进度事件。
const currentStepText = (events: RunEvent[]): string => {
  const progress = events.filter(event => event.event_type === 'run_progress')
  const latest = [...progress].reverse().find(event => event.summary?.progress_status === 'running') || progress.at(-1)
  const summary = latest?.summary || {}
  const step = pipelineStageName[summary.pipeline_stage || ''] || phaseName[summary.phase || ''] || businessName(summary.operation || '')
  const batch = summary.current_batch && summary.total_batches ? ` · 第 ${summary.current_batch}/${summary.total_batches} 批` : ''
  return step ? `正在${step}${batch}` : '正在执行'
}

/** #529：行尾独立跳转图标——「在轨迹中查看」与行内展开是两个动作；并排文字入口（查看本次执行/查看执行详情）一并退场。 */
function RunJumpButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="icon-button run-jump" aria-label="在轨迹中查看" title="在轨迹中查看" onClick={onOpen}><Icon name="runs" size={12} /></button>
}

const terminalStatuses = ['succeeded', 'completed', 'failed', 'cancelled']
// #496 B3/B7：取消中也是活跃态；waiting_confirmation 不在此列——待确认披露由回复行承担。
const ACTIVE_RUN_STATUSES = ['queued', 'pending', 'running', 'cancelling']

/** 执行步骤披露（#474 蓝图 P4 / #475 W7）：运行/取消/待确认自动取执行明细（会话载荷不带 events，仅 /runs/:id 提供），
 *  SSE 进度经 liveEvents 数组无损并入；批次期间不再逐事件重取 /runs/:id；完成后折叠为一行摘要，展开可见分步明细与失败原因。
 *  #529：展开只由用户决定——运行中不自动展开，折叠行本身就是实时说明（「正在<步骤> · 第 b/t 批」+微光）；
 *  失败默认展开让失败步骤可见；明细行移出气泡，与气泡左缘对齐。
 *  #496 B5：终态折叠态懒取数——挂载不再全量拉 /runs/:id，首次展开才取，壳行先给出可展开入口。
 *  #496 B1：明细取数失败自动重试 ≤2 次；展开动作触发重取，失败原因不再永久丢失。
 *  #496 B8：SSE sequence 是会话级、明细 events 是 Run 级，尺度不可比；改按到达时间合并——
 *  快照落地前到达的直播事件已含于快照，忽略之，防覆盖事件穿透合并致进度回退。 */
function RunDisclosure({ run, liveEvents }: { run: Run; liveEvents?: LiveRunEvent[] }) {
  const inProgress = run.status === 'running' || run.status === 'cancelling'
  const [open, setOpen] = useState(run.status === 'failed')
  const [detail, setDetail] = useState<Run | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const sequence = useRef(0)
  const failures = useRef(0)
  const liveArrivals = useRef(new Map<number, number>())
  const snapshotAt = useRef(0)
  useEffect(() => {
    if (run.status === 'failed') setOpen(true)
    else if (terminalStatuses.includes(run.status)) setOpen(false)
  }, [run.status])
  const fetchable = open || inProgress || run.status === 'waiting_confirmation'
  useEffect(() => {
    if (!fetchable) return undefined
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const request = ++sequence.current
    api.run(run.id).then(value => {
      if (cancelled || request !== sequence.current) return
      failures.current = 0
      snapshotAt.current = Date.now()
      setDetail(value)
    }).catch(() => {
      // 取数失败自动重试 ≤2 次；仍失败保留旧明细，展开动作可再触发重取。
      if (cancelled || request !== sequence.current || failures.current >= 2) return
      failures.current += 1
      timer = setTimeout(() => { if (!cancelled) setRetryTick(tick => tick + 1) }, 800)
    })
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [fetchable, run.id, run.status, retryTick])
  // 直播事件到达时间渲染期幂等登记：只有晚于明细快照的直播事件参与合并。
  for (const item of liveEvents || []) {
    if (!liveArrivals.current.has(item.sequence)) liveArrivals.current.set(item.sequence, Date.now())
  }
  const detailEvents = detail?.events || run.events || []
  const liveItems = (liveEvents || []).filter(item => (liveArrivals.current.get(item.sequence) ?? 0) > snapshotAt.current)
  const mergedLive = [...new Map(liveItems.map(item => [item.sequence, item])).values()].map(item => ({
    sequence: item.sequence, scope_type: 'step', scope_id: item.scopeId, event_type: 'run_progress', status: 'running', summary: item.summary,
  }))
  const lines = dedupeStepLines([...detailEvents, ...mergedLive], detail || run)
  const unfetched = detail === null
  // 排队/待认领且无步骤内容的 Run 不渲染；终态未取数的 Run 保留壳行供展开取数。
  const shellable = unfetched && (terminalStatuses.includes(run.status) || run.status === 'waiting_confirmation')
  if (!lines.length && !inProgress && !open && !shellable) return null
  const seconds = run.started_at && run.finished_at
    ? Math.max(1, Math.round((new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()) / 1000))
    : null
  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next) { failures.current = 0; setRetryTick(tick => tick + 1) }
  }
  // #529：运行中折叠行的实时说明；展开后仍是常规摘要（含已 N 步），展开只由用户决定。
  const collapsedLive = inProgress && !open
  const label = collapsedLive ? currentStepText([...detailEvents, ...mergedLive])
    : inProgress ? `执行中${lines.length ? ` · 已 ${lines.length} 步` : ''}`
    : unfetched && !lines.length ? '查看执行明细'
    : `执行了 ${lines.length} 步${seconds ? ` · ${seconds} 秒` : ''}`
  return <div className="run-disclosure">
    <button className={'run-disclosure-toggle' + (collapsedLive ? ' running' : '')} onClick={toggle} aria-expanded={open}>{label} <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></button>
    {open && lines.length > 0 && <ol className="run-step-list">{lines.map((line, index) => <li key={index} className={'run-step' + (line.failed ? ' run-step-failed' : '') + (line.running ? ' run-step-running' : '')}><div><strong>{line.label}</strong>{line.detail && <span> · {line.detail}</span>}</div></li>)}</ol>}
  </div>
}

export type ConnectionNotice = { kind: 'reconnecting' | 'degraded'; text: string }

/** 对话时间线：按轮次连续展示输入、回复与产物；历史无关联内容单独归组，不伪造用户需求。 */
export function ConversationTimeline({ conversation, actions, renderers, liveEvents, connectionNotice, onRefreshConnection }: {
  conversation: Conversation
  actions: TimelineActions
  liveEvents?: Record<string, LiveRunEvent[]>
  connectionNotice?: ConnectionNotice | null
  onRefreshConnection?: () => void
  renderers: {
    mappingSummary: (artifact: FieldMappingArtifact) => ReactNode
    businessCard: (artifact: Artifact) => ReactNode
    classificationCard: (artifact: Extract<Artifact, { kind: 'log_classification' }>) => ReactNode
    paramsForm?: (message: Message, run: Run | undefined) => ReactNode
  }
}) {
  const { turns } = buildTurns(conversation)
  const rounds = buildRounds(turns, conversation.runs)
  const renderArtifact = (artifact: Artifact) => artifact.kind === 'field_mapping' ? renderers.mappingSummary(artifact) : artifact.kind === 'log_classification' ? renderers.classificationCard(artifact) : renderers.businessCard(artifact)
  return <div className="timeline">
    {conversation.messages.length === 0 && conversation.files.length === 0 && <div className="empty-state compact"><h2>这段会话还没有内容</h2><p>发送消息或上传文件，工作台会在这里显示进展。</p></div>}
    {rounds.map(({ head, members }, index) => {
      const headIsUser = head.actor === 'user'
      // #496 B2：回复行已披露的 Run 由回复行承担摘要，操作卡不重复渲染披露。
      const coveredRunIds = new Set(members.flatMap(({ message, runs }) => {
        if (message.actor === 'user') return []
        const turnRun = (message.run_id ? runs.find(run => run.id === message.run_id) || conversation.runs.find(run => run.id === message.run_id) : undefined) || runs.at(-1)
        return turnRun ? [turnRun.id] : []
      }))
      // U3 #542：跨天会话在轮次之间插日期分隔——上一轮与本轮的头部时间都有效且日期不同才插，缺失或无效不插
      // （复审：本轮时间无效时 dayKey 为 null，不得落进 dayLabel）。
      const prevHead = index > 0 ? rounds[index - 1].head : null
      const prevKey = prevHead ? localDayKey(prevHead.created_at) : null
      // 参照年取第一个有效时间戳的年份（复审：首轮时间无效时不得当作同年）。
      const referenceYear = yearOf(rounds.map(round => round.head.created_at).find(value => yearOf(value) != null))
      const dayKey = head.created_at ? localDayKey(head.created_at) : null
      const dayText = head.created_at && prevKey != null && dayKey != null && dayKey !== prevKey ? dayLabel(head.created_at, referenceYear) : null
      return <Fragment key={head.id}>
        {dayText && <div className="timeline-day" role="separator" aria-label={dayText}>{dayText}</div>}
        {/* 轮次头每轮只出现一次（#472）：U3 #542 起平时隐藏、悬停或键盘聚焦轮次时显示；
         * 作者与时间对读屏用户由容器 aria-label 承载（复审：视觉隐藏元素的栅格相位会扰动全行文字渲染）。 */}
        <div className="chat-round" role="group" aria-label={(headIsUser ? '你' : 'ToolWithAgent') + (head.created_at ? ' ' + readableTime(head.created_at) : '')}>
          <div className="message-head round-head"><strong>{headIsUser ? '你' : 'ToolWithAgent'}</strong><time title={head.created_at ? new Date(head.created_at).toLocaleString('zh-CN') : undefined}>{readableTime(head.created_at)}</time></div>
        {members.map(({ message, artifacts, fieldChanges, runs }) => {
          // 回复经 message.run_id 正挂；输入行（用户文本）经 run.message_id 反向挂到 turn.runs，取最近一次尝试。
          const turnRun = (message.run_id ? runs.find(run => run.id === message.run_id) || conversation.runs.find(run => run.id === message.run_id) : undefined) || runs.at(-1)
          const isUser = message.actor === 'user'
          return <div className={'chat-row' + (isUser ? ' chat-row-user' : '')} key={message.id} id={'message-' + message.id}>
            {message.kind === 'file'
              ? <FileMessageCard message={message} conversation={conversation} liveEvents={liveEvents} actions={actions} />
              : message.kind === 'operation'
                ? <OperationCard message={message} runs={runs} liveEvents={liveEvents} actions={actions} coveredRunIds={coveredRunIds} />
                : <div className={'chat-body'}><div className="chat-stack"><article className={'message ' + (isUser ? 'from-user' : '')}><ReplyBody content={message.content} artifacts={artifacts} />{!isUser && turnRun?.kind === 'file_ingest' && turnRun.status === 'succeeded' && conversation.files.some(file => file.id === turnRun.file_id && file.role === 'enum_mapping') && <EnumPreviewCard key={turnRun.file_id} fileId={turnRun.file_id!} actions={actions} />}{!isUser && !artifacts.some(artifact => artifact.kind === 'log_classification') && <SuggestionChips message={message} actions={actions} />}{artifacts.map(artifact => <div className="timeline-attached" key={artifact.id}>{renderArtifact(artifact)}</div>)}{fieldChanges.map(change => <div className="timeline-attached" key={change.run_id}><FieldChangeCard change={change} actions={actions} /></div>)}</article>{turnRun && (!isUser || ACTIVE_RUN_STATUSES.includes(turnRun.status)) && <div className="chat-run-row"><RunDisclosure key={turnRun.id} run={turnRun} liveEvents={liveEvents?.[turnRun.id]} /><RunJumpButton onOpen={() => actions.onOpenRun(turnRun.id)} /></div>}</div>{!isUser && renderers.paramsForm?.(message, turnRun)}</div>}
          </div>
        })}
        </div>
      </Fragment>
    })}
    {connectionNotice && <div className={'timeline-system-notice timeline-system-' + connectionNotice.kind} role="status">
      <span className="timeline-system-dot" aria-hidden="true" />
      <span>{connectionNotice.text}</span>
      {connectionNotice.kind === 'degraded' && onRefreshConnection && <button type="button" className="button-text" onClick={onRefreshConnection}>立即刷新</button>}
    </div>}
  </div>
}
