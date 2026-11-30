import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

export type PanelState = null | { type: 'execution' | 'artifact' | 'task'; id: string }
type Tone = 'info' | 'success' | 'warning' | 'danger' | 'faint' | 'neutral'
const statuses: Record<string, { label: string; tone: Tone }> = {
  queued: { label: '排队中', tone: 'faint' }, pending: { label: '排队中', tone: 'faint' },
  running: { label: '运行中', tone: 'info' }, cancelling: { label: '取消中', tone: 'info' },
  waiting_confirmation: { label: '等待确认', tone: 'warning' },
  succeeded: { label: '已完成', tone: 'success' }, completed: { label: '已完成', tone: 'success' },
  failed: { label: '失败', tone: 'danger' }, cancelled: { label: '已取消', tone: 'neutral' },
  matched: { label: '已匹配', tone: 'success' }, unmatched: { label: '未匹配', tone: 'warning' },
  parse_error: { label: '解析失败', tone: 'danger' },
  ready: { label: '待应用', tone: 'warning' }, applying: { label: '应用中', tone: 'info' },
  applied: { label: '已应用', tone: 'success' }, undone: { label: '已撤销', tone: 'neutral' },
  selected: { label: '已选择', tone: 'info' }, not_selected: { label: '未选择', tone: 'neutral' },
  not_applied_by_user: { label: '未应用', tone: 'neutral' },
}
const statusInfo = (status: string) => Object.hasOwn(statuses, status) ? statuses[status] : { label: '未知状态', tone: 'neutral' as const }

export function StatusDot({ status }: { status: string }) {
  return <span className={'status-dot tone-' + statusInfo(status).tone} aria-hidden="true" />
}

export function StatusText({ status, label, className = '' }: { status: string; label?: string; className?: string }) {
  return <span className={'status-text tone-' + statusInfo(status).tone + ' ' + className}><StatusDot status={status} /><span>{label || statusInfo(status).label}</span></span>
}

export function TaskHintBar({ state, status, title, description, children }: {
  state: 'running' | 'waiting_confirmation' | 'failed' | null
  status?: string; title: string; description?: string; children?: ReactNode
}) {
  if (!state) return null
  return <section className={'task-hint-bar hint-' + state} aria-label="当前任务提示" role="status">
    <StatusText status={status || state} /><strong>{title}</strong>{description && <span className="task-hint-description">{description}</span>}
    {children && <div className="task-hint-actions">{children}</div>}
  </section>
}

/** 统一结果卡外壳（#472 C2）：标题/摘要/预览/操作区四段一体；标题统一为卡片内唯一 h3，不再混用 strong/h4。 */
export function ResultCard({ id, className = '', label, title, meta, actions, children }: {
  id?: string; className?: string; label?: string; title: ReactNode; meta?: ReactNode
  actions?: ReactNode; children?: ReactNode
}) {
  return <article className={'result-card' + (className ? ' ' + className : '')} id={id} aria-label={label}>
    <div className="result-card-head"><h3 className="result-card-title">{title}</h3>{meta != null && <div className="result-card-meta">{meta}</div>}</div>
    {children}
    {actions != null && <div className="result-card-actions">{actions}</div>}
  </article>
}

export type OverflowItem = { key: string; label: string; onSelect: () => void; disabled?: boolean }

/** 「···」次级操作区（#472 J3）：低频动作收进溢出菜单，每张结果卡的操作区至多一个主操作。
 *  键盘支持：Esc 关闭并归还焦点到触发钮；菜单内 ↑/↓/Home/End 在可用项间移动焦点。 */
export function OverflowMenu({ items, label = '更多操作' }: { items: OverflowItem[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const close = (refocus = false) => { setOpen(false); if (refocus) toggle.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) close() }
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(true) } }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', keyboard)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', keyboard) }
  }, [open])
  if (!items.length) return null
  const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = [...(root.current?.querySelectorAll<HTMLButtonElement>('.overflow-item') || [])].filter(item => !item.disabled)
    if (!enabled.length) return
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement)
    let next: number
    if (event.key === 'ArrowDown') next = index < 0 || index === enabled.length - 1 ? 0 : index + 1
    else if (event.key === 'ArrowUp') next = index <= 0 ? enabled.length - 1 : index - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = enabled.length - 1
    else return
    event.preventDefault()
    enabled[next]?.focus()
  }
  return <div className="overflow-menu" ref={root}>
    <button ref={toggle} type="button" className="button-secondary overflow-toggle" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>···</button>
    {open && <div className="overflow-list" role="menu" aria-label={label} onKeyDown={moveFocus}>
      {items.map(item => <button key={item.key} type="button" role="menuitem" className="overflow-item" disabled={item.disabled} onClick={() => { close(true); item.onSelect() }}>{item.label}</button>)}
    </div>}
  </div>
}

