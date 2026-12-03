import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, saveDownload, type ClassificationArtifact, type Conversation, type ConversationSummary, type FieldMappingArtifact, type FileRecord, type Identity, type MappingInput, type MappingDraft, type MappingDraftSummary, type ApiError, type Artifact, type Message, type OperationInput, type Run, type ProgressSummary, type Suggestion } from './api'
import { type WorkspaceTab } from './WorkspaceViews'
import { TrajectoryLedger } from './TrajectoryLedger'
import { ConversationTimeline, type ConnectionNotice, type TimelineActions } from './ConversationTimeline'
import { OverflowMenu, ResultCard, StatusText, TaskHintBar, type OverflowItem } from './VisualPrimitives'
import { FieldChangesWorkspace } from './FieldChangesWorkspace'
import { MappingWorkspace } from './MappingWorkspace'
import { MappingSummaryCard } from './ConversationMappingSummary'
import { AdminConsole } from './AdminConsole'
import { DeveloperConsole } from './DeveloperConsole'
import { RunDiagnostics } from './RunDiagnostics'
import { UserHistory } from './UserHistory'
import { MappingDialog } from './MappingDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { BusinessConfirmation, BusinessOperations, businessName, ArtifactValues, progressLabel } from './BusinessWorkspace'
import { LogClassificationCard } from './LogClassificationResult'
import { EnumResultCard } from './EnumResultTable'
import { EnumAttachmentView } from './EnumAttachmentView'

const statusName: Record<string, string> = {
  queued: '排队中', pending: '排队中', running: '运行中', succeeded: '已完成',
  waiting_confirmation: '待确认', completed: '已完成', failed: '失败', cancelled: '已取消'
}
// #476 空状态示例可直发（ChatGPT/Manus 先例）：话术为完整句，点击即发送；带 sample 的场景
// 先自动载入内置示例资产（经现有上传 API，契约不变）再发送——零准备也能端到端跑通。
// 依赖既有映射/产物的动作（修改映射、导出）不进空状态目录，由会话内 chips 适时引导。
const SCENE_TEMPLATES: { title: string; hint: string; prompt: string; sample?: 'log' | 'enum' }[] = [
  { title: '用示例日志试跑解析与映射', hint: '自动载入内置示例日志（.log），完整跑一遍日志类型提取 + 标准字段映射', prompt: '对上传的日志做日志类型提取，然后进行标准字段映射', sample: 'log' },
  { title: '用示例字典提取枚举值', hint: '自动载入内置示例映射附件（.xlsx），提取示例字段的全部取值', prompt: '提取 threat_type 的枚举值', sample: 'enum' },
  { title: '用示例字典标注威胁类型', hint: '自动载入内置示例映射附件（.xlsx），对事件名称字段做威胁类型标注', prompt: '对事件名称字段做威胁类型标注', sample: 'enum' },
  { title: '你能做什么？', hint: '不清楚从哪开始时，直接问我', prompt: '你能做什么？' },
]
const runningStatus = new Set(['queued', 'pending', 'running'])
const readTheme = () => localStorage.getItem('twa-v2-theme') === 'dark' ? 'dark' : 'light'
const readableTime = (value?: string) => value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
// #471：xlsx 用途默认交给后端嗅探（role=auto），显式纠正走暂存行下拉。
const uploadRoleFor = (): 'auto' => 'auto'

type MappingSource = { id: string; kind: 'file' | 'classification'; label: string }
type SourceFields = Pick<MappingInput, 'product' | 'log_vendor' | 'data_source'>
// #478 W8：发送拦截链统一收口——所有需要阻断选择后再发送的场景共用同一弹窗状态机，
// 与 composer 上方单一就近拦截条构成 ≤2 种形态。
type SendResolution =
  | { kind: 'draft'; id: string; content: string; version: number; drafts: MappingDraftSummary[] }
  | { kind: 'confirmation'; id: string; content: string; version: number; run: Run; beforeSend: boolean }
function MappingForm({ source, submitting, onSubmit, onCancel }: { source: MappingSource; submitting: boolean; onSubmit: (fields: SourceFields) => Promise<void>; onCancel: () => void }) {
  const [product, setProduct] = useState('')
  const [vendor, setVendor] = useState('')
  const [dataSource, setDataSource] = useState('')
  const [error, setError] = useState('')
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  return <form className="mapping-form" aria-label="标准字段映射参数" onSubmit={event => {
    event.preventDefault()
    if (!product.trim() || !vendor.trim() || submitting) return
    setError('')
    void onSubmit({ product: product.trim(), log_vendor: vendor.trim(), ...(dataSource.trim() ? { data_source: dataSource.trim() } : {}) }).catch(caught => {
      if (live.current) setError(caught instanceof Error ? caught.message : '字段映射未能启动，请重试。')
    })
  }}><p>标准字段映射：{source.label}</p><div className="mapping-form-fields"><label>产品<input required maxLength={160} value={product} onChange={event => setProduct(event.target.value)} disabled={submitting} /></label><label>厂商<input required maxLength={160} value={vendor} onChange={event => setVendor(event.target.value)} disabled={submitting} /></label><label>数据源（可选）<input maxLength={160} placeholder="留空自动补全" value={dataSource} onChange={event => setDataSource(event.target.value)} disabled={submitting} /></label></div>{error && <p role="alert" className="mapping-error">{error}</p>}<div className="mapping-actions"><button className="button-primary" type="submit" disabled={submitting || !product.trim() || !vendor.trim()}>{submitting ? '启动中…' : '开始映射'}</button><button className="button-secondary" type="button" onClick={onCancel} disabled={submitting}>取消</button></div></form>
}

