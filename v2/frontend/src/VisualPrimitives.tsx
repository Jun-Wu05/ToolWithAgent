import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type IconName =
  | 'menu'
  | 'plus'
  | 'edit'
  | 'file'
  | 'file-text'
  | 'table'
  | 'chevron-right'
  | 'chevron-down'
  | 'more'
  | 'close'
  | 'alert'
  | 'sun'
  | 'moon'
  | 'trash'
  | 'tasks'
  | 'runs'
  | 'folder'
  | 'arrow-up'
  | 'stop'

export const ICON_NAMES: readonly IconName[] = [
  'menu',
  'plus',
  'edit',
  'file',
  'file-text',
  'table',
  'chevron-right',
  'chevron-down',
  'more',
  'close',
  'alert',
  'sun',
  'moon',
  'trash',
  'tasks',
  'runs',
  'folder',
  'arrow-up',
  'stop',
] as const

/** 自绘内联 SVG 图标集（#479 W9）：不引第三方图标库，全部 16×16 栅格对齐、继承 currentColor，适配明暗主题。 */
export function Icon({ name, size = 14, className = '' }: { name: IconName; size?: number; className?: string }) {
  const classes = className ? 'ui-icon ' + className : 'ui-icon'
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: classes,
    'aria-hidden': true as const,
    'data-icon': name,
  }
  switch (name) {
    case 'menu':
      return <svg {...common}><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
    case 'plus':
      return <svg {...common}><path d="M8 3v10M3 8h10" /></svg>
    case 'edit':
      return <svg {...common}><path d="M11.3 2.7a1.5 1.5 0 0 1 2.1 2.1L5.8 12.4 2.5 13.5l1.1-3.3 7.7-7.5Z" /></svg>
    case 'file':
      return <svg {...common}><path d="M4 2h5.2L12.5 5.3V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" /><path d="M9 2v3.5h3.5M5.5 8.5h5M5.5 11h3.5" /></svg>
    case 'file-text':
      return <svg {...common}><path d="M3.5 2.5h9a.8.8 0 0 1 .8.8v9.4a.8.8 0 0 1-.8.8h-9a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8Z" /><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h5M5.5 13h3.5" /></svg>
    case 'table':
      return <svg {...common}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M2.5 6.5h11M6.75 6.5V13M10.25 6.5V13" /></svg>
    case 'chevron-right':
      return <svg {...common}><path d="M6 3.5 10.5 8 6 12.5" /></svg>
    case 'chevron-down':
      return <svg {...common}><path d="M3.5 6 8 10.5 12.5 6" /></svg>
    case 'more':
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <circle cx="3.5" cy="8" r="1.35" />
          <circle cx="8" cy="8" r="1.35" />
          <circle cx="12.5" cy="8" r="1.35" />
        </svg>
      )
    case 'close':
      return <svg {...common}><path d="M4 4l8 8M12 4l-8 8" /></svg>
    case 'alert':
      return <svg {...common}><path d="M8 2.3 14 13H2L8 2.3Z" /><path d="M8 6.4v3.2" /><circle cx="8" cy="11.4" r="0.6" fill="currentColor" stroke="none" /></svg>
    case 'sun':
      return <svg {...common}><circle cx="8" cy="8" r="2.8" /><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" /></svg>
    case 'moon':
      return <svg {...common}><path d="M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4a5.4 5.4 0 1 0 6.4 6.4Z" /></svg>
    case 'trash':
      return <svg {...common}><path d="M3 4.5h10" /><path d="M6.5 2.5h3" /><path d="M4.5 4.5l.6 8a1.5 1.5 0 0 0 1.5 1.4h2.8a1.5 1.5 0 0 0 1.5-1.4l.6-8" /><path d="M6.5 7v4.5M9.5 7v4.5" /></svg>
    case 'tasks':
      return <svg {...common}><path d="M3 4.5l1 1 1.5-1.5M7.5 4.5h5" /><path d="M3 8.5l1 1 1.5-1.5M7.5 8.5h5" /><path d="M3 12.5l1 1 1.5-1.5M7.5 12.5h5" /></svg>
    case 'runs':
      return <svg {...common}><path d="M2 8.5h2.8l1.6-4.5 3.2 8 1.6-3.5H14" /></svg>
    case 'folder':
      // 「结果与产物」（U6 #548）：带标签页缺口的文件夹轮廓。
      return <svg {...common}><path d="M2.5 12.5v-8a1 1 0 0 1 1-1h3l1.5 2h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1Z" /></svg>
    case 'arrow-up':
      return <svg {...common}><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></svg>
    case 'stop':
      // 圆角方块（与 rect x=4 y=4 8×8 rx=1 等价）；图标集约定只用 path/circle，见 VisualPrimitives.test。
      return <svg {...common}><path d="M5 4h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" fill="currentColor" stroke="none" /></svg>
  }
}

/** 品牌几何徽标（#479 W9）：替代字母 T 占位标，象征日志解析流到标准字段的结构映射。 */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" data-icon="brand">
        <path d="M3.5 5.5h13M10 5.5v9" />
        <circle cx="5.5" cy="13.5" r="1.8" fill="currentColor" stroke="none" />
        <circle cx="14.5" cy="13.5" r="1.8" fill="currentColor" stroke="none" />
      </svg>
    </span>
  )
}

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

/** 分段控件（U6 #548）：顶栏「对话/轨迹」的分段 tablist。roving tabindex + ←/→/Home/End 在选项间移动并触发切换；
 *  value 不在选项内时（我的任务/我的执行视图）首项保持可 Tab 进入、两项均不选中。 */