export function fmtMs(value?: number | null) {
  if (value == null || !Number.isFinite(value) || value < 0) return '—'
  if (value < 1000) return Math.round(value) + ' ms'
  if (value < 60000) return (value / 1000).toFixed(1) + ' 秒'
  return Math.floor(value / 60000) + ' 分 ' + Math.floor(value / 1000) % 60 + ' 秒'
}

export function fmtTokens(value?: number | null) {
  if (value == null || !Number.isFinite(value) || value < 0) return '—'
  return value >= 1000 ? (value / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(value))
}

export function ToolCallBlock({ name, status, input, output, durationMs, tokens }: {
  name: string; status: string; input: string; output: string; durationMs?: number | null; tokens?: number | null
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <section className="tool-call-block">
    <button type="button" className="tool-call-summary focus-ring" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <span aria-hidden="true">{open ? '▾' : '▸'}</span><StatusText status={status} /><code>{name}</code>
      <span className="num tool-call-metrics">{fmtMs(durationMs)}{tokens != null && <> · {fmtTokens(tokens)} Token</>}</span>
    </button>
    <div id={id} className="tool-call-content" hidden={!open}>{open && <><h4>输入</h4><pre>{input}</pre><h4>输出</h4><pre>{output}</pre></>}</div>
  </section>
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(() => {
    const version = ++generation.current
    setNotice(''); setBusy(false)
    return () => { generation.current = version + 1 }
  }, [text])
  const copy = async () => {
    const version = generation.current
    setBusy(true); setNotice('')
    try {
      await navigator.clipboard.writeText(text)
      if (version === generation.current) setNotice('已复制')
    } catch {
      if (version === generation.current) setNotice('复制失败，请展开内容手动复制。')
    } finally { if (version === generation.current) setBusy(false) }
  }
  return <span className="copy-action"><button type="button" className="button-text" disabled={busy} onClick={() => void copy()}>{label}</button><span role="status">{notice}</span></span>
}

type ContextTab = { id: string; label: string; content: ReactNode }
export function ContextPanel({ panel, title, onClose, tabs, durationMs, tokens }: {
  panel: PanelState; title: string; onClose: () => void; tabs: readonly ContextTab[]; durationMs?: number; tokens?: number
}) {
  const [selected, setSelected] = useState(tabs[0]?.id || '')
  const [overlay, setOverlay] = useState(() => window.matchMedia?.('(max-width: 1399px)').matches ?? false)
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 1399px)')
    if (!media) return
    const update = () => setOverlay(media.matches)
    update(); media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const closeButton = useRef<HTMLButtonElement>(null)
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const panelKey = panel ? panel.type + ':' + panel.id : ''
  useEffect(() => {
    if (!panelKey) return
    const previous = document.activeElement as HTMLElement | null
    const element = closeButton.current?.closest('aside')
    closeButton.current?.focus()
    return () => {
      const active = document.activeElement
      if (previous?.isConnected && (active === document.body || element?.contains(active))) previous.focus()
    }
  }, [panelKey, overlay])
  if (!panel) return null
  const label = panel.type === 'task' ? '任务上下文' : panel.type === 'execution' ? '执行详情' : '产物详情'
  const current = tabs.find(tab => tab.id === selected)?.id || tabs[0]?.id
  return <>{overlay && <button type="button" className="context-mask" aria-label={'收起' + label} tabIndex={-1} onClick={onClose} />}
  <aside className={'context-panel' + (panel.type === 'task' ? ' task-context-panel' : '')} aria-label={label} role={overlay ? 'dialog' : undefined} aria-modal={overlay || undefined} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
    if (overlay && event.key === 'Tab') {
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,a[href],[tabindex="0"]')].filter(element => {
        const collapsed = element.closest('details:not([open])')
        return element.tabIndex >= 0 && !element.closest('[hidden]') && (!collapsed || collapsed.querySelector('summary')?.contains(element))
      })
      const first = controls[0], last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  }}>
    <header><div><h2>{title}</h2>{(durationMs != null || tokens != null) && <small className="num">{fmtMs(durationMs)} · {fmtTokens(tokens)} Token</small>}</div><button type="button" ref={closeButton} className="icon-button" aria-label={'关闭' + label} onClick={onClose}>关闭</button></header>
    <div className="context-tabs" role="tablist" aria-label={label + '分类'}>{tabs.map((tab, index) => <button type="button" key={tab.id} ref={element => { tabButtons.current[index] = element }} className="focus-ring" role="tab" id={id + '-tab-' + index} aria-selected={current === tab.id} aria-controls={id + '-pane-' + index} tabIndex={current === tab.id ? 0 : -1} onClick={() => setSelected(tab.id)} onKeyDown={event => {
      let next = index
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
      else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = tabs.length - 1
      else return
      event.preventDefault(); setSelected(tabs[next].id); tabButtons.current[next]?.focus()
    }}>{tab.label}</button>)}</div>
    <div className="context-content">{tabs.map((tab, index) => <section key={tab.id} id={id + '-pane-' + index} role="tabpanel" aria-labelledby={id + '-tab-' + index} hidden={current !== tab.id}>{tab.content}</section>)}</div>
  </aside></>
}
