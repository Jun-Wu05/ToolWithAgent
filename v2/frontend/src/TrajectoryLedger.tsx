import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { api, type Artifact, type Conversation, type DiagnosticRun, type Run, type RunEvent } from './api'
import { businessName, phaseName, pipelineStageName, pipelineErrorName } from './BusinessWorkspace'
import { Icon, StatusText } from './VisualPrimitives'
import type { LiveProgressEvent } from './workbench/types'

type Entry = { key: string; run: Run; event?: RunEvent; at: string; title: string; summary: string; status: string }
type StepRow = { kind: 'single'; entry: Entry } | { kind: 'group'; entry: Entry; members: Entry[] }
type Block = { run: Run; steps: StepRow[] }
type Props = { conversation: Conversation; onOpen: (artifact: Artifact) => void; onDetails?: (id: string) => void; targetId?: string | null; targetToken?: number; onRetry?: (id: string) => void; onStop?: (id: string) => void; onGoConfirm?: (id: string) => void; canOperate?: boolean; busy?: boolean; liveEvents?: Record<string, LiveProgressEvent[]> }
// #522 O5：生命周期事件（store.py "run_" + status 动态拼接）并入执行结论行，不再单独占行。
const isLifecycle = (event: RunEvent) => event.event_type.startsWith('run_') && event.event_type !== 'run_progress'
// A+B 混合分区（#522）：失败/待确认/运行中（含排队、取消中）置顶且默认展开；成功/已取消折叠成一行。
const ATTENTION_STATUS = new Set(['failed', 'waiting_confirmation', 'running', 'queued', 'pending', 'cancelling'])
const time = (at?: string) => at && Number.isFinite(Date.parse(at)) ? new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
const eventName = (event: RunEvent) => {
  if (event.event_type === 'run_progress') {
    const done = event.summary?.progress_status === 'success'
    return ({ retrieval: done ? '检索完成' : '检索候选字段', model_call: done ? '模型调用完成' : '模型调用', validation: '验证映射', writeback: '写回结果', completed: '步骤完成' } as Record<string, string>)[event.summary?.phase || ''] || '步骤进展'
  }
  // 覆盖 "run_" + status 动态拼出的全部状态；未知类型兜底改中文，不再英文直出（#522）。
  return ({ run_queued: '已排队', run_started: '开始执行', run_running: '运行中', run_waiting_confirmation: '等待确认', run_cancelling: '正在取消', run_succeeded: '执行完成', run_failed: '执行失败', run_cancelled: '已取消' } as Record<string, string>)[event.event_type] || '事件记录'
}
// 缺失字段隐藏或「—」，不再兜底「未采集」（#522 O5：用户视图不出现该词）。
const eventSummary = (event: RunEvent) => {
  const summary = event.summary || {}
  const pieces = [pipelineStageName[summary.pipeline_stage || ''] || phaseName[summary.phase || ''], summary.phase === 'execution' && summary.operation ? businessName(summary.operation) : undefined].filter(Boolean)
  if (summary.current_batch && summary.total_batches) pieces.push(`批次 ${summary.current_batch}/${summary.total_batches}`)
  if (summary.error_code) pieces.push(pipelineErrorName[summary.error_code] || summary.error_code)
  return [...new Set(pieces)].join(' · ')
}
const runFinal = (run: Run) => ['succeeded', 'failed', 'cancelled'].includes(run.status) ? run.status : ''
// store 写 run_progress 时 status 硬编码 'running'；Run 已终态时历史事件由前端按终态回填，不改后端数据。
const eventStatus = (run: Run, event?: RunEvent) => {
  const progress = event?.summary?.progress_status
  if (progress === 'success') return 'succeeded'
  if (progress === 'failed') return 'failed'
  if (!event) return run.status
  return runFinal(run) || event.status
}
const stepTitle = (event: RunEvent) => {
  const summary = event.summary || {}
  return pipelineStageName[summary.pipeline_stage || ''] || phaseName[summary.phase || ''] || (summary.operation ? businessName(summary.operation) : '执行步骤')
}
const stepTitleOf = (entry: Entry) => entry.event ? stepTitle(entry.event) : entry.title
const scopeTypeName = (value?: string) => ({ run: '执行', step: '步骤' }[value || ''] || value || '—')
const makeEntry = (run: Run, event: RunEvent): Entry => ({ key: `${run.id}:${event.sequence}`, run, event, at: event.created_at || '', title: eventName(event), summary: eventSummary(event), status: eventStatus(run, event) })
const runAt = (run: Run) => run.queued_at || run.created_at || ''
const elapsed = (run: Run) => {
  if (!run.started_at || !run.finished_at) return ''
  const seconds = Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000)
  return seconds >= 0 ? seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒` : ''
}
// 直播分桶（useConversationStream 零 GET 进度流）并入已读明细：sequence 去重后重建，运行中步骤行实时更新（#522）。
const visibleEvents = (run: Run, events: RunEvent[], live?: LiveProgressEvent[]) => {
  const fetched = events.filter(event => !isLifecycle(event))
  if (!live?.length) return fetched
  const seen = new Set(fetched.map(event => event.sequence))
  const extra = live.filter(item => !seen.has(item.sequence)).map(item => ({ sequence: item.sequence, scope_type: 'step', scope_id: item.scopeId, event_type: 'run_progress', status: 'running', summary: item.summary, created_at: '' }) as RunEvent)
  return [...fetched, ...extra].sort((a, b) => a.sequence - b.sequence)
}
// 与 ConversationTimeline.dedupeStepLines 同键合并（scope_id + pipeline_stage）；少于 2 条不折叠。
const buildSteps = (run: Run, events: RunEvent[]): StepRow[] => {
  const rows: StepRow[] = []
  const pending = new Map<string, Entry[]>()
  for (const event of events) {
    if (event.event_type === 'run_progress' && event.scope_id) {
      const groupKey = event.scope_id + ':' + (event.summary?.pipeline_stage || '')
      const entry = makeEntry(run, event)
      const members = pending.get(groupKey)
      if (members) { members.push(entry); continue }
      const fresh: Entry[] = [entry]
      pending.set(groupKey, fresh)
      rows.push({ kind: 'group', entry: { ...entry, key: `${run.id}:g:${event.sequence}` }, members: fresh })
      continue
    }
    rows.push({ kind: 'single', entry: makeEntry(run, event) })
  }
  return rows
}
// 结论行：业务名 + 步骤数 + 真实耗时 + 失败原因（error_code 中文）；缺失项不显示（#522 O5/A 方案）。
const conclusionEntry = (block: Block): Entry => {
  const reason = block.run.error_code ? pipelineErrorName[block.run.error_code] || block.run.error_code : ''
  const pieces = [block.steps.length ? `${block.steps.length} 步` : '', elapsed(block.run), reason].filter(Boolean)
  return { key: `${block.run.id}:run`, run: block.run, at: runAt(block.run), title: businessName(block.run.kind || block.run.type || ''), summary: pieces.join(' · '), status: block.run.status }
}

export function TrajectoryLedger({ conversation, onOpen, onDetails, targetId, targetToken, onRetry, onStop, onGoConfirm, canOperate, busy, liveEvents }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [limit, setLimit] = useState(20)
  const [pinnedRunId, setPinnedRunId] = useState<string | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const requested = useRef(new Map<string, string>())
  const [details, setDetails] = useState<Record<string, Run>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const [openRuns, setOpenRuns] = useState<Record<string, boolean>>({})
  const [diagnostic, setDiagnostic] = useState<DiagnosticRun | null>(null)
  const [diagnosticError, setDiagnosticError] = useState('')
  const [diagnosticTarget, setDiagnosticTarget] = useState<string | null>(null)
  const [selectedCall, setSelectedCall] = useState<string | null>(null)
  const [callDetail, setCallDetail] = useState<DiagnosticRun['calls'][number] | null>(null)
  const [callTab, setCallTab] = useState<'summary' | 'request' | 'response'>('summary')
  const selectedRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // #529：详情栏宽度——null 走 CSS 比例默认（clamp(320px, 38%, 440px)），拖拽/方向键后覆写为 px。
  const [inspectorWidth, setInspectorWidth] = useState<number | null>(null)
  const columnsRef = useRef<HTMLDivElement>(null)
  const clampInspector = (width: number) => Math.min(440, Math.max(320, Math.round(width)))
  const startInspectorDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const rect = columnsRef.current?.getBoundingClientRect()
    if (!rect) return
    event.preventDefault()
    const move = (pointer: PointerEvent) => setInspectorWidth(clampInspector(rect.right - pointer.clientX))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  const nudgeInspector = (delta: number) => setInspectorWidth(width => {
    const measured = (columnsRef.current?.getBoundingClientRect().width || 0) * 0.38
    const base = width ?? (measured > 0 ? clampInspector(measured) : 380)
    return clampInspector(base + delta)
  })
  const runs = useMemo(() => [...conversation.runs].sort((a, b) => runAt(a).localeCompare(runAt(b)) || a.id.localeCompare(b.id)), [conversation.runs])
  const visibleRuns = useMemo(() => {
    const recent = runs.slice(-limit).reverse()
    const target = runs.find(run => run.id === (pinnedRunId || targetId))
    return target && !recent.includes(target) ? [...recent, target].sort((a, b) => runAt(b).localeCompare(runAt(a)) || b.id.localeCompare(a.id)) : recent
  }, [runs, limit, targetId, pinnedRunId])

  useEffect(() => { requested.current.clear(); setDetails({}); setErrors({}); setSelected(null); setOpenGroups({}); setOpenRuns({}); setPinnedRunId(null); setLimit(20) }, [conversation.id])
  useEffect(() => {
    if (!visibleRuns.length) return
    let alive = true
    const missing = visibleRuns.filter(run => requested.current.get(run.id) !== (run.updated_at || run.status))
    if (!missing.length) return
    missing.forEach(run => requested.current.set(run.id, run.updated_at || run.status))
    // Four readers keep long histories responsive without flooding the API.
    let next = 0
    const worker = async () => {
      while (alive && next < missing.length) {
        const run = missing[next++]
        try { const value = await api.run(run.id); if (alive) setDetails(old => ({ ...old, [run.id]: value })) }
        catch (error) { if (alive) setErrors(old => ({ ...old, [run.id]: error instanceof Error ? error.message : '事件读取失败' })) }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, missing.length) }, worker))
    return () => { alive = false }
  }, [visibleRuns, retryToken])

  useEffect(() => {
    if (!targetId) return
    setQuery(''); setStatus(''); setSelected(`${targetId}:run`)
    setOpenRuns(old => old[targetId] === undefined ? { ...old, [targetId]: true } : old)
  }, [targetId, targetToken])
  useEffect(() => { setSelectedCall(null); setCallDetail(null); setCallTab('summary') }, [selected])
  const selectedRunId = selected?.split(':')[0]
  useEffect(() => { setDiagnostic(null); setDiagnosticError(''); setSelectedCall(null); setCallDetail(null); setDiagnosticTarget(null) }, [selectedRunId])
  useEffect(() => {
    if (!diagnosticTarget) return
    let alive = true
    api.userDiagnosticRun(diagnosticTarget).then(value => { if (alive) setDiagnostic(value) }).catch(error => { if (alive) setDiagnosticError(error instanceof Error ? error.message : '诊断读取失败') })
    return () => { alive = false }
  }, [diagnosticTarget])
  useEffect(() => {
    if (!selectedRunId || !selectedCall || callTab === 'summary') return
    let alive = true
    setCallDetail(null)
    api.userDiagnosticCall(selectedRunId, selectedCall).then(value => { if (alive) setCallDetail(value) }).catch(() => { if (alive) setCallDetail(null) })
    return () => { alive = false }
  }, [selectedRunId, selectedCall, callTab])

  const blocks = useMemo(() => visibleRuns.map(run => ({ run, steps: buildSteps(run, visibleEvents(run, details[run.id]?.events || [], liveEvents?.[run.id])) })), [visibleRuns, details, liveEvents])
  const attention = blocks.filter(block => ATTENTION_STATUS.has(block.run.status))
  const folded = blocks.filter(block => !ATTENTION_STATUS.has(block.run.status))
  const ordered = useMemo(() => [...attention, ...folded], [attention, folded])
  const entries = useMemo(() => ordered.flatMap(block => [conclusionEntry(block), ...block.steps.flatMap(row => row.kind === 'group' ? row.members : [row.entry])]), [ordered])
  useEffect(() => {
    const row = selectedRef.current, list = listRef.current
    if (!row || !list) return
    const item = row.getBoundingClientRect(), viewport = list.getBoundingClientRect()
    if (item.top < viewport.top || item.bottom > viewport.bottom) {
      list.scrollTop += item.top - viewport.top - (viewport.height - item.height) / 2
    }
  }, [selected, entries.length])
  const search = query.trim().toLocaleLowerCase()
  const filtering = !!(search || status)
  const entryMatches = (entry: Entry) => (!status || entry.status === status) && (!search || `${entry.title} ${entry.summary} ${entry.run.id} ${entry.event?.scope_id || ''}`.toLocaleLowerCase().includes(search))
  const filteredBlocks = ordered.flatMap((block): Block[] => {
    const steps = block.steps.flatMap((row): StepRow[] => {
      if (row.kind === 'single') return entryMatches(row.entry) ? [row] : []
      const members = row.members.filter(entry => entryMatches(entry))
      return members.length ? [{ kind: 'group', entry: row.entry, members }] : []
    })
    return entryMatches(conclusionEntry(block)) || steps.length ? [{ run: block.run, steps }] : []
  })
  const runOpen = (block: Block) => filtering ? true : ATTENTION_STATUS.has(block.run.status) ? openRuns[block.run.id] !== false : openRuns[block.run.id] === true
  const renderStepEntry = (entry: Entry) => <button type="button" aria-label={`查看事件 ${entry.title}`} ref={entry.key === selected ? selectedRef : undefined} className={'trajectory-entry trajectory-event' + (selected === entry.key ? ' selected' : '')} aria-current={selected === entry.key ? 'true' : undefined} onClick={() => setSelected(entry.key)}><time>{time(entry.at) || '—'}</time><span className="trajectory-rail" aria-hidden="true" /><span className="trajectory-copy"><strong>{entry.title}</strong><span>{entry.summary}</span></span><StatusText status={entry.status} /></button>
  const chosen = entries.find(entry => entry.key === selected)
  const artifactList = (conversation.artifacts || []).filter(item => item.run_id === selectedRunId)
  const messageById = new Map(conversation.messages.map(message => [message.id, message]))
  const firstTime = runs.length ? Date.parse(runAt(runs[0])) : NaN
  const min = Number.isFinite(firstTime) ? firstTime : 0
  const max = Math.max(...runs.map(run => Date.parse(run.finished_at || run.started_at || runAt(run))).filter(Number.isFinite), min + 1000)
  const span = max - min || 1000
  return <section className="trajectory" aria-label="执行轨迹" onKeyDown={event => { if (event.key === 'Escape' && selected) { setSelected(null); event.stopPropagation() } }}>
    {conversation.files.length > 0 && <div className="trajectory-inputs">输入文件 · <ul>{conversation.files.map(file => <li key={file.id}><span>{file.name}</span>{file.active === false && <small> · 历史输入</small>}</li>)}</ul></div>}
    <header className="trajectory-heading"><div><h2>执行轨迹</h2><p>{runs.length} 次执行 · {ordered.reduce((count, block) => count + block.steps.length, 0)} 条步骤{visibleRuns.length < runs.length && ' · 继续载入可查看更早记录'}</p></div><div className="trajectory-tools"><input aria-label="搜索轨迹" placeholder="搜索步骤或状态" value={query} onChange={event => setQuery(event.target.value)} /><select aria-label="筛选轨迹状态" value={status} onChange={event => setStatus(event.target.value)}><option value="">全部状态</option><option value="failed">失败</option><option value="waiting_confirmation">待确认</option><option value="running">运行中</option><option value="succeeded">完成</option></select></div></header>
    <nav className="trajectory-timeband" aria-label="运行时间导航"><div className="trajectory-timeband-label"><span>{time(runs[0] && runAt(runs[0]))}</span><div className="trajectory-timeband-legend" aria-label="时间条颜色图例"><span><span className="legend-swatch legend-done" aria-hidden="true" />已完成</span><span><span className="legend-swatch legend-live" aria-hidden="true" />进行中</span><span><span className="legend-swatch legend-failed" aria-hidden="true" />失败</span></div><span>{time(runs.at(-1)?.finished_at || (runs.at(-1) && runAt(runs.at(-1)!)))}</span></div><div className="trajectory-timeband-track">{runs.map(run => { const start = Date.parse(runAt(run)); const finish = Date.parse(run.finished_at || run.started_at || runAt(run)); const left = Number.isFinite(start) ? Math.max(0, (start - min) / span * 100) : 0; const width = Number.isFinite(start) && Number.isFinite(finish) ? Math.max(0.7, (finish - start) / span * 100) : 0.7; return <button key={run.id} style={{ left: `${left}%`, width: `${width}%` }} className={'trajectory-time-mark ' + run.status} aria-label={`定位 ${businessName(run.kind || run.type || '')} ${time(runAt(run))}`} title={`${time(runAt(run))} ${businessName(run.kind || run.type || '')}`} onClick={() => { setQuery(''); setStatus(''); setPinnedRunId(run.id); setOpenRuns(old => ({ ...old, [run.id]: true })); setSelected(`${run.id}:run`) }} /> })}</div></nav>
    <div ref={columnsRef} className={'trajectory-columns' + (chosen ? ' has-inspector' : '')} style={inspectorWidth != null ? ({ '--trajectory-inspector-width': `${inspectorWidth}px` } as CSSProperties) : undefined}><div ref={listRef} className="trajectory-list" role="list" aria-label="事件账本">{filteredBlocks.map((block, index) => { const prior = filteredBlocks[index - 1]; const showGroup = block.run.message_id && (prior?.run.message_id !== block.run.message_id); const message = block.run.message_id ? messageById.get(block.run.message_id) : undefined; const conclusion = conclusionEntry(block); const open = runOpen(block); return <div role="listitem" key={block.run.id}>{!filtering && index === 0 && attention.length > 0 && <div className="trajectory-section" aria-hidden="true">进行中 / 需处理</div>}{!filtering && index === attention.length && folded.length > 0 && <div className="trajectory-section" aria-hidden="true">已完成</div>}{showGroup && <div className="trajectory-group"><span>用户输入</span><strong>{message?.content || '—'}</strong></div>}<div className="trajectory-run-row"><button type="button" aria-label={`查看执行 ${conclusion.title}`} ref={conclusion.key === selected ? selectedRef : undefined} className={'trajectory-entry trajectory-run' + (selected === conclusion.key ? ' selected' : '')} aria-current={selected === conclusion.key ? 'true' : undefined} onClick={() => setSelected(conclusion.key)}>{conclusion.at && <time>{time(conclusion.at)}</time>}<span className="trajectory-rail" aria-hidden="true" /><span className="trajectory-copy"><strong>{conclusion.title}</strong><span>{conclusion.summary}</span></span><StatusText status={conclusion.status} /></button><span className="trajectory-run-extra">{block.steps.length > 0 && <button type="button" className="trajectory-run-toggle" aria-expanded={open} aria-label={`${conclusion.title} ${open ? '折叠步骤' : '展开步骤'}`} onClick={() => setOpenRuns(old => ({ ...old, [block.run.id]: !open }))}><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></button>}{canOperate && block.run.status === 'waiting_confirmation' && onGoConfirm && <button type="button" className="button-secondary trajectory-action" onClick={() => onGoConfirm(block.run.id)}>去确认</button>}{canOperate && ['queued', 'running', 'cancelling'].includes(block.run.status) && <button type="button" className="button-secondary trajectory-action" disabled={busy} onClick={() => onStop?.(block.run.id)}>停止</button>}{canOperate && block.run.status === 'failed' && <button type="button" className="button-secondary trajectory-action" disabled={busy} onClick={() => onRetry?.(block.run.id)}>重新执行</button>}</span></div>{open && block.steps.length > 0 && <div className="trajectory-step-members">{block.steps.map(row => { if (row.kind === 'single') return renderStepEntry(row.entry); const grouped = row.members.length > 1; const latest = row.members[row.members.length - 1]; const groupOpen = grouped && (filtering || !!openGroups[row.entry.key]); return grouped && latest ? <div key={row.entry.key}>{<button type="button" aria-expanded={groupOpen} className={'trajectory-entry trajectory-event trajectory-step-group' + (groupOpen ? ' open' : '')} onClick={() => setOpenGroups(old => ({ ...old, [row.entry.key]: !old[row.entry.key] }))}><time>{time(latest.at) || '—'}</time><span className="trajectory-rail" aria-hidden="true" /><span className="trajectory-copy"><strong>{stepTitleOf(latest)}</strong><span>{businessName(latest.event?.summary?.operation || '')} · {row.members.length} 条事件</span></span><span className="trajectory-group-toggle"><Icon name={groupOpen ? 'chevron-down' : 'chevron-right'} size={12} /><StatusText status={latest.status} /></span></button>}{groupOpen && <div className="trajectory-step-members">{row.members.map(member => renderStepEntry(member))}</div>}</div> : renderStepEntry(row.members[0]) })}</div>}{errors[block.run.id] && <button className="trajectory-load-error" onClick={() => { requested.current.delete(block.run.id); setErrors(old => { const next = { ...old }; delete next[block.run.id]; return next }); setRetryToken(value => value + 1) }}>事件读取失败：{errors[block.run.id]} · 重试</button>}{!details[block.run.id] && !errors[block.run.id] && !liveEvents?.[block.run.id]?.length && <div className="trajectory-loading" role="status">正在读取已记录事件…</div>}</div> })}{!filteredBlocks.length && <p className="workspace-empty">没有符合条件的事件。</p>}{visibleRuns.length < runs.length && <button className="trajectory-more button-secondary" onClick={() => setLimit(limit + 20)}>载入更多执行</button>}</div>
    {chosen && <button type="button" className="trajectory-inspector-handle" role="separator" aria-orientation="vertical" aria-label="调整详情栏宽度" aria-valuemin={320} aria-valuemax={440} aria-valuenow={inspectorWidth ?? undefined} title="拖拽调整详情栏宽度，方向键微调" onPointerDown={startInspectorDrag} onKeyDown={event => { if (event.key === 'ArrowLeft') { event.preventDefault(); nudgeInspector(-16) } else if (event.key === 'ArrowRight') { event.preventDefault(); nudgeInspector(16) } }} />}
    {chosen && <aside className="trajectory-inspector" aria-label="选中事件详情"><header><div><small>{chosen.event ? `事件 ${chosen.event.sequence}` : '执行'}</small><h3>{chosen.title}</h3></div><button className="button-text" aria-label="关闭事件详情" onClick={() => setSelected(null)}>关闭</button></header><dl><dt>状态</dt><dd><StatusText status={chosen.status} /></dd><dt>时间</dt><dd>{time(chosen.at) || '—'}</dd><dt>Run</dt><dd><code>{chosen.run.id}</code></dd>{chosen.event && <><dt>层级</dt><dd>{scopeTypeName(chosen.event.scope_type)}</dd><dt>步骤</dt><dd><code>{chosen.event.scope_id || '—'}</code></dd></>}</dl><section><h4>记录摘要</h4><p>{chosen.summary || '—'}</p>{chosen.run.error_code && <p className="trajectory-error">{pipelineErrorName[chosen.run.error_code] || chosen.run.error_code}：{chosen.run.error_message || '—'}</p>}</section>{artifactList.length > 0 && <section><h4>关联产物</h4>{artifactList.map(item => <button className="button-text" key={item.id} onClick={() => onOpen(item)}>{businessName(item.kind)} · {item.id.slice(-8)}</button>)}</section>}{!diagnostic && <section><button className="button-secondary" onClick={() => setDiagnosticTarget(chosen.run.id)} disabled={!!diagnosticTarget}>查看模型调用</button>{diagnosticTarget && !diagnosticError && <p role="status">正在读取调用元数据…</p>}</section>}{diagnosticError && <p role="alert">{diagnosticError}</p>}{diagnostic && <section><h4>模型调用 · {diagnostic.calls.length}</h4>{diagnostic.calls.filter(call => !chosen.event || call.scope_id === chosen.event.scope_id).map(call => <button key={call.id} className="trajectory-call" onClick={() => { setSelectedCall(call.id); setCallTab('summary') }} aria-pressed={selectedCall === call.id}><strong>{call.operation || call.model || '调用'}</strong><small>{call.model} · {call.duration_ms == null ? '—' : `${call.duration_ms} ms`}</small></button>)}{chosen.event && !diagnostic.calls.some(call => call.scope_id === chosen.event?.scope_id) && <p className="trajectory-uncollected">此步骤暂无调用记录</p>}</section>}{selectedCall && diagnostic && <section><div className="trajectory-call-tabs" role="tablist" aria-label="调用内容">{(['summary', 'request', 'response'] as const).map(tab => <button key={tab} role="tab" aria-selected={callTab === tab} onClick={() => setCallTab(tab)}>{({ summary: '概览', request: '参数', response: '结果' })[tab]}</button>)}</div>{callTab === 'summary' ? <p>{diagnostic.calls.find(call => call.id === selectedCall)?.operation || '调用元数据'}</p> : <pre>{callDetail ? (callTab === 'request' ? callDetail.request : callDetail.response) || '未采集或无权限' : '正在按权限读取…'}</pre>}</section>}<footer><button className="button-secondary" aria-label="查看详细日志与模型调用" onClick={() => onDetails?.(chosen.run.id)}>完整诊断</button>{canOperate && chosen.run.status === 'waiting_confirmation' && onGoConfirm && <button className="button-secondary" onClick={() => onGoConfirm(chosen.run.id)}>去确认</button>}{canOperate && ['failed', 'cancelled'].includes(chosen.run.status) && <button className="button-secondary" disabled={busy} onClick={() => onRetry?.(chosen.run.id)}>重新执行</button>}{canOperate && ['queued', 'running', 'waiting_confirmation', 'cancelling'].includes(chosen.run.status) && <button className="button-secondary" disabled={busy} onClick={() => onStop?.(chosen.run.id)}>停止执行</button>}</footer></aside>}</div>
  </section>
}
