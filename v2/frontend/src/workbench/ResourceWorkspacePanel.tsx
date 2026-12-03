import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import type { Artifact, Conversation, FieldChangeSummary, FieldMappingArtifact, Identity, MappingDraft } from '../api'
import { ArtifactValues, businessName } from '../BusinessWorkspace'
import { EnumAttachmentView } from '../EnumAttachmentView'
import { FieldChangesWorkspace } from '../FieldChangesWorkspace'
import { MappingWorkspace } from '../MappingWorkspace'
import { Icon } from '../VisualPrimitives'
import type { WorkspaceTab } from '../WorkspaceViews'
import type { ResourceTab } from './types'

type ResourceWorkspacePanelProps = {
  resourceTabs: ResourceTab[]
  activeResource: ResourceTab
  resourceOpen: boolean
  resourceWidth: number | null
  setResourceWidth: (width: number) => void
  layoutRef: RefObject<HTMLDivElement>
  workspaceTab: WorkspaceTab
  onSelectTab: (tab: ResourceTab) => void
  onTabKeyDown: (event: KeyboardEvent<HTMLButtonElement>, tab: ResourceTab) => void
  onCloseTab: (tab: ResourceTab) => void
  onCollapse: () => void
  editGuardInResource: boolean
  editGuard: string
  onDismissEditGuard: () => void
  identity: Identity | null
  activeId: string | null
  conversation: Conversation | null
  loading: boolean
  mappingArtifact: FieldMappingArtifact | undefined
  mappingDraftId: string | undefined
  downloadId: string | null
  downloadError: { id: string; message: string } | null
  onDownloadMapping: (id: string) => void
  onDraftChange: (draft: MappingDraft) => void
  onPendingChange: (pending: boolean) => void
  onApplyDraft: (draft: MappingDraft) => Promise<MappingDraft | null>
  onDiscardDraft: (draft: MappingDraft) => Promise<MappingDraft | null>
  fieldChange: FieldChangeSummary | undefined
  onCloseFieldChange: () => void
  onRefreshFieldChange: () => Promise<void>
  onOpenRun: (runId: string) => void
  enumViewFileId: string | null
  enumGeneration: string
  fillFrom: string | null
  fillFormNode: ReactNode
  onStartFill: (fileId: string) => void
  onCloseEnumView: () => void
  fileMappingForm: ReactNode
  selectedResultId: string | null
  selectedArtifact: Artifact | undefined
  artifactLoading: boolean
  artifactError: string
  artifactContent: Record<string, unknown> | null
  onOpenArtifact: (artifact: Artifact) => void
}

