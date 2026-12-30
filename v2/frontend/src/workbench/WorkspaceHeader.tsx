import type { Conversation, Identity, MappingDraftSummary, Run } from '../api'
import { Icon, OverflowMenu, SegmentedControl, StatusText } from '../VisualPrimitives'
import type { OverflowItem } from '../VisualPrimitives'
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

/** U6 #548：两条横栏（标题行 + 页签行）合并为单行 48px 顶栏。
 *  左侧：会话标题（点击/F2 内联重命名，#505 O4 空会话与任务/执行视图不可编辑）+ 运行状态字与草稿修改数；
 *  右侧：对话/轨迹分段控件（SegmentedControl，tablist 语义与方向键）→「结果与产物」图标钮（产物计数角标）
 *  →「打开工作区」（条件显示）→「···」会话操作菜单（顶部只读会话信息块 + 清空业务数据 + 主题切换）。 */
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
  // #505 O4：空会话（无消息/文件/执行）没有可重命名或可清空的业务形态，标题不可进编辑、菜单不渲染清空项。
  const isEmptyConversation = !!conversation && conversation.messages.length === 0 && conversation.files.length === 0 && conversation.runs.length === 0
  const isHistoryView = workspaceTab === 'tasks' || workspaceTab === 'runs'
  const title = isHistoryView ? (workspaceTab === 'tasks' ? '我的任务' : '我的执行') : conversation?.title || '工作台'
  // 副标题（U6 #548）移入会话操作菜单顶部的只读信息块；空会话与历史视图没有可展示的信息。
  const sessionInfo = conversation && conversation.messages.length > 0
    ? `${conversation.messages.length} 条消息 · 最近更新 ${readableTime(conversation.updated_at)}`
    : null
  const artifactCount = conversation?.artifacts?.length ?? 0
  const menuItems: OverflowItem[] = []
  if (identity?.role === 'user' && activeId && !isEmptyConversation) {
    menuItems.push({
      key: 'clear-business',
      label: clearBusy ? '清空排队中…' : '清空业务数据（保留历史）',
      disabled: clearBusy || busy || loading,
      disabledReason: '执行或加载进行中，稍后再试',
      danger: true,
      onSelect: onRequestClearBusiness,
    })
  }
  menuItems.push({ key: 'toggle-theme', label: theme === 'light' ? '切换深色主题' : '切换浅色主题', onSelect: onToggleTheme })
  return (
    <header className="workspace-header">
      <div className="workspace-title">
        <h1 aria-label={title}>
          {renaming && conversation ? (
            <input
              aria-label="会话名称"
              autoFocus
              className="rename-input"
              value={titleDraft}
              onChange={event => onTitleDraftChange(event.target.value)}
              onBlur={() => onCancelRename()}
              onKeyDown={event => {
                if (event.key === 'Enter') onSubmitRename()
                if (event.key === 'Escape') onCancelRename()
              }}
            />
          ) : !isHistoryView && conversation && !isEmptyConversation ? (
            <button
              type="button"
              className="title-edit"
              title="点击重命名"
              onClick={() => onStartRename(conversation.title)}
              onKeyDown={event => {
                if (event.key === 'F2') {
                  event.preventDefault()
                  onStartRename(conversation.title)
                }
              }}
            >
              {title}
            </button>
          ) : title}
        </h1>
        {(statusRun || liveDrafts.length > 0) && (
          <div className="workspace-status">
            {statusRun && <StatusText status={statusRun.status} />}
            {liveDrafts.length > 0 && <span>{liveDrafts.reduce((sum, item) => sum + item.changed_count, 0)} 处草稿修改</span>}
          </div>
        )}
      </div>
      <div className="header-actions">
        <SegmentedControl
          label="工作区视图"
          value={workspaceTab}
          options={[{ id: 'conversation', label: '对话' }, { id: 'trace', label: '轨迹' }]}
          onChange={onChangeWorkspaceTab}
        />
        {conversation && (
          <button type="button" className="icon-button" aria-label="结果与产物" title="结果与产物" onClick={onOpenResults}>
            <Icon name="folder" size={16} />
            {artifactCount > 0 && <span className="results-badge" aria-hidden="true">{artifactCount}</span>}
          </button>
        )}
        {showReopenResource && (
          <button className="button-secondary" onClick={onReopenResource}>打开工作区</button>
        )}
        {/* #505 O4：破坏性清空收进「···」更多菜单（负责人决定：移入菜单不改名，确认弹窗与回执文案不变）。
            可访问名用「会话操作」与结果卡上的「更多操作」区分，避免同名菜单查询歧义。
            #529：破坏性项用 danger 标记（错误色）；禁用原因悬停可见。U6 #548：主题切换与会话信息也收进本菜单。 */}
        <OverflowMenu label="会话操作" items={menuItems} header={sessionInfo && <p className="overflow-info">{sessionInfo}</p>} />
      </div>
    </header>
  )
}