export function App() {
  const [developerDiagnostics, setDeveloperDiagnostics] = useState(false)
  const [visitedTabs, setVisitedTabs] = useState<WorkspaceTab[]>(['conversation'])
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('conversation')
  const [traceTarget, setTraceTarget] = useState<{ id: string; token: number } | null>(null)
  const [diagnosticRunId, setDiagnosticRunId] = useState<string | null>(null)
  const [resourceTabs, setResourceTabs] = useState<('mapping' | 'results')[]>([])
  const [activeResource, setActiveResource] = useState<'mapping' | 'results'>('mapping')
  const [resourceOpen, setResourceOpen] = useState(false)
  const [resourceWidth, setResourceWidth] = useState<number | null>(null)
  const layoutRef = useRef<HTMLDivElement>(null)
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const resourceTrigger = useRef<HTMLElement | null>(null)
  const openResource = (tab: 'mapping' | 'results') => {
    if (editingPendingRef.current && activeResource === 'mapping' && tab !== 'mapping') { setEditGuard('请先重试保存或取消当前字段修改。'); return false }
    if (document.activeElement instanceof HTMLElement) resourceTrigger.current = document.activeElement
    setResourceTabs(current => current.includes(tab) ? current : [...current, tab])
    setActiveResource(tab)
    setResourceOpen(true)
    if (workspaceTab !== 'conversation') changeWorkspaceTab('conversation')
    return true
  }
  const collapseResource = () => { setResourceOpen(false); if (resourceTrigger.current?.isConnected) resourceTrigger.current.focus() }
  const closeResource = (tab: 'mapping' | 'results') => {
    if (tab === 'mapping' && editingPendingRef.current) { setEditGuard('请先重试保存或取消当前字段修改。'); return }
    const remaining = resourceTabs.filter(item => item !== tab)
    setResourceTabs(remaining)
    if (!remaining.length) collapseResource()
    else if (activeResource === tab) setActiveResource(remaining.at(-1)!)
  }
  const selectResourceTab = (tab: 'mapping' | 'results') => {
    if (editingPendingRef.current && activeResource === 'mapping' && tab !== 'mapping') { setEditGuard('请先重试保存或取消当前字段修改。'); return false }
    setActiveResource(tab)
    return true
  }
  const resourceTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, tab: 'mapping' | 'results') => {
    const index = resourceTabs.indexOf(tab)
    const next = event.key === 'ArrowRight' ? resourceTabs[(index + 1) % resourceTabs.length] : event.key === 'ArrowLeft' ? resourceTabs[(index - 1 + resourceTabs.length) % resourceTabs.length] : event.key === 'Home' ? resourceTabs[0] : event.key === 'End' ? resourceTabs.at(-1) : undefined
    if (!next) return
    event.preventDefault()
    if (selectResourceTab(next)) event.currentTarget.closest('[role="tablist"]')?.querySelector<HTMLButtonElement>(`[data-resource-tab="${next}"]`)?.focus()
  }
  const viewScroll = useRef<Record<string, number>>({})
  const currentTab = useRef<WorkspaceTab>('conversation')
  const contentRef = useRef<HTMLDivElement>(null)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [identities, setIdentities] = useState<Identity[]>([])
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [draft, setDraft] = useState('')
  const draftRef = useRef('')
  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme)
  const [latestProgress, setLatestProgress] = useState<{runId: string; summary: ProgressSummary} | null>(null)
  const [liveEvents, setLiveEvents] = useState<Record<string, { runId: string; sequence: number; scopeId: string; summary: ProgressSummary }[]>>({})
  const artifactRequest = useRef(0)
  const [artifactContent, setArtifactContent] = useState<Record<string, unknown> | null>(null)
  const [artifactError, setArtifactError] = useState('')
  const [artifactLoading, setArtifactLoading] = useState(false)
  const clearReceipt = useRef<{id: string; key: string} | null>(null)
  const [clearBusy, setClearBusy] = useState(false)
  const [clearError, setClearError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmStop, setConfirmStop] = useState<string | null>(null)
  const [pendingFiles, setPendingFiles] = useState<{ file: File; role: 'auto' | 'primary' | 'enum_mapping' }[]>([])
  const [sendResolution, setSendResolution] = useState<SendResolution | null>(null)
  const [navOpen, setNavOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [templateBusy, setTemplateBusy] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [mappingSource, setMappingSource] = useState<MappingSource | null>(null)
  const [fillFrom, setFillFrom] = useState<string | null>(null)
  // #473 W4：结果工作区的「枚举附件」视图定位（完整规则表），对话流摘要卡经 onStartFill/onOpenEnumRules 打开。
  const [enumViewFileId, setEnumViewFileId] = useState<string | null>(null)
  const [fieldChangesId, setFieldChangesSelection] = useState<string | null>(null)
  const [mappingId, setMappingSelection] = useState<string | null>(null)
  const [mappingDraftId, setMappingDraftId] = useState<string | undefined>()
  const [editingPending, setEditingPending] = useState(false)
  const editingPendingRef = useRef(false)
  const [resolutionError, setResolutionError] = useState('')
  const [resolutionConflict, setResolutionConflict] = useState(false)
  const applyReceipts = useRef(new Map<string, { revision: number; key: string }>())
  const [downloadId, setDownloadId] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<{ id: string; message: string } | null>(null)
  const [exportError, setExportError] = useState<{ id: string; message: string } | null>(null)
  const mappingReceipt = useRef<{ payload: string; key: string } | null>(null)
  const [featureFields, setFeatureFields] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // #477 W5 / #478 W8：顶部横条只留错误级；SSE 断连进对话流系统条，发送拦截统一收敛到 composer 就近提示条 + 单一处理弹窗。
  const [connectionNotice, setConnectionNotice] = useState<ConnectionNotice | null>(null)
  const [editGuard, setEditGuard] = useState('')
  const [fieldChangeBlock, setFieldChangeBlock] = useState('')
  const [composerNotice, setComposerNotice] = useState<{ text: string; prompt?: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const eventSequence = useRef(0)
  const activeViewId = useRef<string | null>(null)
  const viewToken = useRef(0)
  const refreshToken = useRef(0)
  const stickToBottom = useRef(true)
  const lastMessageIdRef = useRef<string | null>(null)
  const [newReplies, setNewReplies] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [dismissedParamRuns, setDismissedParamRuns] = useState<string[]>([])
  const scrollConversationToEnd = (behavior: ScrollBehavior = 'auto') => {
    const pane = contentRef.current
    if (!pane) return
    if (typeof pane.scrollTo !== 'function') { pane.scrollTop = pane.scrollHeight; return }
    pane.scrollTo({ top: pane.scrollHeight, behavior })
  }
  const onConversationScroll = () => {
    const pane = contentRef.current
    if (pane) stickToBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 140
  }
  useEffect(() => {
    if (workspaceTab !== 'conversation' || !conversation) return
    const lastId = conversation.messages.at(-1)?.id || null
    if (lastId === lastMessageIdRef.current) return
    const hadPrevious = lastMessageIdRef.current !== null
    lastMessageIdRef.current = lastId
    if (!hadPrevious) return
    if (stickToBottom.current) requestAnimationFrame(() => scrollConversationToEnd())
    else setNewReplies(true)
  }, [conversation, workspaceTab])
  useEffect(() => {
    if (workspaceTab === 'conversation' && connectionNotice && stickToBottom.current) requestAnimationFrame(() => scrollConversationToEnd())
  }, [connectionNotice, workspaceTab])

  const submitRename = async () => {
    const title = titleDraft.trim()
    if (!activeId || !title) return
    try {
      const renamed = await api.renameConversation(activeId, title)
      setRenaming(false)
      setConversation(current => current && current.id === activeId ? { ...current, title: renamed.title } : current)
      setConversations(list => list.map(item => item.id === activeId ? { ...item, title: renamed.title } : item))
    } catch (caught) { setError(caught instanceof Error ? caught.message : '重命名失败。') }
  }
  const submitInlineMapping = async (source: MappingSource, fields: SourceFields) => {
    if (!activeId || identity?.role !== 'user') return
    const input: MappingInput = { ...fields, file_id: source.id }
    await api.fieldMapping(activeId, input, crypto.randomUUID())
    await refreshActive(activeId)
  }
  const changeWorkspaceTab = useCallback((next: WorkspaceTab) => {
    if (contentRef.current) viewScroll.current[currentTab.current] = contentRef.current.scrollTop
    setVisitedTabs(current => current.includes(next) ? current : [...current, next]); setWorkspaceTab(next)
  }, [])
  const setMappingId = (id: string | null) => { if (editingPendingRef.current && id !== mappingId) { setEditGuard('请先重试保存或取消当前字段修改。'); return false } if (id && !openResource('mapping')) return false; setMappingSelection(id); if (id) setFieldChangesSelection(null); return true }
  const setFieldChangesId = (id: string | null) => { if (editingPendingRef.current && id) { setEditGuard('请先重试保存或取消当前字段修改。'); return } if (id && !openResource('results')) return; setFieldChangesSelection(id) }
  useLayoutEffect(() => { if (contentRef.current) contentRef.current.scrollTop = viewScroll.current[workspaceTab] || 0; currentTab.current = workspaceTab }, [workspaceTab])
  const resetMapping = () => { changeWorkspaceTab('conversation'); setVisitedTabs(['conversation']); setTraceTarget(null); setDiagnosticRunId(null); setResourceTabs([]); setResourceOpen(false); setResourceWidth(null); viewScroll.current = {}; setFieldChangesId(null); clearReceipt.current = null; setClearBusy(false); setClearError(''); setLatestProgress(null); setLiveEvents({}); ++artifactRequest.current; setSelectedResultId(null); setArtifactContent(null); setArtifactError(''); setArtifactLoading(false); setSendResolution(null); setMappingDraftId(undefined); setEditingPending(false); editingPendingRef.current = false; setEditGuard(''); setFieldChangeBlock(''); setComposerNotice(null); setConnectionNotice(null); setResolutionError(''); setResolutionConflict(false); setMappingSelection(null); setMappingSource(null); setDownloadId(null); setDownloadError(null); setExportError(null); mappingReceipt.current = null; }
  const refreshList = useCallback(async () => {
    const version = viewToken.current
    const result = await api.conversations()
    if (version === viewToken.current) setConversations(result.items)
    return result.items
  }, [])
  const refreshActive = useCallback(async (id: string) => {
    if (id !== activeViewId.current) return undefined
    const version = viewToken.current
    const request = ++refreshToken.current
    const detail = await api.conversation(id)
    if (version !== viewToken.current || request !== refreshToken.current || id !== activeViewId.current) return undefined
    setConversation(detail)
    if (!detail.field_changes?.some(item => ['ready', 'applying'].includes(item.status))) setFieldChangeBlock('')
    const latest = await api.conversations()
    if (version === viewToken.current && request === refreshToken.current) setConversations(latest.items)
    return detail
  }, [])
  const initialize = useCallback(async () => {
    const version = ++viewToken.current
    setLoading(true)
    setError('')
    try {
      const [me, list] = await Promise.all([api.me(), api.conversations()])
      if (version !== viewToken.current) return
      setIdentity(me)
      setConversations(list.items)
      api.identities().then(result => { if (version === viewToken.current) setIdentities(result.items) }).catch(() => { if (version === viewToken.current) setIdentities([]) })
      const saved = sessionStorage.getItem('twa-v2-active')
      const chosen = list.items.find(item => item.id === saved)?.id || list.items[0]?.id || null
      activeViewId.current = chosen
      setActiveId(chosen)
      if (chosen) {
        const detail = await api.conversation(chosen)
        if (version === viewToken.current) setConversation(detail)
      }
      else setConversation(null)
    } catch (caught) {
      if (version === viewToken.current) setError(caught instanceof Error ? caught.message : '工作台加载失败，请重试。')
    } finally { if (version === viewToken.current) setLoading(false) }
  }, [])
  useEffect(() => { void initialize() }, [initialize])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('twa-v2-theme', theme)
  }, [theme])
  useEffect(() => {
    if (!activeId) return
    sessionStorage.setItem('twa-v2-active', activeId)
    eventSequence.current = 0
    setConnectionNotice(null)
    const version = viewToken.current
    let live = true
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    // W7 分级：进度增量合并（零 GET）；Run 生命周期低频事件立即校准全量——
    // 批次高频进度流不再逐事件两次全量 GET，确认弹窗/终态状态即时就位；SSE 契约不变。
    // #477 W5：SSE 断连/同步降级以对话流内联系统条呈现，重连成功或收到事件后静默消除。
    const calibrate = () => {
      if (live) void refreshActive(activeId)
        .then(() => { if (live && version === viewToken.current) setConnectionNotice(current => current?.kind === 'degraded' ? null : current) })
        .catch(() => { if (live && version === viewToken.current) setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' }) })
    }
    const connect = () => {
      source = new EventSource(api.eventsUrl(activeId, eventSequence.current), { withCredentials: true })
      source.onopen = () => {
        if (live && version === viewToken.current) setConnectionNotice(null)
      }
      source.onmessage = event => {
        if (live && version === viewToken.current) setConnectionNotice(current => current ? null : current)
        try {
          const record = JSON.parse(event.data) as { sequence?: number; event_type?: string; resource_id?: string; payload?: ProgressSummary & { scope_id?: string } }
          eventSequence.current = Math.max(eventSequence.current, record.sequence || Number(event.lastEventId) || 0)
          if (!live || version !== viewToken.current || !record.event_type || !record.resource_id) return
          if (record.event_type === 'run_progress' && record.payload) {
            setLatestProgress({runId: record.resource_id, summary: record.payload})
            // 无损累积：单槽会被同批事件覆盖丢帧，按 runId 分桶追加，由披露组件按 sequence 去重合并。
            setLiveEvents(current => ({...current, [record.resource_id!]: [...(current[record.resource_id!] || []), { runId: record.resource_id!, sequence: record.sequence || 0, scopeId: String(record.payload!.scope_id || ''), summary: record.payload! }]}))
            return
          }
          if (record.event_type === 'run_started') {
            // 排队 → 运行：本地 patch 即可，避免每个 Run 起步都两次全量 GET
            setConversation(current => current && current.id === activeId
              ? {...current, runs: current.runs.map(run => run.id === record.resource_id && run.status === 'queued' ? {...run, status: 'running'} : run)}
              : current)
            return
          }
          if (['run_queued', 'run_succeeded', 'run_failed', 'run_cancelled', 'run_cancelling', 'run_waiting_confirmation', 'artifact_published'].includes(record.event_type)) calibrate()
        } catch { /* 忽略畸形记录；连接级故障由重连校准。 */ }
      }
      source.onerror = () => {
        source?.close()
        if (live && version === viewToken.current) {
          setConnectionNotice({ kind: 'reconnecting', text: '实时连接中断，正在重连…' })
          timer = setTimeout(() => {
            if (!live || version !== viewToken.current) return
            connect()
            const probe = source
            // 无新事件时后端 StreamingResponse 可能延迟 flush 首帧导致 onopen 尚未触发；
            // 若校准刷新成功且新 SSE 实例未失败关闭，即视为链路恢复，静默清除重连提示。
            void refreshActive(activeId)
              .then(() => {
                if (live && version === viewToken.current && probe === source && probe?.readyState !== EventSource.CLOSED) {
                  setConnectionNotice(null)
                }
              })
              .catch(() => {})
          }, 2500)
        }
      }
    }
    connect()
    return () => { live = false; source?.close(); if (timer) clearTimeout(timer) }
  }, [activeId, refreshActive])
  const selectConversation = async (id: string) => {
    const version = ++viewToken.current
    activeViewId.current = id
    setActiveId(id)
    setConversation(null)
    setLoading(true)
    resetMapping(); setActionBusy(null); setBusy(false)
    setNavOpen(false)
    setError('')
    lastMessageIdRef.current = null
    stickToBottom.current = true
    setNewReplies(false)
    try {
      const detail = await api.conversation(id)
      if (version === viewToken.current) setConversation(detail)
    } catch (caught) {
      if (version === viewToken.current) setError(caught instanceof Error ? caught.message : '会话加载失败。')
    } finally { if (version === viewToken.current) setLoading(false) }
  }
  const createConversation = async () => {
    const version = viewToken.current
    setBusy(true); setError('')
    try {
      const item = await api.createConversation()
      if (!isCurrent(version)) return
      await refreshList()
      if (!isCurrent(version)) return
      await selectConversation(item.id)
    } catch (caught) { if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '创建会话失败。') }
    finally { if (isCurrent(version)) setBusy(false) }
  }
  const isCurrent = (version: number, id?: string) => version === viewToken.current && (!id || id === activeViewId.current)
  const ensureConversation = async (version: number) => {
    if (!isCurrent(version)) return null
    if (activeViewId.current) return activeViewId.current
    const item = await api.createConversation()
    if (!isCurrent(version)) return null
    activeViewId.current = item.id
    setActiveId(item.id)
    setConversation({ ...item, messages: [], files: [], runs: [] })
    await refreshList()
    return isCurrent(version, item.id) ? item.id : null
  }
  const draftChanged = (next: MappingDraft) => {
    if (next.conversation_id !== activeViewId.current) return
    setConversation(current => current ? { ...current, drafts: [...(current.drafts || []).filter(item => item.id !== next.id), next] } : current)
  }
  const pendingChanged = (value: boolean) => { editingPendingRef.current = value; setEditingPending(value); if (!value) setEditGuard('') }
  const unresolvedDrafts = (items: MappingDraftSummary[] = []) => items.filter(item => item.status === 'applying' || (item.status === 'active' && item.changed_count > 0))
  const applyAndWait = async (initial: MappingDraft, version: number): Promise<MappingDraft | null> => {
    const id = initial.conversation_id
    if (!isCurrent(version, id)) return null
    let current = initial
    if (current.status !== 'applying') {
      let receipt = applyReceipts.current.get(current.id)
      if (!receipt || receipt.revision !== current.revision) {
        receipt = { revision: current.revision, key: crypto.randomUUID() }
        applyReceipts.current.set(current.id, receipt)
      }
      const result = await api.applyMappingDraft(current.id, current.revision, receipt.key)
      if (!isCurrent(version, id)) return null
      current = result.draft
      draftChanged(current)
      await refreshActive(id)
    }
    if (!isCurrent(version, id)) return null
    while (current.status === 'applying') {
      if (!current.apply_run_id) throw new Error('应用执行信息不完整，请重新加载草稿。')
      const queriedRun = current.apply_run_id
      const [run, next] = await Promise.all([api.run(queriedRun), api.mappingDraft(current.id)])
      if (!isCurrent(version, id)) return null
      if (next.revision !== initial.revision) throw Object.assign(new Error('草稿已更新，已停止等待旧版本。请重新加载草稿。'), { code: 'draft_revision_conflict' })
      current = next
      draftChanged(current)
      // REST reads can straddle the atomic publication transaction. The applied
      // Draft is the publication receipt; an earlier queued Run read is harmless.
      if (current.apply_run_id && current.apply_run_id !== queriedRun) continue
      if (current.status === 'applied' && current.applied_artifact_id && current.apply_run_id === queriedRun) break
      if (run.status === 'succeeded') {
        if (current.status !== 'applying') throw new Error('尚未确认正式结果发布，请重新查询应用结果。')
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (!isCurrent(version, id)) return null
        continue
      }
      if (run.status === 'failed' || run.status === 'cancelled') {
        applyReceipts.current.delete(current.id)
        await refreshActive(id)
        throw Object.assign(new Error(run.error_message || '修改未应用，草稿和旧正式结果已保留。'), { mappingDraft: current })
      }
      if (current.status !== 'applying') throw Object.assign(new Error('修改未应用，草稿已恢复，请检查后重试。'), { mappingDraft: current })
      await new Promise(resolve => setTimeout(resolve, 1000))
      if (!isCurrent(version, id)) return null
    }
    if (current.status !== 'applied' || !current.applied_artifact_id) throw new Error('没有可确认的新正式结果，请重新加载草稿。')
    await refreshActive(id)
    return isCurrent(version, id) ? current : null
  }
  const discardDraft = async (current: MappingDraft, version: number) => {
    if (!isCurrent(version, current.conversation_id)) return null
    const next = await api.discardMappingDraft(current.id, current.revision)
    if (!isCurrent(version, current.conversation_id)) return null
    draftChanged(next)
    await refreshActive(current.conversation_id)
    return isCurrent(version, current.conversation_id) ? next : null
  }
  const interceptBeforeSend = (source: Conversation | null, id: string, content: string, version: number): boolean => {
    const remaining = unresolvedDrafts(source?.drafts)
    if (remaining.length) {
      setSendResolution({ kind: 'draft', id, content, version, drafts: remaining })
      setResolutionError('')
      return true
    }
    const pendingFields = source?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
    if (pendingFields) {
      setFieldChangesId(pendingFields.run_id)
      setFieldChangeBlock('消息尚未发送，请先处理当前字段变更。')
      return true
    }
    const waiting = source?.runs.find(run => run.status === 'waiting_confirmation' && !source?.field_changes?.some(item => item.run_id === run.id))
    if (waiting) {
      setSendResolution({ kind: 'confirmation', id, content, version, run: waiting, beforeSend: true })
      return true
    }
    return false
  }
  const sendContent = async (id: string, content: string, version: number) => {
    if (!isCurrent(version, id) || editingPendingRef.current) return
    try {
      await api.sendMessage(id, content)
      if (!isCurrent(version, id)) return
      setDraft(''); draftRef.current = ''; setSendResolution(null); setResolutionError(''); setComposerNotice(null); setFieldChangeBlock('')
      await refreshActive(id)
      if (isCurrent(version, id) && workspaceTab === 'conversation') { setNewReplies(false); stickToBottom.current = true; requestAnimationFrame(() => scrollConversationToEnd()) }
    } catch (caught) {
      if (!isCurrent(version, id)) return
      const code = (caught as ApiError).code
      if (code === 'draft_resolution_required') {
        const detail = await api.conversation(id)
        if (!isCurrent(version, id)) return
        setConversation(detail)
        setSendResolution({ kind: 'draft', id, content, version, drafts: unresolvedDrafts(detail.drafts) })
        setResolutionError('还有未应用的修改，请选择如何处理后继续发送。')
      } else if (code === 'field_preview_resolution_required') {
        const detail = await refreshActive(id); if (!isCurrent(version, id)) return
        const pending = detail?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
        if (pending) setFieldChangesId(pending.run_id)
        setFieldChangeBlock('请先查看字段变更，应用或取消后再发送。')
      } else if (code === 'confirmation_resolution_required') {
        const detail = await api.conversation(id); if (!isCurrent(version, id)) return; setConversation(detail)
        const run = detail.runs.find(item => item.status === 'waiting_confirmation')
        if (run) setSendResolution({ kind: 'confirmation', id, content, version, run, beforeSend: true })
        else throw caught
      } else throw caught
    }
  }
  const send = async (input?: string) => {
    let content = (input ?? draftRef.current).trim()
    const version = viewToken.current
    if (!content || busy || clearBusy || uploading || sendResolution || editingPendingRef.current) return
    setError('')
    try {
      // #457：发送即携带——暂存文件自动「上传→等校验完成」再发消息；期间 busy 未置位，输入区保持可编辑，
      // 发送内容取等待后的最新草稿（draftRef），等待期间补打的内容不丢。
      let fresh: Conversation | null = null
      if (pendingFiles.length) {
        const staged = await uploadStaged(version)
        if (!staged) return
        fresh = staged.detail
        if (!input) {
          content = draftRef.current.trim()
          if (!content) return
        }
      }
      setBusy(true)
      const id = await ensureConversation(version)
      if (!id || !isCurrent(version, id)) return
      if (interceptBeforeSend(fresh ?? conversation, id, content, version)) return
      await sendContent(id, content, version)
    } catch (caught) { if (isCurrent(version)) { if (input) { setDraft(current => current || content); draftRef.current = draftRef.current || content } setError(caught instanceof Error ? caught.message : '消息发送失败。') } }
    finally { if (isCurrent(version)) setBusy(false) }
  }
  const resolveSend = async (choice: 'apply' | 'discard') => {
    if (sendResolution?.kind !== 'draft' || busy || resolutionConflict) return
    const { id, content, version } = sendResolution
    const target = sendResolution.drafts[0]
    if (!target || !isCurrent(version, id)) return
    setBusy(true); setResolutionError('')
    try {
      const current = await api.mappingDraft(target.id)
      if (!isCurrent(version, id)) return
      if (current.id !== target.id || current.conversation_id !== id || current.conversation_id !== target.conversation_id || current.base_artifact_id !== target.base_artifact_id || current.revision !== target.revision) {
        throw Object.assign(new Error('草稿已更新，已停止处理。请重新加载草稿状态后确认。'), { code: 'draft_revision_conflict' })
      }
      if (current.status === 'active' || current.status === 'applying') {
        const resolved = choice === 'apply' ? await applyAndWait(current, version) : await discardDraft(current, version)
        if (!resolved || !isCurrent(version, id)) return
      }
      const detail = await api.conversation(id)
      if (!isCurrent(version, id)) return
      setConversation(detail)
      const remaining = unresolvedDrafts(detail.drafts)
      if (remaining.length) setSendResolution({ kind: 'draft', id, content, version, drafts: remaining })
      else { setSendResolution({ kind: 'draft', id, content, version, drafts: [] }); setMappingId(null); setMappingDraftId(undefined); await sendContent(id, content, version) }
    } catch (caught) { if (isCurrent(version, id)) { setResolutionError(caught instanceof Error ? caught.message : '草稿处理失败，消息尚未发送。'); if ((caught as ApiError).code === 'draft_revision_conflict') setResolutionConflict(true) } }
    finally { if (isCurrent(version, id)) setBusy(false) }
  }
  const reloadResolution = async () => {
    if (sendResolution?.kind !== 'draft' || busy) return
    const { id, content, version } = sendResolution
    setBusy(true)
    try {
      const detail = await api.conversation(id)
      if (!isCurrent(version, id)) return
      setConversation(detail); setSendResolution({ kind: 'draft', id, content, version, drafts: unresolvedDrafts(detail.drafts) }); setResolutionError(''); setResolutionConflict(false)
    } catch (caught) { if (isCurrent(version, id)) setResolutionError(caught instanceof Error ? caught.message : '草稿状态加载失败。') }
    finally { if (isCurrent(version, id)) setBusy(false) }
  }
  const returnToEditing = () => {
    if (sendResolution?.kind !== 'draft' || busy) return
    const next = sendResolution.drafts[0]
    setSendResolution(null); setResolutionError(''); setResolutionConflict(false)
    if (next) { setMappingId(next.base_artifact_id); setMappingDraftId(next.id) }
  }
  // #470：确认文案收进 ConfirmDialog；触发器只开弹窗，用户确认后才执行。
  const requestClearBusiness = () => {
    if (!activeId || identity?.role !== 'user' || clearBusy || busy) return
    setConfirmClear(true)
  }
  const clearBusiness = async () => {
    if (!activeId || identity?.role !== 'user' || clearBusy || busy) return
    const version = viewToken.current, id = activeId
    if (clearReceipt.current?.id !== id) clearReceipt.current = {id, key: crypto.randomUUID()}
    setClearBusy(true); setClearError('')
    try {
      await api.sendMessage(id, '清空数据', clearReceipt.current.key)
      if (!isCurrent(version, id)) return
      setSendResolution(null); setResolutionError(''); setResolutionConflict(false)
      setMappingId(null); setMappingDraftId(undefined); setMappingSource(null); setEditingPending(false); editingPendingRef.current = false
      setEditGuard(''); setFieldChangeBlock(''); setComposerNotice(null)
      await refreshActive(id)
      if (isCurrent(version, id)) clearReceipt.current = null
    } catch (caught) {if (isCurrent(version, id)) setClearError(caught instanceof Error ? caught.message : '清空未能启动，业务数据和未发送文本已保留。')}
    finally {if (isCurrent(version, id)) setClearBusy(false)}
  }
  // #454：多文件暂存清单——一次选多份，按扩展名默认分派用途，确认后逐份上传。
  // #459：selected 是 input 的 live FileList，必须先物化再清空 value——
  // updater 延迟求值时（fiber 有 pending 更新，如挂载 initialize 之后）原引用已被清空，状态会静默丢失。
  const stageFiles = (selected: FileList | null) => {
    if (!selected?.length) return
    const picked = Array.from(selected, file => ({ file, role: uploadRoleFor() }))
    setPendingFiles(current => [...current, ...picked])
    if (fileInput.current) fileInput.current.value = ''
  }
  // #457：发送即携带——上传暂存并等待全部文件校验完成（_freeze_business 在消息创建时冻结附件，
  // 未等到 succeeded 就发送会丢附件），返回最新会话；失败/超时返回 null 且不回滚已成功文件。
  // #476：items 可显式传入（空状态示例资产直载），缺省仍取暂存清单；显式清单不属于暂存，不回写 UI。
  const uploadStaged = async (version: number, items: { file: File; role: 'auto' | 'primary' | 'enum_mapping' }[] = pendingFiles): Promise<{ id: string; detail: Conversation } | null> => {
    setUploading(true); setError('')
    try {
      const id = await ensureConversation(version)
      if (!id || !isCurrent(version, id)) return null
      const uploadedIds: string[] = []
      for (const item of [...items]) {
        const result = await api.uploadFile(id, item.file, item.role)
        uploadedIds.push(result.file.id)
        setPendingFiles(current => current.filter(entry => entry !== item))
        if (!isCurrent(version, id)) return null
      }
      const deadline = Date.now() + 30000
      while (Date.now() < deadline) {
        const detail = await api.conversation(id)
        if (!isCurrent(version, id)) return null
        const files = detail.files.filter(file => uploadedIds.includes(file.id))
        if (files.length === uploadedIds.length) {
          const failed = files.filter(file => file.parse_status === 'failed')
          if (failed.length) { setError(`文件校验未通过：${failed.map(file => file.name).join('、')}，请处理后重试。`); return null }
          if (files.every(file => file.parse_status === 'succeeded')) { setConversation(detail); return { id, detail } }
        }
        await new Promise(resolve => setTimeout(resolve, 500))
      }
      setError('文件校验超时，请稍后重试。')
      return null
    } catch (caught) { if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '上传失败，请检查文件后重试。'); return null }
    finally { setUploading(false) }
  }
  const uploadPending = async () => {
    if (clearBusy || uploading || busy || !pendingFiles.length) return
    await uploadStaged(viewToken.current)
  }
  // #476 空状态示例通路：内置示例资产（v2/frontend/public/samples/）经 fetch 构造 File，
  // 走既有 uploadStaged 上传与校验等待——契约不变。载入失败给错误、不发消息。
  const SAMPLE_ASSETS = {
    log: { url: '/samples/sample-firewall.log', name: 'sample-firewall.log', type: 'text/plain', role: 'auto' as const },
    enum: { url: '/samples/sample-enum-mapping.xlsx', name: 'sample-enum-mapping.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', role: 'enum_mapping' as const },
  }
  const loadSampleAsset = async (sample: 'log' | 'enum', version: number) => {
    const asset = SAMPLE_ASSETS[sample]
    const response = await fetch(asset.url)
    if (!response.ok) throw new Error(`示例资源加载失败（HTTP ${response.status}），请重试。`)
    const file = new File([await response.blob()], asset.name, { type: asset.type })
    return uploadStaged(version, [{ file, role: asset.role }])
  }
  const runTemplate = async (template: typeof SCENE_TEMPLATES[number]) => {
    if (busy || uploading || clearBusy || loading || !!sendResolution || editingPendingRef.current || templateBusy) return
    if (!template.sample) { void send(template.prompt); return }
    const version = viewToken.current
    setTemplateBusy(template.title); setError('')
    try {
      if (await loadSampleAsset(template.sample, version)) await send(template.prompt)
    } catch (caught) {
      if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '示例载入失败，请重试。')
    } finally { setTemplateBusy(null) }
  }
  const parseLog = async (file: FileRecord) => {
    if (!activeId || actionBusy || file.active === false) return
    setActionBusy(file.id); setError('')
    try {
      await api.logParse(activeId, file.id, featureFields[file.id]?.trim() || undefined)
      await refreshActive(activeId)
    } catch (caught) { setError(caught instanceof Error ? caught.message : '日志类型提取未能启动。') }
    finally { setActionBusy(null) }
  }
  const submitKnowledge = async (artifact: ClassificationArtifact) => {
    if (!activeId || actionBusy) return
    setActionBusy(artifact.id); setError('')
    try {
      await api.submitLogKnowledge(artifact.id)
      await refreshActive(activeId)
    } catch (caught) { setError(caught instanceof Error ? caught.message : '日志知识申请未能启动。') }
    finally { setActionBusy(null) }
  }
  // 导出入口规则一键直出：排队既有 export 操作 → 等完成 → 自动下载规则 TXT（#444 验收反馈）。
  // 规则文件头要求数据源产品/厂商，元数据由标准字段映射带入；未映射的会话直接指引，不发注定失败的导出。
  const exportReceipt = useRef<{payload: string; key: string} | null>(null)
  const exportEntryRules = async (artifact: ClassificationArtifact) => {
    if (!activeId || identity?.role !== 'user' || actionBusy) return
    const hasMapping = (conversation?.artifacts || []).some(item => item.kind === 'field_mapping' && 'current' in item && item.current)
    if (!hasMapping) {
      setExportError({id: artifact.id, message: '导出入口规则需要数据源产品/厂商：请先完成「标准字段映射」后重试。'})
      return
    }
    const version = viewToken.current, id = activeId
    const input: OperationInput = {step: {step_id: 'operation', type: 'export', source_ref: 'session.log_classification.entry_rules'}, source_artifact_id: artifact.id}
    const payload = JSON.stringify([id, input])
    if (exportReceipt.current?.payload !== payload) exportReceipt.current = {payload, key: crypto.randomUUID()}
    setActionBusy('export:' + artifact.id); setExportError(null)
    try {
      const queued = await api.operation(id, input, exportReceipt.current.key)
      if (!isCurrent(version, id)) return
      let run = await api.run(queued.run.id)
      while (!['succeeded', 'failed', 'cancelled'].includes(run.status)) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (!isCurrent(version, id)) return
        run = await api.run(queued.run.id)
      }
      if (run.status !== 'succeeded') throw new Error(run.error_message || '规则导出未完成，请重试。')
      const detail = await api.conversation(id)
      if (!isCurrent(version, id)) return
      const produced = (detail.artifacts || []).find(item => item.kind === 'config_export' && item.run_id === queued.run.id)
      if (!produced) throw new Error('未找到导出的规则产物，请到结果与产物中查看。')
      const file = await api.mappingDownload(produced.id)
      if (isCurrent(version, id)) saveDownload(file)
    } catch (caught) {
      if (isCurrent(version, id)) setExportError({id: artifact.id, message: caught instanceof Error ? caught.message : '规则导出失败，请重试。'})
    } finally {
      if (isCurrent(version, id)) setActionBusy(null)
    }
  }
  const startMapping = async (fields: SourceFields) => {
    if (!activeId || !mappingSource || actionBusy || identity?.role !== 'user') return
    const version = viewToken.current
    const id = activeId
    if (mappingSource.kind === 'file' && conversation?.files.find(file => file.id === mappingSource.id)?.active === false) return
    const input: MappingInput = { ...fields, ...(mappingSource.kind === 'file' ? { file_id: mappingSource.id } : { classification_artifact_id: mappingSource.id }) }
    const payload = JSON.stringify([id, input])
    if (mappingReceipt.current?.payload !== payload) mappingReceipt.current = { payload, key: crypto.randomUUID() }
    setActionBusy(mappingSource.id)
    try {
      await api.fieldMapping(id, input, mappingReceipt.current.key)
      if (version !== viewToken.current) return
      setMappingSource(null); mappingReceipt.current = null
      await refreshActive(id)
    } finally { if (version === viewToken.current) setActionBusy(null) }
  }
  const downloadMapping = async (id: string) => {
    if (downloadId) return
    const version = viewToken.current
    setDownloadId(id); setDownloadError(null)
    try {
      const file = await api.mappingDownload(id)
      if (version === viewToken.current) saveDownload(file)
    } catch (caught) {
      if (version === viewToken.current) setDownloadError({ id, message: caught instanceof Error ? caught.message : '配置下载失败，请重试。' })
    } finally { if (version === viewToken.current) setDownloadId(null) }
  }
  const mappingForm = (source: MappingSource) => mappingSource?.id === source.id && mappingSource.kind === source.kind && <MappingForm key={source.id} source={source} submitting={!!actionBusy} onSubmit={startMapping} onCancel={() => setMappingSource(null)} />
  const retryRun = async (runId: string) => {
    if (!activeId || actionBusy) return
    setActionBusy(runId); setError('')
    try { await api.retryRun(runId); await refreshActive(activeId) }
    catch (caught) { setError(caught instanceof Error ? caught.message : '重新执行失败。') }
    finally { setActionBusy(null) }
  }
  const requestStopRun = (runId: string) => {
    if (!activeId || actionBusy) return
    setConfirmStop(runId)
  }
  const stopRun = async (runId: string) => {
    if (!activeId || actionBusy) return
    setActionBusy(runId); setError('')
    try {
      const { token } = await api.cancelToken(runId)
      await api.cancelRun(runId, token)
      await refreshActive(activeId)
    } catch (caught) { setError(caught instanceof Error ? caught.message : '停止执行失败。') }
    finally { setActionBusy(null) }
  }
  const switchIdentity = async (userId: string) => {
    ++viewToken.current
    activeViewId.current = null
    setActiveId(null); resetMapping(); setConversation(null); setActionBusy(null); setLoading(true)
    setBusy(true); setError('')
    try {
      await api.selectIdentity(userId)
      sessionStorage.removeItem('twa-v2-active')
      setActiveId(null); setConversation(null)
      await initialize()
    } catch (caught) { setError(caught instanceof Error ? caught.message : '切换身份失败。') }
    finally { setBusy(false) }
  }
  const openRun = async (runId: string) => {
    setDiagnosticRunId(null)
    setTraceTarget(current => ({ id: runId, token: (current?.token || 0) + 1 }))
    changeWorkspaceTab('trace')
  }
  const openHistory = async (conversationId: string, runId: string | null, messageId: string | null) => {
    await selectConversation(conversationId)
    if (runId) await openRun(runId)
    else if (messageId) locate(messageId)
  }
  const activeRun = conversation?.runs.find(run => runningStatus.has(run.status))
  const waitingRun = conversation?.runs.find(run => run.status === 'waiting_confirmation' && !conversation?.field_changes?.some(item => item.run_id === run.id))
  const selectedArtifact = conversation?.artifacts?.find(item => item.id === selectedResultId)
  const openArtifact = async (artifact: Artifact) => {
    if (!openResource('results')) return
    setFieldChangesSelection(null)
    setEnumViewFileId(null)
    const version = viewToken.current; const id = activeViewId.current; const request = ++artifactRequest.current
    setSelectedResultId(artifact.id); setArtifactContent(null); setArtifactError(''); setArtifactLoading(true)
    try { const content = await api.artifactContent(artifact.id); if (request === artifactRequest.current && isCurrent(version, id || undefined)) setArtifactContent(content) }
    catch (caught) { if (request === artifactRequest.current && isCurrent(version, id || undefined)) setArtifactError(caught instanceof Error ? caught.message : '结果加载失败。') }
    finally { if (request === artifactRequest.current && isCurrent(version, id || undefined)) setArtifactLoading(false) }
  }
  const locate = (messageId?: string | null) => { if (messageId) { changeWorkspaceTab('conversation'); requestAnimationFrame(() => document.getElementById('message-' + messageId)?.scrollIntoView?.({block: 'center'})) } }
  const applySuggestion = (suggestion: Suggestion, message: Message) => {
    if (suggestion.type === 'prompt') { setDraft(suggestion.text || ''); draftRef.current = suggestion.text || ''; return }
    if (suggestion.id === 'log_parse') {
      const file = conversation?.files.find(item => item.id === suggestion.file_id)
      if (file) void parseLog(file)
    } else if (suggestion.id === 'field_mapping') {
      void send('标准字段映射')
    } else if (suggestion.id === 'open_results' || suggestion.id === 'download') {
      const artifact = conversation?.artifacts?.find(item => item.id === suggestion.artifact_id) || conversation?.artifacts?.[(conversation.artifacts?.length || 1) - 1]
      if (!artifact) return
      if (suggestion.id === 'open_results') void openArtifact(artifact)
      else void downloadMapping(artifact.id)
    } else if (suggestion.id === 'retry') {
      if (message.run_id) void retryRun(message.run_id)
    } else if (suggestion.id === 'open_trace') {
      if (message.run_id) void openRun(message.run_id)
    } else if (suggestion.id === 'upload_enum_attachment') {
      // #476 J4 填充双通路：本地上传走既有选择器（xlsx 经 auto 嗅探归附件，#471）。
      fileInput.current?.click()
    } else if (suggestion.id === 'load_sample_enum') {
      // #476 J4 填充双通路：载入内置示例映射附件；#477 W5 方案 A——改 composer 上方就近轻提示（可填入/关闭）。
      const version = viewToken.current
      void (async () => {
        if (busy || uploading || clearBusy || loading || templateBusy) return
        try {
          if (await loadSampleAsset('enum', version)) setComposerNotice({ text: '示例字典已载入，发送「提取 threat_type 的枚举值」即可试跑。', prompt: '提取 threat_type 的枚举值' })
        } catch (caught) { if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '示例字典载入失败，请重试。') }
      })()
    }
  }
  const businessCard = (artifact: Artifact) => artifact.kind === 'enum_values' || artifact.kind === 'threat_mapping' ? <EnumResultCard key={identity?.id + ':' + activeId + ':' + artifact.id} artifact={artifact} identityKey={identity?.id + ':' + activeId} onOpen={() => void openArtifact(artifact)} onDownload={() => void downloadMapping(artifact.id)} downloading={!!downloadId} error={downloadError?.id === artifact.id ? downloadError.message : undefined} /> : <ResultCard className="ledger-row" key={artifact.id} label={businessName(artifact.kind) + '结果'} title={businessName(artifact.kind) + '结果'}
    actions={<><button className="button-primary" onClick={() => void openArtifact(artifact)}>查看产物</button><button className="button-secondary" onClick={() => void downloadMapping(artifact.id)} disabled={!!downloadId}>下载产物</button></>}>
    {artifact.kind === 'config_export' && <p>{artifact.item_count ?? (typeof artifact.summary?.item_count === 'number' ? artifact.summary.item_count : 0)} 项</p>}
    {'current' in artifact && !artifact.current && <p className="mapping-warning">历史结果，可查看和下载。</p>}
    {downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{downloadError.message}</p>}
  </ResultCard>
  const mappingSummary = (artifact: FieldMappingArtifact) => { const draft = conversation?.drafts?.find(item => item.base_artifact_id === artifact.id && ['active', 'applying'].includes(item.status)); return <MappingSummaryCard key={identity?.id + ':' + activeId + ':' + artifact.id} artifact={artifact} editable={identity?.role === 'user'} draftId={draft?.id} draftSummary={draft} onDraftChange={draftChanged} onPendingChange={pendingChanged} onOpenFull={() => { if (setMappingId(artifact.id)) { setMappingDraftId(undefined); resourceTrigger.current = document.getElementById('mapping-' + artifact.id)?.querySelector('button') || null } }} onOpenDrawer={() => void openArtifact(artifact)} onDownload={() => void downloadMapping(artifact.id)} downloading={downloadId === artifact.id} downloadError={downloadError?.id === artifact.id ? downloadError.message : ''} /> }
  const liveDrafts = unresolvedDrafts(conversation?.drafts)
  const fieldChange = conversation?.field_changes?.find(item => item.run_id === fieldChangesId)
  const mappingArtifact = conversation?.artifacts?.find((artifact): artifact is FieldMappingArtifact => artifact.kind === 'field_mapping' && artifact.id === mappingId)
  const classificationCard = (artifact: ClassificationArtifact) => {
    const identityKey = identity?.id + ':' + activeId + ':' + artifact.id
    // #472 J3：分类卡收敛为恰一个主操作（默认下一步=标准字段映射），其余低频动作进「···」次级区；
    // chips 与卡片按钮不重复同一动作的不变式由 ConversationTimeline 的分类轮次抑制保持。
    const canMap = identity?.role === 'user' && artifact.mapping_eligible
    const canExport = identity?.role === 'user' && artifact.mapping_eligible
    const canSubmit = identity?.role === 'user' && artifact.submission_eligible && (!artifact.submission_status || artifact.submission_status === 'error')
    const overflow: OverflowItem[] = [
      ...(canMap ? [{ key: 'open', label: '查看产物', onSelect: () => void openArtifact(artifact) }] : []),
      { key: 'download', label: '下载产物', disabled: !!downloadId, onSelect: () => void downloadMapping(artifact.id) },
      ...(canExport ? [{ key: 'export', label: actionBusy === 'export:' + artifact.id ? '导出中…' : '导出入口规则', disabled: !!actionBusy, onSelect: () => void exportEntryRules(artifact) }] : []),
      ...(canSubmit ? [{ key: 'submit', label: actionBusy === artifact.id ? '提交中…' : '申请加入知识库', disabled: !!actionBusy, onSelect: () => void submitKnowledge(artifact) }] : []),
      { key: 'enum', label: '提取字段枚举值', onSelect: () => { const text = '提取 threat_type 的枚举值'; setDraft(text); draftRef.current = text } },
    ]
    return <LogClassificationCard key={identityKey} artifact={artifact} identityKey={identityKey}
      actions={<>
        {canMap
          ? <button className="button-primary" onClick={() => setMappingSource({ id: artifact.id, kind: 'classification', label: '日志分类结果' })} disabled={!!actionBusy}>标准字段映射</button>
          : <button className="button-primary" onClick={() => void openArtifact(artifact)}>查看产物</button>}
        <OverflowMenu label="更多操作" items={overflow} />
      </>}
      footnotes={<>
        {downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{downloadError.message}</p>}
        {exportError?.id === artifact.id && <p className="mapping-error" role="alert">{exportError.message}</p>}
        {artifact.submission_status && <p role="status">申请状态：{{ created: '待审核', pending_duplicate: '已有待审核申请', already_approved: '已批准', stale: '结果已过期', error: '提交失败' }[artifact.submission_status] || statusName[artifact.submission_status] || artifact.submission_status}{artifact.application_id ? '（申请编号 ' + artifact.application_id + '）' : ''}</p>}
        {identity?.role === 'user' && artifact.mapping_eligible && mappingForm({ id: artifact.id, kind: 'classification', label: '日志分类结果' })}
      </>} />
  }
  // #473 W4：填充入口仍走 onStartFill 契约；填充表单（BusinessOperations preset="fill"）迁入工作区承载。
  // 打开失败（草稿编辑守卫）不动状态；重复点击不切换隐藏——退出填充由表单「收起」承担；
  // results 页签内的三类视图（产物详情/字段变更/枚举附件）互斥，打开新视图时清掉竞争视图。
  const startFill = (fileId: string) => {
    if (!openResource('results')) return
    setFillFrom(fileId)
    setEnumViewFileId(fileId)
    setFieldChangesId(null)
  }
  const openEnumRules = (fileId: string) => {
    if (!openResource('results')) return
    setEnumViewFileId(fileId)
    setFieldChangesId(null)
  }
  const fillFormNode = conversation && fillFrom
    ? <div className="params-form-card" role="group" aria-label="填充值映射参数"><span className="params-form-tag">选择目标配置与字段后开始填充</span><BusinessOperations conversation={conversation} preset="fill" onDone={async () => { setFillFrom(null); if (activeId) await selectConversation(activeId) }} onCancel={() => setFillFrom(null)} /></div>
    : null
  // #473 W4：FileRow 的映射参数表单迁入结果工作区承接位（分类卡的 footnotes 表单是 #472 已批准形态，不动）。
  const fileMappingForm = mappingSource?.kind === 'file' ? mappingForm(mappingSource) : null
  // 会话内最新可用枚举附件标识：变化（新附件转正）触发工作区枚举视图重取，避免过期附件仍可填充。
  const enumGeneration = conversation?.files?.filter(file => file.role === 'enum_mapping' && file.active !== false && file.parse_status === 'succeeded').at(-1)?.id || ''
  const timelineActions: TimelineActions = {
    onOpenRun: id => { void openRun(id) },
    onParseLog: file => { void parseLog(file) },
    onFeatureField: (id, value) => setFeatureFields(current => ({ ...current, [id]: value })),
    featureFields,
    actionBusy,
    onMappingSource: source => { if (source.kind === 'file' && !openResource('results')) return; setMappingSource(source) },
    onOpenFieldChanges: runId => { if (openResource('results')) { setEnumViewFileId(null); setFieldChangesId(runId) } },
    onSuggestion: applySuggestion,
    onStartFill: startFill,
    onOpenEnumRules: openEnumRules,
    canOperate: identity?.role === 'user',
  }
  const paramPrompt = (() => {
    if (!conversation || identity?.role !== 'user') return null
    const lastReply = [...conversation.messages].reverse().find(message => message.actor === 'assistant')
    if (!lastReply?.run_id || dismissedParamRuns.includes(lastReply.run_id)) return null
    const run = conversation.runs.find(item => item.id === lastReply.run_id)
    if (!run || run.error_code !== 'data_source_fields_required' || !run.file_id) return null
    const label = conversation.files.find(file => file.id === run.file_id)?.name || '当前主数据'
    return { message: lastReply, run, source: { id: run.file_id, kind: 'file' as const, label } }
  })()
  const timelineRenderers = {
    mappingSummary,
    businessCard,
    classificationCard,
    paramsForm: (message: Message) => {
      if (!paramPrompt || paramPrompt.message.id !== message.id) return null
      return <div className="params-form-card" role="group" aria-label="补充标准字段映射参数">
        <span className="params-form-tag">需要你补充</span>
        <MappingForm source={paramPrompt.source} submitting={actionBusy === paramPrompt.source.id} onSubmit={fields => submitInlineMapping(paramPrompt.source, fields)} onCancel={() => setDismissedParamRuns(current => [...current, paramPrompt.run.id])} />
      </div>
    },
  }
  const latestRun = conversation?.runs.at(-1)
  const hintedRun = waitingRun || activeRun || (latestRun?.status === 'failed' ? latestRun : undefined)
  const hintState = hintedRun?.status === 'waiting_confirmation' ? 'waiting_confirmation' : hintedRun?.status === 'failed' ? 'failed' : hintedRun ? 'running' : null
  const pendingFieldChange = conversation?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
  const editGuardInResource = !!editGuard && resourceOpen && activeResource === 'mapping'
  // #478 W8：发送拦截链合并为 composer 上方单一就近提示条（形态 1），按拦截优先级至多呈现 1 条，
  // 清晰告知「为何未发出 / 为何受阻」与「下一步点什么」；需阻断选择后自动续发的场景走单一弹窗（形态 2）。
  const composerSendBlock = (() => {
    if (sendResolution) return null
    if (editingPending) {
      const reason = editGuard && !editGuardInResource ? editGuard : '消息暂不可发送：请先完成或取消当前字段修改。'
      return {
        kind: 'editing_pending' as const,
        reason,
        actionLabel: !resourceOpen && mappingArtifact ? '打开字段编辑' : undefined,
        onAction: !resourceOpen && mappingArtifact ? () => { openResource('mapping') } : undefined,
        onDismiss: editGuard && !editGuardInResource ? () => setEditGuard('') : undefined,
      }
    }
    if (identity?.role !== 'user') return null
    if (liveDrafts.length > 0) {
      const changedTotal = liveDrafts.reduce((sum, item) => sum + item.changed_count, 0)
      return {
        kind: 'draft' as const,
        reason: `当前有 ${changedTotal} 处未应用的映射草稿，发送新消息前需先应用或丢弃。`,
        actionLabel: '处理映射草稿',
        onAction: () => {
          const pendingText = draftRef.current.trim()
          if (pendingText && activeId) {
            setSendResolution({ kind: 'draft', id: activeId, content: pendingText, version: viewToken.current, drafts: liveDrafts })
            setResolutionError('')
          } else {
            const first = liveDrafts[0]
            if (setMappingId(first.base_artifact_id)) setMappingDraftId(first.id)
          }
        },
        onDismiss: undefined,
      }
    }
    if (fieldChangeBlock || pendingFieldChange) {
      const previewVisible = resourceOpen && activeResource === 'results' && !!fieldChange && (!pendingFieldChange || fieldChange.run_id === pendingFieldChange.run_id)
      return {
        kind: 'field_changes' as const,
        reason: fieldChangeBlock || '当前有待处理的字段变更，发送新消息前需先应用或取消。',
        actionLabel: pendingFieldChange && !previewVisible ? '打开变更预览' : undefined,
        onAction: pendingFieldChange && !previewVisible ? () => setFieldChangesId(pendingFieldChange.run_id) : undefined,
        onDismiss: fieldChangeBlock ? () => setFieldChangeBlock('') : undefined,
      }
    }
    if (waitingRun && activeId) {
      return {
        kind: 'confirmation' as const,
        reason: '当前有待确认的执行方案，发送新消息前需先确认或取消。',
        actionLabel: '去确认执行方案',
        onAction: () => {
          const pendingText = draftRef.current.trim()
          setSendResolution({ kind: 'confirmation', id: activeId, content: pendingText, version: viewToken.current, run: waitingRun, beforeSend: !!pendingText })
        },
        onDismiss: undefined,
      }
    }
    return null
  })()
  const openResult = (artifact: Artifact) => {
    void openArtifact(artifact)
  }
  if (identity?.role === 'admin') return <AdminConsole identity={identity} identities={identities} onSwitchIdentity={id => void switchIdentity(id)} theme={theme} onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
  if (identity?.role === 'developer' && developerDiagnostics) return <DeveloperConsole identity={identity} identities={identities} onSwitchIdentity={id => void switchIdentity(id)} onBack={() => setDeveloperDiagnostics(false)} theme={theme} onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
  return <div className="app">
    <button className="mobile-nav-toggle" onClick={() => setNavOpen(!navOpen)} aria-label="切换导航"><span aria-hidden="true">☰</span></button>
    <aside className={'sidebar ' + (navOpen ? 'sidebar-open' : '')}>
      <div className="brand"><span className="brand-mark">T</span><span>ToolWithAgent <small>V2 工作台</small></span></div>
      <button className="new-conversation" onClick={() => void createConversation()} disabled={busy}>＋ 新会话</button>
      <nav aria-label="会话导航"><button className={"nav-item " + (workspaceTab === 'conversation' || workspaceTab === 'trace' ? 'selected' : '')} onClick={() => changeWorkspaceTab('conversation')}>当前会话</button><details className="history-nav"><summary>历史记录</summary><button className="nav-item" onClick={() => changeWorkspaceTab('tasks')}>我的任务</button><button className="nav-item" onClick={() => changeWorkspaceTab('runs')}>我的执行</button></details>{identity?.role === 'developer' && <button className="nav-item" onClick={() => setDeveloperDiagnostics(true)}>Run 诊断</button>}</nav>
      <div className="recent-title">最近会话</div>
      <div className="recent-list">{conversations.length ? conversations.map(item => <button key={item.id} className={'recent-item ' + (item.id === activeId ? 'active' : '')} onClick={() => void selectConversation(item.id)}><span className="recent-name">{item.title || '未命名会话'}</span><span className="recent-meta"><span className="recent-time">{readableTime(item.updated_at)}</span>{item.latest_run_status && <StatusText status={item.latest_run_status} />}</span></button>) : <p className="sidebar-empty">新建会话开始工作</p>}</div>
      <div className="identity">
        <div className="identity-head">
          <span className="avatar">{identity?.display_name?.slice(0, 1) || '用'}</span>
          <span className="identity-name">{identity?.display_name || '加载中'}<small>{identity?.role || 'user'}</small></span>
        </div>
        {identities.length > 0 && <select aria-label="开发身份切换" value={identity?.id || ''} onChange={event => void switchIdentity(event.target.value)} disabled={busy}>{identities.map(item => <option key={item.id} value={item.id}>{item.display_name} ({item.role})</option>)}</select>}
      </div>
    </aside>
    <main className="workspace">
      <header className="workspace-header"><div className="workspace-title"><h1>{workspaceTab === 'tasks' ? '我的任务' : workspaceTab === 'runs' ? '我的执行' : conversation?.title || '工作台'}</h1>{conversation && !renaming && <button className="button-text rename-trigger" aria-label="重命名会话" onClick={() => { setTitleDraft(conversation.title); setRenaming(true) }}>✎ 重命名</button>}{renaming && conversation && <><input aria-label="会话名称" autoFocus className="rename-input" value={titleDraft} onChange={event => { setTitleDraft(event.target.value) }} onKeyDown={event => { if (event.key === 'Enter') void submitRename(); if (event.key === 'Escape') setRenaming(false) }} /><button className="button-text" onClick={() => void submitRename()}>保存</button><button className="button-text" onClick={() => setRenaming(false)}>取消</button></>}<p>{conversation ? '会话与执行状态' : '从一条消息或一个文件开始'}</p></div><div className="header-actions">{conversation && <button className="button-text" onClick={() => { setSelectedResultId(null); setEnumViewFileId(null); setFieldChangesId(null); openResource('results') }}>结果与产物</button>}{identity?.role === 'user' && activeId && <button className="button-text" onClick={requestClearBusiness} disabled={clearBusy || busy || loading}>{clearBusy ? '清空排队中…' : '清空业务数据（保留历史）'}</button>}{conversation && !resourceOpen && resourceTabs.length > 0 && <button className="button-secondary" onClick={() => { setResourceOpen(true); changeWorkspaceTab('conversation') }}>打开工作区</button>}<button className="icon-button" aria-label={theme === 'light' ? '切换深色主题' : '切换浅色主题'} title={theme === 'light' ? '切换深色主题' : '切换浅色主题'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? '深色主题' : '浅色主题'}</button></div></header>
      <div className="workspace-tabs" role="tablist" aria-label="工作区视图" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')]
        const index = tabs.indexOf(document.activeElement as HTMLButtonElement)
        if (index < 0) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
        tabs[next]?.click(); tabs[next]?.focus()
      }}>{([['conversation', '对话'], ['trace', '轨迹']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={workspaceTab === id} tabIndex={workspaceTab === id ? 0 : -1} onClick={() => changeWorkspaceTab(id)}>{label}</button>)}<span className="workspace-task-status">{(hintedRun || latestRun) && <StatusText status={(hintedRun || latestRun)!.status} />}{liveDrafts.length > 0 && <span>{liveDrafts.reduce((sum, item) => sum + item.changed_count, 0)} 处草稿修改</span>}</span></div>
      {error && <div role="alert" className="feedback error"><span>{error}</span><button onClick={() => { setError(''); void initialize() }}>重试</button></div>}
      {clearError && <div role="alert" className="feedback error">{clearError}</div>}
      <div className="conversation-layout" ref={layoutRef}>
      <div className="conversation-main">
      <div className={'conversation-content' + (workspaceTab === 'trace' ? ' trace-view' : '')} ref={contentRef} onScroll={onConversationScroll}>
        {(workspaceTab === 'tasks' || workspaceTab === 'runs') && <div className="workbench-pane"><UserHistory key={identity?.id + ':' + workspaceTab} kind={workspaceTab} onOpen={(conversationId, runId, messageId) => { void openHistory(conversationId, runId, messageId) }} /></div>}
        <div className="workbench-pane conversation-pane" hidden={workspaceTab !== 'conversation'}>{loading ? <div className="empty-state"><h2>正在加载工作台…</h2></div> : !conversation ? <div className="empty-state"><h2>从一句话或一个文件开始</h2><p>示例场景点击即发送；标了「示例数据」的场景会自动载入内置示例（日志 .log / 映射附件 .xlsx），无需准备文件。</p><button className="button-primary" onClick={() => fileInput.current?.click()}>上传文件</button><div className="empty-templates">{SCENE_TEMPLATES.map(template => <button key={template.title} type="button" className="empty-template" disabled={!!templateBusy || busy || uploading || loading} onClick={() => void runTemplate(template)}><strong>{template.title}</strong><span>{templateBusy === template.title ? '正在载入示例数据…' : template.hint}</span></button>)}</div></div> : <>
          <ConversationTimeline conversation={conversation} actions={timelineActions} renderers={timelineRenderers} liveEvents={liveEvents} connectionNotice={connectionNotice} onRefreshConnection={() => { if (activeId) void refreshActive(activeId).then(() => setConnectionNotice(null)).catch(() => setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' })) }} />
          {conversation.session_facts_error && <p className="mapping-error" role="alert">当前业务输入不可用，历史结果仍可查看。请重新加载或上传主数据。</p>}
          {identity?.role === 'user' && liveDrafts.length > 0 && <section className="activity-section"><h2>未应用的映射草稿</h2>{liveDrafts.map(item => <article className="result-card" key={item.id}><p>{item.changed_count} 处未应用修改{!item.base_current ? ' · 来源已过期' : ''}{item.status === 'applying' ? ' · 正在应用' : ''}</p><button className="button-secondary" onClick={() => { if (setMappingId(item.base_artifact_id)) setMappingDraftId(item.id) }}>恢复草稿</button></article>)}</section>}
        </>}</div>
        {conversation && visitedTabs.includes('trace') && <div className="workbench-pane" hidden={workspaceTab !== 'trace'}>{diagnosticRunId ? <RunDiagnostics key={diagnosticRunId} initialRunId={diagnosticRunId} userMode onClose={() => setDiagnosticRunId(null)} /> : <TrajectoryLedger key={identity?.id + ':' + activeId} conversation={conversation} onOpen={openResult} onDetails={setDiagnosticRunId} targetId={traceTarget?.id} targetToken={traceTarget?.token} onRetry={id => void retryRun(id)} onStop={requestStopRun} canOperate={identity?.role === 'user'} busy={!!actionBusy} />}</div>}
      </div>
      {newReplies && workspaceTab === 'conversation' && <div className="new-replies-bar"><button className="button-secondary" onClick={() => { setNewReplies(false); stickToBottom.current = true; requestAnimationFrame(() => scrollConversationToEnd('smooth')) }}>有新回复 · 点击查看</button></div>}
      <div className="composer-region" hidden={workspaceTab !== "conversation"}><TaskHintBar state={hintState} status={hintedRun?.status} title={hintedRun ? businessName(hintedRun.kind || '') : ''} description={latestProgress && hintedRun && latestProgress.runId === hintedRun.id ? (hintedRun.status === 'running' && latestProgress.summary.phase === 'completed' ? '正在整理并发布结果' : progressLabel(latestProgress.summary)) : undefined}>
        {hintedRun && <button className="button-text" onClick={() => void openRun(hintedRun.id)}>{hintState === 'failed' ? '查看失败原因' : '查看执行详情'}</button>}
        {activeRun && hintedRun?.id === activeRun.id && identity?.role === 'user' && <button className="button-text" onClick={() => requestStopRun(activeRun.id)} disabled={!!actionBusy}>停止</button>}
      </TaskHintBar>
        {composerSendBlock && <div className="inline-notice inline-notice-warning composer-inline-notice composer-send-block" role="status" data-send-block={composerSendBlock.kind}><span>{composerSendBlock.reason}</span><span className="inline-notice-actions">{composerSendBlock.actionLabel && composerSendBlock.onAction && <button type="button" className="button-text" onClick={composerSendBlock.onAction}>{composerSendBlock.actionLabel}</button>}{composerSendBlock.onDismiss && <button type="button" className="button-text" aria-label="关闭提示" onClick={composerSendBlock.onDismiss}>关闭</button>}</span></div>}
        {composerNotice && !composerSendBlock && <div className="inline-notice inline-notice-info composer-inline-notice" role="status"><span>{composerNotice.text}</span><span className="inline-notice-actions">{composerNotice.prompt && <button type="button" className="button-text" onClick={() => { setDraft(composerNotice.prompt!); draftRef.current = composerNotice.prompt!; setComposerNotice(null) }}>填入输入框</button>}<button type="button" className="button-text" aria-label="关闭提示" onClick={() => setComposerNotice(null)}>关闭</button></span></div>}
        {pendingFiles.length > 0 && <div className="upload-staging" aria-label="待上传文件">{pendingFiles.map((item, index) => <div className="upload-staging-row" key={item.file.name + ':' + index}><strong className="upload-staging-name">{item.file.name}</strong><label>用途<select aria-label={item.file.name + ' 用途'} value={item.role} onChange={event => setPendingFiles(current => current.map((entry, position) => position === index ? { ...entry, role: event.target.value as 'auto' | 'primary' | 'enum_mapping' } : entry))} disabled={busy || uploading || clearBusy || loading}><option value="auto">自动识别</option><option value="primary">日志或规则主数据</option><option value="enum_mapping">枚举映射附件</option></select></label><button type="button" className="button-text" aria-label={'移除 ' + item.file.name} onClick={() => setPendingFiles(current => current.filter((_, position) => position !== index))} disabled={busy || uploading || clearBusy}>移除</button></div>)}<div className="upload-staging-actions"><button className="button-secondary" onClick={() => void uploadPending()} disabled={busy || uploading || clearBusy || loading}>{busy || uploading ? '上传中…' : '上传 ' + pendingFiles.length + ' 份'}</button><button className="button-text" onClick={() => setPendingFiles([])} disabled={busy || uploading || clearBusy || loading}>清空待传</button><span className="composer-hint">用途自动识别（映射表归附件，其余归主数据），可逐份调整</span></div></div>}<div className="composer"><textarea aria-label="消息内容" placeholder="描述要处理的日志、字段或规则…" value={draft} onChange={event => { setDraft(event.target.value); draftRef.current = event.target.value }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }} rows={2} disabled={busy || clearBusy || loading || !!sendResolution} /><div className="composer-toolbar"><div><input ref={fileInput} type="file" multiple hidden aria-label="选择文件" onChange={event => stageFiles(event.target.files)} /><button className="attach-button" onClick={() => fileInput.current?.click()} disabled={busy || uploading || clearBusy || loading}>＋ 添加文件</button><span className="composer-hint">Enter 发送 · Shift+Enter 换行</span></div><button className="button-primary send-button" onClick={() => void send()} disabled={!draft.trim() || busy || uploading || clearBusy || loading || editingPending || !!sendResolution}>{busy ? '处理中…' : uploading ? '上传校验中…' : '发送'}</button></div></div>
      </div>
      </div>
      {resourceTabs.length > 0 && <>
        <div className="resource-divider" role="separator" aria-label="调整工作区宽度" aria-orientation="vertical" aria-valuemin={480} aria-valuemax={Math.max(480, (layoutRef.current?.clientWidth || 1200) - 360)} aria-valuenow={resourceWidth ?? Math.round((layoutRef.current?.clientWidth || 1200) * .55)} aria-valuetext={`工作区宽度 ${resourceWidth ?? Math.round((layoutRef.current?.clientWidth || 1200) * .55)} 像素`} tabIndex={resourceOpen && workspaceTab === 'conversation' ? 0 : -1} hidden={!resourceOpen || workspaceTab !== 'conversation'} onPointerDown={event => event.currentTarget.setPointerCapture?.(event.pointerId)} onPointerMove={event => { if (event.buttons !== 1 || !layoutRef.current) return; const width = layoutRef.current.getBoundingClientRect().right - event.clientX; setResourceWidth(Math.max(480, Math.min(width, layoutRef.current.clientWidth - 360))) }} onKeyDown={event => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); const width = resourceWidth ?? Math.round((layoutRef.current?.clientWidth || 1200) * .55); setResourceWidth(Math.max(480, Math.min(width + (event.key === 'ArrowLeft' ? 24 : -24), (layoutRef.current?.clientWidth || 1200) - 360))) }} />
        <aside className="resource-workspace" aria-label="资源工作区" hidden={!resourceOpen || workspaceTab !== 'conversation'} style={{ width: resourceWidth == null ? '55%' : resourceWidth }}>
          <header className="resource-header"><div role="tablist" aria-label="资源页签">{resourceTabs.map(tab => <div className="resource-tab" key={tab}><button role="tab" data-resource-tab={tab} aria-selected={activeResource === tab} tabIndex={activeResource === tab ? 0 : -1} onClick={() => selectResourceTab(tab)} onKeyDown={event => resourceTabKeyDown(event, tab)}>{tab === 'mapping' ? '字段映射' : '结果／产物'}</button><button aria-label={'关闭' + (tab === 'mapping' ? '字段映射' : '结果／产物') + '页签'} onClick={() => closeResource(tab)}>×</button></div>)}</div><button className="button-text" onClick={collapseResource}><span className="resource-desktop-label">收起工作区</span><span className="resource-mobile-label">返回对话</span></button></header>
          <div className="resource-pane" hidden={activeResource !== 'mapping'}>{editGuardInResource && <div className="inline-notice inline-notice-warning resource-inline-notice" role="status"><span>{editGuard}</span><span className="inline-notice-actions"><button type="button" className="button-text" aria-label="关闭提示" onClick={() => setEditGuard('')}>关闭</button></span></div>}{mappingArtifact && <MappingWorkspace key={identity?.id + ':' + activeId + ':' + mappingArtifact.id} artifact={mappingArtifact} onBack={collapseResource} onDownload={() => void downloadMapping(mappingArtifact.id)} downloading={downloadId === mappingArtifact.id} downloadError={downloadError?.id === mappingArtifact.id ? downloadError.message : ''} editable={identity?.role === 'user'} draftId={mappingDraftId || conversation?.drafts?.find(item => item.base_artifact_id === mappingArtifact.id && ['active', 'applying'].includes(item.status))?.id} onDraftChange={draftChanged} onPendingChange={pendingChanged} onApply={current => applyAndWait(current, viewToken.current)} onDiscard={current => discardDraft(current, viewToken.current)} />}</div>
          <div className="resource-pane" hidden={activeResource !== 'results'}>{fieldChange && !loading ? <FieldChangesWorkspace key={identity?.id + ':' + activeId + ':' + fieldChange.run_id} summary={fieldChange} editable={identity?.role === 'user'} onBack={() => { setFieldChangesId(null); collapseResource() }} onRefresh={async () => { setFieldChangeBlock(''); if (activeId) await refreshActive(activeId) }} onExecution={id => { void openRun(id) }} /> : enumViewFileId && conversation?.files.some(file => file.id === enumViewFileId && file.role === 'enum_mapping') ? <EnumAttachmentView key={identity?.id + ':' + activeId + ':' + enumViewFileId} fileId={enumViewFileId} canOperate={identity?.role === 'user'} generation={enumGeneration} fillForm={fillFrom === enumViewFileId ? fillFormNode ?? undefined : undefined} onFill={startFill} onBack={() => setEnumViewFileId(null)} /> : <section aria-label="结果与产物"><h2>结果与产物</h2>{fileMappingForm && <div className="mapping-form-slot" aria-label="文件映射参数">{fileMappingForm}</div>}<div className="resource-artifact-list">{conversation?.artifacts?.map(item => <button key={item.id} className={item.id === selectedResultId ? 'selected' : ''} onClick={() => void openArtifact(item)}>{businessName(item.kind)} · 版本 {item.version ?? '未记录'}{'current' in item && !item.current ? ' · 历史' : ''}</button>)}{!conversation?.artifacts?.length && <p>当前会话还没有已发布产物。</p>}</div>{selectedArtifact && <article className="resource-artifact-detail"><h3>{businessName(selectedArtifact.kind)} · 版本 {selectedArtifact.version ?? '未记录'}</h3><p>{selectedArtifact.status === 'corrupt' ? '产物不可用' : selectedArtifact.status === 'stale' || ('current' in selectedArtifact && !selectedArtifact.current) ? '历史结果' : selectedArtifact.status === 'published' ? '已发布' : '状态不可用'}</p><p>来源 Run：<button className="button-text" onClick={() => void openRun(selectedArtifact.run_id)}>{selectedArtifact.run_id}</button></p>{artifactLoading && <p role="status">正在加载结果…</p>}{artifactError && <p role="alert">{artifactError}<button className="button-text" onClick={() => void openArtifact(selectedArtifact)}>重试</button></p>}{artifactContent && <ArtifactValues artifact={selectedArtifact} content={artifactContent} />}<button className="button-secondary" onClick={() => void downloadMapping(selectedArtifact.id)} disabled={!!downloadId}>下载产物</button>{downloadError?.id === selectedArtifact.id && <p role="alert">{downloadError.message}</p>}</article>}</section>}</div>
        </aside>
      </>}
      </div>
    </main>
    {sendResolution && <MappingDialog
      title={sendResolution.kind === 'draft' ? '发送前处理映射草稿' : sendResolution.beforeSend ? '发送前处理执行方案' : '确认执行方案'}
      onClose={() => { if (sendResolution.kind === 'draft') returnToEditing(); else setSendResolution(null) }}>
      {sendResolution.kind === 'confirmation'
        ? <BusinessConfirmation key={identity?.id + ':' + activeId + ':' + sendResolution.run.id + (sendResolution.beforeSend ? ':send' : ':direct')} run={sendResolution.run} beforeSend={sendResolution.beforeSend} inDialog onBack={() => setSendResolution(null)} onResolved={async () => {
          const pending = sendResolution
          if (!isCurrent(pending.version, pending.id)) return
          await refreshActive(pending.id)
          if (!isCurrent(pending.version, pending.id)) return
          if (pending.beforeSend) await sendContent(pending.id, pending.content, pending.version)
          else setSendResolution(null)
        }} />
        : <><p>消息尚未发送。请处理{sendResolution.drafts.length > 1 ? '当前草稿，再逐个处理其余草稿' : '未应用的修改'}。</p>{sendResolution.drafts[0] && <p>{sendResolution.drafts[0].changed_count} 处修改{!sendResolution.drafts[0].base_current ? '，来源已过期，只能丢弃或返回查看' : ''}。</p>}{resolutionError && <p role="alert" className="mapping-error">{resolutionError}</p>}<div className="mapping-actions"><button className="button-text" data-dialog-cancel onClick={returnToEditing} disabled={busy}>返回编辑</button>{sendResolution.drafts.length ? <><button className="button-text" onClick={() => void resolveSend('apply')} disabled={busy || resolutionConflict || !sendResolution.drafts[0].base_current}>应用后发送</button><button className="button-text" onClick={() => void resolveSend('discard')} disabled={busy || resolutionConflict || sendResolution.drafts[0].status === 'applying'}>丢弃后发送</button></> : <button className="button-text" onClick={() => { const pending = sendResolution; setSendResolution(null); setBusy(true); void sendContent(pending.id, pending.content, pending.version).catch(caught => { if (isCurrent(pending.version, pending.id)) setError(caught instanceof Error ? caught.message : '消息发送失败。') }).finally(() => { if (isCurrent(pending.version, pending.id)) setBusy(false) }) }}>继续发送</button>}<button className="button-text" onClick={() => void reloadResolution()} disabled={busy}>重新加载草稿状态</button></div></>}
    </MappingDialog>}

    {confirmClear && <ConfirmDialog title="清空业务数据" message="清空当前业务数据将取消活动执行和待确认事项、丢弃未应用草稿。历史文件与结果仍可查看和下载，未发送文本会保留。确认清空？" confirmLabel="清空" onConfirm={() => { setConfirmClear(false); void clearBusiness() }} onCancel={() => setConfirmClear(false)} />}
    {confirmStop && <ConfirmDialog title="停止执行" message="确认停止这次执行？已完成的正式结果会保留。" confirmLabel="停止执行" onConfirm={() => { const runId = confirmStop; setConfirmStop(null); void stopRun(runId) }} onCancel={() => setConfirmStop(null)} />}
  </div>
}