export function ResourceWorkspacePanel({
  resourceTabs,
  activeResource,
  resourceOpen,
  resourceWidth,
  setResourceWidth,
  layoutRef,
  workspaceTab,
  onSelectTab,
  onTabKeyDown,
  onCloseTab,
  onCollapse,
  editGuardInResource,
  editGuard,
  onDismissEditGuard,
  identity,
  activeId,
  conversation,
  loading,
  mappingArtifact,
  mappingDraftId,
  downloadId,
  downloadError,
  onDownloadMapping,
  onDraftChange,
  onPendingChange,
  onApplyDraft,
  onDiscardDraft,
  fieldChange,
  onCloseFieldChange,
  onRefreshFieldChange,
  onOpenRun,
  enumViewFileId,
  enumGeneration,
  fillFrom,
  fillFormNode,
  onStartFill,
  onCloseEnumView,
  fileMappingForm,
  selectedResultId,
  selectedArtifact,
  artifactLoading,
  artifactError,
  artifactContent,
  onOpenArtifact,
}: ResourceWorkspacePanelProps) {
  if (!resourceTabs.length) return null

  const hidden = !resourceOpen || workspaceTab !== 'conversation'
  const currentWidth = resourceWidth ?? Math.round((layoutRef.current?.clientWidth || 1200) * 0.55)
  const maxWidth = Math.max(480, (layoutRef.current?.clientWidth || 1200) - 360)

  return (
    <>
      <div
        className="resource-divider"
        role="separator"
        aria-label="调整工作区宽度"
        aria-orientation="vertical"
        aria-valuemin={480}
        aria-valuemax={maxWidth}
        aria-valuenow={currentWidth}
        aria-valuetext={`工作区宽度 ${currentWidth} 像素`}
        tabIndex={hidden ? -1 : 0}
        hidden={hidden}
        onPointerDown={event => event.currentTarget.setPointerCapture?.(event.pointerId)}
        onPointerMove={event => {
          if (event.buttons !== 1 || !layoutRef.current) return
          const width = layoutRef.current.getBoundingClientRect().right - event.clientX
          setResourceWidth(Math.max(480, Math.min(width, layoutRef.current.clientWidth - 360)))
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const width = resourceWidth ?? Math.round((layoutRef.current?.clientWidth || 1200) * 0.55)
          setResourceWidth(
            Math.max(480, Math.min(width + (event.key === 'ArrowLeft' ? 24 : -24), (layoutRef.current?.clientWidth || 1200) - 360))
          )
        }}
      />
      <aside
        className="resource-workspace"
        aria-label="资源工作区"
        hidden={hidden}
        style={{ width: resourceWidth == null ? '55%' : resourceWidth }}
      >
        <header className="resource-header">
          <div role="tablist" aria-label="资源页签">
            {resourceTabs.map(tab => (
              <div className="resource-tab" key={tab}>
                <button
                  role="tab"
                  data-resource-tab={tab}
                  aria-selected={activeResource === tab}
                  tabIndex={activeResource === tab ? 0 : -1}
                  onClick={() => onSelectTab(tab)}
                  onKeyDown={event => onTabKeyDown(event, tab)}
                >
                  {tab === 'mapping' ? '字段映射' : '结果／产物'}
                </button>
                <button
                  aria-label={'关闭' + (tab === 'mapping' ? '字段映射' : '结果／产物') + '页签'}
                  onClick={() => onCloseTab(tab)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            ))}
          </div>
          <button className="button-text" onClick={onCollapse}>
            <span className="resource-desktop-label">收起工作区</span>
            <span className="resource-mobile-label">返回对话</span>
          </button>
        </header>

        <div className="resource-pane" hidden={activeResource !== 'mapping'}>
          {editGuardInResource && (
            <div className="inline-notice inline-notice-warning resource-inline-notice" role="status">
              <span>{editGuard}</span>
              <span className="inline-notice-actions">
                <button type="button" className="button-text" aria-label="关闭提示" onClick={onDismissEditGuard}>
                  关闭
                </button>
              </span>
            </div>
          )}
          {mappingArtifact && (
            <MappingWorkspace
              key={identity?.id + ':' + activeId + ':' + mappingArtifact.id}
              artifact={mappingArtifact}
              onBack={onCollapse}
              onDownload={() => onDownloadMapping(mappingArtifact.id)}
              downloading={downloadId === mappingArtifact.id}
              downloadError={downloadError?.id === mappingArtifact.id ? downloadError.message : ''}
              editable={identity?.role === 'user'}
              draftId={
                mappingDraftId ||
                conversation?.drafts?.find(item => item.base_artifact_id === mappingArtifact.id && ['active', 'applying'].includes(item.status))?.id
              }
              onDraftChange={onDraftChange}
              onPendingChange={onPendingChange}
              onApply={onApplyDraft}
              onDiscard={onDiscardDraft}
            />
          )}
        </div>

        <div className="resource-pane" hidden={activeResource !== 'results'}>
          {fieldChange && !loading ? (
            <FieldChangesWorkspace
              key={identity?.id + ':' + activeId + ':' + fieldChange.run_id}
              summary={fieldChange}
              editable={identity?.role === 'user'}
              onBack={onCloseFieldChange}
              onRefresh={onRefreshFieldChange}
              onExecution={onOpenRun}
            />
          ) : enumViewFileId && conversation?.files.some(file => file.id === enumViewFileId && file.role === 'enum_mapping') ? (
            <EnumAttachmentView
              key={identity?.id + ':' + activeId + ':' + enumViewFileId}
              fileId={enumViewFileId}
              canOperate={identity?.role === 'user'}
              generation={enumGeneration}
              fillForm={fillFrom === enumViewFileId ? fillFormNode ?? undefined : undefined}
              onFill={onStartFill}
              onBack={onCloseEnumView}
            />
          ) : (
            <section aria-label="结果与产物">
              <h2>结果与产物</h2>
              {fileMappingForm && (
                <div className="mapping-form-slot" aria-label="文件映射参数">
                  {fileMappingForm}
                </div>
              )}
              <div className="resource-artifact-list">
                {conversation?.artifacts?.map(item => (
                  <button
                    key={item.id}
                    className={item.id === selectedResultId ? 'selected' : ''}
                    onClick={() => onOpenArtifact(item)}
                  >
                    {businessName(item.kind)} · 版本 {item.version ?? '未记录'}
                    {'current' in item && !item.current ? ' · 历史' : ''}
                  </button>
                ))}
                {!conversation?.artifacts?.length && <p>当前会话还没有已发布产物。</p>}
              </div>
              {selectedArtifact && (
                <article className="resource-artifact-detail">
                  <h3>{businessName(selectedArtifact.kind)} · 版本 {selectedArtifact.version ?? '未记录'}</h3>
                  <p>
                    {selectedArtifact.status === 'corrupt'
                      ? '产物不可用'
                      : selectedArtifact.status === 'stale' || ('current' in selectedArtifact && !selectedArtifact.current)
                        ? '历史结果'
                        : selectedArtifact.status === 'published'
                          ? '已发布'
                          : '状态不可用'}
                  </p>
                  <p>
                    来源 Run：
                    <button className="button-text" onClick={() => onOpenRun(selectedArtifact.run_id)}>
                      {selectedArtifact.run_id}
                    </button>
                  </p>
                  {artifactLoading && <p role="status">正在加载结果…</p>}
                  {artifactError && (
                    <p role="alert">
                      {artifactError}
                      <button className="button-text" onClick={() => onOpenArtifact(selectedArtifact)}>重试</button>
                    </p>
                  )}
                  {artifactContent && <ArtifactValues artifact={selectedArtifact} content={artifactContent} />}
                  <button
                    className="button-secondary"
                    onClick={() => onDownloadMapping(selectedArtifact.id)}
                    disabled={!!downloadId}
                  >
                    下载产物
                  </button>
                  {downloadError?.id === selectedArtifact.id && <p role="alert">{downloadError.message}</p>}
                </article>
              )}
            </section>
          )}
        </div>
      </aside>
    </>
  )
}
