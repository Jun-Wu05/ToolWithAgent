import { useState } from 'react'
import type { ConversationSummary, Identity } from '../api'
import { BrandMark, Icon, StatusText } from '../VisualPrimitives'
import { ConfirmDialog } from '../ConfirmDialog'
import type { WorkspaceTab } from '../WorkspaceViews'
import { readableTime } from './types'

type DeleteOutcome = 'deleted' | 'active_run' | 'failed'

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
  onDeleteConversation: (id: string) => Promise<DeleteOutcome>
  onSwitchIdentity: (userId: string) => void
}

// #498 就近反馈：409 只标记在对应行下方，不进全局错误条；换一行删除或重开确认即清除。
const DELETE_ACTIVE_RUN_NOTICE = '该会话有正在执行的任务，请先停止或等待完成再删除。'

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
  onDeleteConversation,
  onSwitchIdentity,
}: WorkbenchSidebarProps) {
  const [pendingDelete, setPendingDelete] = useState<ConversationSummary | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteNotice, setDeleteNotice] = useState<{ id: string; text: string } | null>(null)
  const deleteTargetTitle = pendingDelete?.title || '未命名会话'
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
              <div key={item.id}>
                {/* #498 行级悬停单删：容器 div 拆主选钮与删除钮（button 内不能嵌 button）。 */}
                <div className={'recent-item ' + (item.id === activeId ? 'active' : '')}>
                  <button className="recent-main" onClick={() => onSelectConversation(item.id)}>
                    <span className="recent-name">{item.title || '未命名会话'}</span>
                    <span className="recent-meta">
                      <span className="recent-time">{readableTime(item.updated_at)}</span>
                      {item.latest_run_status && <StatusText status={item.latest_run_status} />}
                    </span>
                  </button>
                  <button
                    className="recent-delete"
                    aria-label={'删除会话 ' + (item.title || '未命名会话')}
                    onClick={() => {
                      setDeleteNotice(null)
                      setPendingDelete(item)
                    }}
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </div>
                {deleteNotice?.id === item.id && <p className="recent-delete-error" role="alert">{deleteNotice.text}</p>}
              </div>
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
      {pendingDelete && (
        <ConfirmDialog
          title="删除会话"
          message={'将永久删除「' + deleteTargetTitle + '」及其全部消息、上传文件与历史结果，不可恢复。确认删除？'}
          confirmLabel="删除"
          busy={deleteBusy}
          onConfirm={() => {
            const target = pendingDelete
            setDeleteBusy(true)
            void onDeleteConversation(target.id).then(outcome => {
              setDeleteBusy(false)
              setPendingDelete(null)
              if (outcome === 'active_run') setDeleteNotice({ id: target.id, text: DELETE_ACTIVE_RUN_NOTICE })
            })
          }}
          onCancel={() => {
            setPendingDelete(null)
          }}
        />
      )}
    </>
  )
}
