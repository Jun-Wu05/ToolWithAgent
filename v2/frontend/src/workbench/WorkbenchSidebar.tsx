import type { ConversationSummary, Identity } from '../api'
import { BrandMark, Icon, StatusText } from '../VisualPrimitives'
import type { WorkspaceTab } from '../WorkspaceViews'
import { readableTime } from './types'

type WorkbenchSidebarProps = {
  navOpen: boolean
  onToggleNav: () => void
  busy: boolean
  workspaceTab: WorkspaceTab
  onChangeWorkspaceTab: (tab: WorkspaceTab) => void
  identity: Identity | null
  identities: Identity[]
  onOpenDeveloperDiagnostics: () => void
  conversations: ConversationSummary[]
  activeId: string | null
  onCreateConversation: () => void
  onSelectConversation: (id: string) => void
  onSwitchIdentity: (userId: string) => void
}

export function WorkbenchSidebar({
  navOpen,
  onToggleNav,
  busy,
  workspaceTab,
  onChangeWorkspaceTab,
  identity,
  identities,
  onOpenDeveloperDiagnostics,
  conversations,
  activeId,
  onCreateConversation,
  onSelectConversation,
  onSwitchIdentity,
}: WorkbenchSidebarProps) {
  return (
    <>
      <button className="mobile-nav-toggle" onClick={onToggleNav} aria-label="切换导航">
        <Icon name="menu" size={18} />
      </button>
      <aside className={'sidebar ' + (navOpen ? 'sidebar-open' : '')}>
        <div className="brand">
          <BrandMark />
          <span>ToolWithAgent <small>V2 工作台</small></span>
        </div>
        <button className="new-conversation" aria-label="新建会话" onClick={onCreateConversation} disabled={busy}>
          <Icon name="plus" size={14} /> 新会话
        </button>
        <nav aria-label="会话导航">
          <button
            className={'nav-item ' + (workspaceTab === 'conversation' || workspaceTab === 'trace' ? 'selected' : '')}
            onClick={() => onChangeWorkspaceTab('conversation')}
          >
            当前会话
          </button>
          <details className="history-nav">
            <summary>历史记录</summary>
            <button className="nav-item" onClick={() => onChangeWorkspaceTab('tasks')}>我的任务</button>
            <button className="nav-item" onClick={() => onChangeWorkspaceTab('runs')}>我的执行</button>
          </details>
          {identity?.role === 'developer' && (
            <button className="nav-item" onClick={onOpenDeveloperDiagnostics}>Run 诊断</button>
          )}
        </nav>
        <div className="recent-title">最近会话</div>
        <div className="recent-list">
          {conversations.length ? (
            conversations.map(item => (
              <button
                key={item.id}
                className={'recent-item ' + (item.id === activeId ? 'active' : '')}
                onClick={() => onSelectConversation(item.id)}
              >
                <span className="recent-name">{item.title || '未命名会话'}</span>
                <span className="recent-meta">
                  <span className="recent-time">{readableTime(item.updated_at)}</span>
                  {item.latest_run_status && <StatusText status={item.latest_run_status} />}
                </span>
              </button>
            ))
          ) : (
            <p className="sidebar-empty">新建会话开始工作</p>
          )}
        </div>
        <div className="identity">
          <div className="identity-head">
            <span className="avatar">{identity?.display_name?.slice(0, 1) || '用'}</span>
            <span className="identity-name">
              {identity?.display_name || '加载中'}
              <small>{identity?.role || 'user'}</small>
            </span>
          </div>
          {identities.length > 0 && (
            <select
              aria-label="开发身份切换"
              value={identity?.id || ''}
              onChange={event => onSwitchIdentity(event.target.value)}
              disabled={busy}
            >
              {identities.map(item => (
                <option key={item.id} value={item.id}>{item.display_name} ({item.role})</option>
              ))}
            </select>
          )}
        </div>
      </aside>
    </>
  )
}
