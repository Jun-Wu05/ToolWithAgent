import type { Conversation, Identity, MappingDraftSummary, Run } from '../api'
import { Icon, OverflowMenu, StatusText } from '../VisualPrimitives'
import type { WorkspaceTab } from '../WorkspaceViews'
import { readableTime } from './types'

type WorkspaceHeaderProps = {
  workspaceTab: WorkspaceTab
  onChangeWorkspaceTab: (tab: WorkspaceTab) => void
  conversation: Conversation | null
  identity: Identity | null
  activeId: string | null
  renaming: boolean
  titleDraft: string
  onStartRename: (title: string) => void
  onTitleDraftChange: (value: string) => void
  onSubmitRename: () => void
  onCancelRename: () => void
  onOpenResults: () => void
  onRequestClearBusiness: () => void
  clearBusy: boolean
  busy: boolean
  loading: boolean
  showReopenResource: boolean
  onReopenResource: () => void
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  statusRun: Run | undefined
  liveDrafts: MappingDraftSummary[]
}

export function WorkspaceHeader({
  workspaceTab,
  onChangeWorkspaceTab,
  conversation,
  identity,
  activeId,
  renaming,
  titleDraft,
  onStartRename,
  onTitleDraftChange,
  onSubmitRename,
  onCancelRename,
  onOpenResults,
  onRequestClearBusiness,
  clearBusy,
  busy,
  loading,
  showReopenResource,
  onReopenResource,
  theme,
  onToggleTheme,
  statusRun,
  liveDrafts,
}: WorkspaceHeaderProps) {
  // #505 O4：空会话（无消息/文件/执行）没有可重命名或可清空的业务形态，隐藏重命名与更多菜单。
  const isEmptyConversation = !!conversation && conversation.messages.length === 0 && conversation.files.length === 0 && conversation.runs.length === 0
  const subtitle = conversation
    ? conversation.messages.length ? `${conversation.messages.length} 条消息 · 最近更新 ${readableTime(conversation.updated_at)}` : ''
    : '从一条消息或一个文件开始'
  return (
    <>
      <header className="workspace-header">
        <div className="workspace-title">
          <h1>{workspaceTab === 'tasks' ? '我的任务' : workspaceTab === 'runs' ? '我的执行' : conversation?.title || '工作台'}</h1>
          {conversation && !renaming && !isEmptyConversation && (
            <button
              className="button-text rename-trigger"
              aria-label="重命名会话"
              onClick={() => onStartRename(conversation.title)}
            >
              <Icon name="edit" size={13} /> 重命名
            </button>
          )}
          {renaming && conversation && (
            <>
              <input
                aria-label="会话名称"
                autoFocus
                className="rename-input"
                value={titleDraft}
                onChange={event => onTitleDraftChange(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') onSubmitRename()
                  if (event.key === 'Escape') onCancelRename()
                }}
              />
              <button className="button-text" onClick={onSubmitRename}>保存</button>
              <button className="button-text" onClick={onCancelRename}>取消</button>
            </>
          )}
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="header-actions">
          {conversation && (
            <button className="button-text" onClick={onOpenResults}>结果与产物</button>
          )}
          {/* #505 O4：破坏性清空收进「···」更多菜单（负责人决定：移入菜单不改名，确认弹窗与回执文案不变）。
              可访问名用「会话操作」与结果卡上的「更多操作」区分，避免同名菜单查询歧义。
              #529：破坏性项用 danger 标记（错误色）；禁用原因悬停可见。 */}
          {identity?.role === 'user' && activeId && !isEmptyConversation && (
            <OverflowMenu
              label="会话操作"
              items={[{
                key: 'clear-business',
                label: clearBusy ? '清空排队中…' : '清空业务数据（保留历史）',
                disabled: clearBusy || busy || loading,
                disabledReason: '执行或加载进行中，稍后再试',
                danger: true,
                onSelect: onRequestClearBusiness,
              }]}
            />
          )}
          {showReopenResource && (
            <button className="button-secondary" onClick={onReopenResource}>打开工作区</button>
          )}
          <button
            className="icon-button"
            aria-label={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
            title={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
            onClick={onToggleTheme}
          >
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={14} />
          </button>
        </div>
      </header>

      <div
        className="workspace-tabs"
        role="tablist"
        aria-label="工作区视图"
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
        {([['conversation', '对话'], ['trace', '轨迹']] as const).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={workspaceTab === id}
            tabIndex={workspaceTab === id ? 0 : -1}
            onClick={() => onChangeWorkspaceTab(id)}
          >
            {label}
          </button>
        ))}
        <span className="workspace-task-status">
          {statusRun && <StatusText status={statusRun.status} />}
          {liveDrafts.length > 0 && <span>{liveDrafts.reduce((sum, item) => sum + item.changed_count, 0)} 处草稿修改</span>}
        </span>
      </div>
    </>
  )
}