export function SegmentedControl<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (id: T) => void
}) {
  const tabbable = options.some(option => option.id === value) ? value : options[0]?.id
  return (
    <div
      className="segmented-control"
      role="tablist"
      aria-label={label}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')]
        const index = tabs.indexOf(document.activeElement as HTMLButtonElement)
        if (index < 0) return
        event.preventDefault()
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
        tabs[next]?.click()
        tabs[next]?.focus()
      }}
    >
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          tabIndex={option.id === tabbable ? 0 : -1}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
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

/** 统一结果卡外壳（#472 C2）：标题/摘要/预览/操作区四段一体；标题统一为卡片内唯一 h3，不再混用 strong/h4。
 *  #529：titleText 提供原生悬停提示（文件卡长文件名截断省略后完整名可见）。 */
export function ResultCard({ id, className = '', label, leading, title, titleText, meta, actions, children }: {
  id?: string; className?: string; label?: string; leading?: ReactNode; title: ReactNode; titleText?: string; meta?: ReactNode
  actions?: ReactNode; children?: ReactNode
}) {
  return <article className={'result-card' + (className ? ' ' + className : '')} id={id} aria-label={label}>
    <div className="result-card-head">{leading != null && <span className="result-card-leading" aria-hidden="true">{leading}</span>}<h3 className="result-card-title" title={titleText}>{title}</h3>{meta != null && <div className="result-card-meta">{meta}</div>}</div>
    {children}
    {actions != null && <div className="result-card-actions">{actions}</div>}
  </article>
}

export type OverflowItem = { key: string; label: string; onSelect: () => void; disabled?: boolean; danger?: boolean; disabledReason?: string }

const MENU_MARGIN = 12
const MENU_GAP = 6

/** #529：菜单固定定位（DSH 借鉴）——默认向下展开；下方放不下且上方更宽裕才翻向上，只翻到放得下的一侧；
 *  两侧都放不下时留在下方并夹取到边距内（列表 max-height 内部滚动兜底）。水平右缘对齐触发钮、
 *  夹取到视口边距内。纯函数便于无布局环境单测。 */
export function overflowMenuPosition(trigger: { top: number; bottom: number; left: number; right: number }, menu: { width: number; height: number }, viewportWidth = window.innerWidth, viewportHeight = window.innerHeight) {
  const width = Math.max(menu.width, 160)
  const left = Math.min(Math.max(MENU_MARGIN, trigger.right - width), Math.max(MENU_MARGIN, viewportWidth - width - MENU_MARGIN))
  if (menu.height > 0) {
    const roomBelow = viewportHeight - MENU_MARGIN - trigger.bottom
    const roomAbove = trigger.top - MENU_MARGIN
    if (roomBelow < menu.height && roomAbove > roomBelow) {
      return { left, top: Math.max(MENU_MARGIN, trigger.top - MENU_GAP - menu.height), placement: 'up' as const }
    }
  }
  const desired = trigger.bottom + MENU_GAP
  const top = menu.height > 0 ? Math.min(desired, Math.max(MENU_MARGIN, viewportHeight - MENU_MARGIN - menu.height)) : desired
  return { left, top: Math.max(MENU_MARGIN, top), placement: 'down' as const }
}

/** 「···」次级操作区（#472 J3）：低频动作收进溢出菜单，每张结果卡的操作区至多一个主操作。
 *  键盘支持：Esc 关闭并归还焦点到触发钮；菜单内 ↑/↓/Home/End 在可用项间移动焦点。
 *  #529：菜单 portal 到 body 并固定定位（见 overflowMenuPosition），顶栏等被裁剪容器内不再被吞；
 *  破坏性项用 danger 标记（错误色），禁用项经 disabledReason 悬停显示原因。 */
export function OverflowMenu({ items, label = '更多操作', header }: { items: OverflowItem[]; label?: string; header?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number; placement: 'down' | 'up' } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const close = (refocus = false) => { setOpen(false); if (refocus) toggle.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node) && !list.current?.contains(event.target as Node)) close() }
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(true) } }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', keyboard)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', keyboard) }
  }, [open])
  // 测量后的真实坐标在绘制前同步落位（useLayoutEffect），首帧不留 visibility:hidden 的闪烁。
  useLayoutEffect(() => {
    if (!open) { setPosition(null); return }
    const triggerRect = toggle.current?.getBoundingClientRect()
    if (!triggerRect) return
    const element = list.current
    setPosition(overflowMenuPosition(triggerRect, element ? { width: element.offsetWidth, height: element.offsetHeight } : { width: 160, height: 0 }))
  }, [open, items.length])
  if (!items.length) return null
  const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = [...(list.current?.querySelectorAll<HTMLButtonElement>('.overflow-item') || [])].filter(item => !item.disabled)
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
    <button ref={toggle} type="button" className="button-secondary overflow-toggle" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}><Icon name="more" size={16} /></button>
    {open && createPortal(
      <div ref={list} className="overflow-list" role="menu" aria-label={label} data-placement={position?.placement || 'down'} onKeyDown={moveFocus}
        style={position ? { left: position.left, top: position.top } : { visibility: 'hidden' }}>
        {header != null && <div className="overflow-header">{header}</div>}
        {items.map(item => <button key={item.key} type="button" role="menuitem" className={'overflow-item' + (item.danger ? ' danger' : '')} disabled={item.disabled}
          title={item.disabled && item.disabledReason ? item.disabledReason : undefined}
          onClick={() => { close(true); item.onSelect() }}>{item.label}</button>)}
      </div>,
      document.body,
    )}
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
      <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /><StatusText status={status} /><code>{name}</code>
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
