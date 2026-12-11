import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Artifact, ClassificationArtifact, Conversation, FieldMappingArtifact, Message } from './api'
import { AdminConsole } from './AdminConsole'
import { BusinessOperations, businessName } from './BusinessWorkspace'
import { ConfirmDialog } from './ConfirmDialog'
import { MappingSummaryCard } from './ConversationMappingSummary'
import { ConversationTimeline, type TimelineActions } from './ConversationTimeline'
import { DeveloperConsole } from './DeveloperConsole'
import { EnumResultCard } from './EnumResultTable'
import { LogClassificationCard } from './LogClassificationResult'
import { RunDiagnostics } from './RunDiagnostics'
import { TrajectoryLedger } from './TrajectoryLedger'
import { UserHistory } from './UserHistory'
import { OverflowMenu, ResultCard, type OverflowItem } from './VisualPrimitives'
import { type WorkspaceTab } from './WorkspaceViews'
import { ComposerRegion } from './workbench/ComposerRegion'
import { MappingForm } from './workbench/MappingForm'
import { ResourceWorkspacePanel } from './workbench/ResourceWorkspacePanel'
import { SendResolutionDialog } from './workbench/SendResolutionDialog'
import { WorkbenchSidebar } from './workbench/WorkbenchSidebar'
import { WorkspaceHeader } from './workbench/WorkspaceHeader'
import { RUNNING_STATUS, SCENE_TEMPLATES, STATUS_NAME, unresolvedDrafts, type MappingSource } from './workbench/types'
import { useConversationActions } from './workbench/useConversationActions'
import { useConversationSession } from './workbench/useConversationSession'
import { useConversationStream } from './workbench/useConversationStream'
import { useResourceWorkspace } from './workbench/useResourceWorkspace'
import { useEditingGuard, useSendResolution } from './workbench/useSendResolution'
import { useUploadStaging } from './workbench/useUploadStaging'

export function App() {
  const [developerDiagnostics, setDeveloperDiagnostics] = useState(false)
  const [visitedTabs, setVisitedTabs] = useState<WorkspaceTab[]>(['conversation'])
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('conversation')
  const [traceTarget, setTraceTarget] = useState<{ id: string; token: number } | null>(null)
  const [diagnosticRunId, setDiagnosticRunId] = useState<string | null>(null)
  const [clearBusy, setClearBusy] = useState(false)
  const [newReplies, setNewReplies] = useState(false)

  const viewScroll = useRef<Record<string, number>>({})
  const currentTab = useRef<WorkspaceTab>('conversation')
  const contentRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const lastMessageIdRef = useRef<string | null>(null)

  const changeWorkspaceTab = useCallback((next: WorkspaceTab) => {
    if (contentRef.current) viewScroll.current[currentTab.current] = contentRef.current.scrollTop
    setVisitedTabs(current => (current.includes(next) ? current : [...current, next]))
    setWorkspaceTab(next)
  }, [])

  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = viewScroll.current[workspaceTab] || 0
    currentTab.current = workspaceTab
  }, [workspaceTab])

  const resetCallbacksRef = useRef<{
    resetStream: () => void
    resetResource: () => void
    resetSend: () => void
    resetActions: () => void
    clearFieldChangeBlock: () => void
    replayPendingRunPatches: (detail: Conversation) => void
  }>({
    resetStream: () => {},
    resetResource: () => {},
    resetSend: () => {},
    resetActions: () => {},
    clearFieldChangeBlock: () => {},
    replayPendingRunPatches: () => {},
  })

  const session = useConversationSession({
    onResetSession: () => {
      changeWorkspaceTab('conversation')
      setVisitedTabs(['conversation'])
      setTraceTarget(null)
      setDiagnosticRunId(null)
      viewScroll.current = {}
      resetCallbacksRef.current.resetActions()
      resetCallbacksRef.current.resetStream()
      resetCallbacksRef.current.resetResource()
      resetCallbacksRef.current.resetSend()
    },
    onSelectConversationReset: () => {
      lastMessageIdRef.current = null
      stickToBottom.current = true
      setNewReplies(false)
    },
    onDetailRefreshed: detail => {
      if (!detail.field_changes?.some(item => ['ready', 'applying'].includes(item.status))) {
        resetCallbacksRef.current.clearFieldChangeBlock()
      }
      resetCallbacksRef.current.replayPendingRunPatches(detail)
    },
  })

  const hasActiveRun = !!session.conversation?.runs.some(run => RUNNING_STATUS.has(run.status))

  const stream = useConversationStream({
    activeId: session.activeId,
    hasActiveRun,
    viewToken: session.viewToken,
    refreshActive: session.refreshActive,
    setConversation: session.setConversation,
    setConversations: session.setConversations,
  })

  const editingGuard = useEditingGuard()

  const resource = useResourceWorkspace({
    workspaceTab,
    changeWorkspaceTab,
    viewToken: session.viewToken,
    activeViewId: session.activeViewId,
    isCurrent: session.isCurrent,
    editingPendingRef: editingGuard.editingPendingRef,
    setEditGuard: editingGuard.setEditGuard,
  })

  const upload = useUploadStaging({
    viewToken: session.viewToken,
    isCurrent: session.isCurrent,
    ensureConversation: session.ensureConversation,
    setConversation: session.setConversation,
    setError: session.setError,
    busy: session.busy,
    clearBusy,
  })

  const scrollConversationToEnd = (behavior: ScrollBehavior = 'auto') => {
    const pane = contentRef.current
    if (!pane) return
    if (typeof pane.scrollTo !== 'function') {
      pane.scrollTop = pane.scrollHeight
      return
    }
    pane.scrollTo({ top: pane.scrollHeight, behavior })
  }

  const onConversationScroll = () => {
    const pane = contentRef.current
    if (pane) stickToBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 140
  }

  const sendDomain = useSendResolution({
    viewToken: session.viewToken,
    isCurrent: session.isCurrent,
    identity: session.identity,
    activeId: session.activeId,
    conversation: session.conversation,
    setConversation: session.setConversation,
    busy: session.busy,
    setBusy: session.setBusy,
    clearBusy,
    uploading: upload.uploading,
    pendingFiles: upload.pendingFiles,
    uploadStaged: upload.uploadStaged,
    ensureConversation: session.ensureConversation,
    refreshActive: session.refreshActive,
    draftChanged: session.draftChanged,
    setError: session.setError,
    editingGuard,
    setMappingId: resource.setMappingId,
    setMappingDraftId: resource.setMappingDraftId,
    setFieldChangesId: resource.setFieldChangesId,
    openResource: resource.openResource,
    onMessageSent: () => {
      if (workspaceTab === 'conversation') {
        setNewReplies(false)
        stickToBottom.current = true
        requestAnimationFrame(() => scrollConversationToEnd())
      }
    },
  })

  const openRun = async (runId: string) => {
    setDiagnosticRunId(null)
    setTraceTarget(current => ({ id: runId, token: (current?.token || 0) + 1 }))
    changeWorkspaceTab('trace')
  }

  const actions = useConversationActions({
    session,
    resource,
    upload,
    sendDomain,
    editingGuard,
    clearBusy,
    setClearBusy,
    openRun,
  })

  resetCallbacksRef.current = {
    resetStream: stream.resetStreamState,
    resetResource: resource.resetResourceState,
    resetSend: sendDomain.resetSendState,
    resetActions: actions.resetActionState,
    clearFieldChangeBlock: () => sendDomain.setFieldChangeBlock(''),
    replayPendingRunPatches: stream.replayPendingRunPatches,
  }

  useEffect(() => {
    if (workspaceTab !== 'conversation' || !session.conversation) return
    const lastId = session.conversation.messages.at(-1)?.id || null
    if (lastId === lastMessageIdRef.current) return
    const hadPrevious = lastMessageIdRef.current !== null
    lastMessageIdRef.current = lastId
    if (!hadPrevious) return
    if (stickToBottom.current) requestAnimationFrame(() => scrollConversationToEnd())
    else setNewReplies(true)
  }, [session.conversation, workspaceTab])

  useEffect(() => {
    if (workspaceTab === 'conversation' && stream.connectionNotice && stickToBottom.current) {
      requestAnimationFrame(() => scrollConversationToEnd())
    }
  }, [stream.connectionNotice, workspaceTab])

  const locate = (messageId?: string | null) => {
    if (!messageId) return
    changeWorkspaceTab('conversation')
    requestAnimationFrame(() => document.getElementById('message-' + messageId)?.scrollIntoView?.({ block: 'center' }))
  }

  const openHistory = async (conversationId: string, runId: string | null, messageId: string | null) => {
    await session.selectConversation(conversationId)
    if (runId) await openRun(runId)
    else if (messageId) locate(messageId)
  }

  const { conversation, identity, activeId } = session
  const activeRun = conversation?.runs.find(run => RUNNING_STATUS.has(run.status))
  const waitingRun = conversation?.runs.find(
    run => run.status === 'waiting_confirmation' && !conversation?.field_changes?.some(item => item.run_id === run.id)
  )
  const selectedArtifact = conversation?.artifacts?.find(item => item.id === resource.selectedResultId)
  const liveDrafts = unresolvedDrafts(conversation?.drafts)
  const fieldChange = conversation?.field_changes?.find(item => item.run_id === resource.fieldChangesId)
  const mappingArtifact = conversation?.artifacts?.find(
    (artifact): artifact is FieldMappingArtifact => artifact.kind === 'field_mapping' && artifact.id === resource.mappingId
  )
  const latestRun = conversation?.runs.at(-1)
  const hintedRun = waitingRun || activeRun || (latestRun?.status === 'failed' ? latestRun : undefined)
  const hintState =
    hintedRun?.status === 'waiting_confirmation'
      ? 'waiting_confirmation'
      : hintedRun?.status === 'failed'
        ? 'failed'
        : hintedRun
          ? 'running'
          : null

  const mappingForm = (source: MappingSource) =>
    resource.mappingSource?.id === source.id &&
    resource.mappingSource.kind === source.kind && (
      <MappingForm key={source.id} source={source} submitting={!!actions.actionBusy} onSubmit={actions.startMapping} onCancel={() => resource.setMappingSource(null)} />
    )

  const businessCard = (artifact: Artifact) =>
    artifact.kind === 'enum_values' || artifact.kind === 'threat_mapping' ? (
      <EnumResultCard
        key={identity?.id + ':' + activeId + ':' + artifact.id}
        artifact={artifact}
        identityKey={identity?.id + ':' + activeId}
        onOpen={() => void resource.openArtifact(artifact)}
        onDownload={() => void resource.downloadMapping(artifact.id)}
        downloading={!!resource.downloadId}
        error={resource.downloadError?.id === artifact.id ? resource.downloadError.message : undefined}
      />
    ) : (
      <ResultCard
        className="ledger-row"
        key={artifact.id}
        label={businessName(artifact.kind) + '结果'}
        title={businessName(artifact.kind) + '结果'}
        actions={
          <>
            <button className="button-primary" onClick={() => void resource.openArtifact(artifact)}>查看产物</button>
            <button className="button-secondary" onClick={() => void resource.downloadMapping(artifact.id)} disabled={!!resource.downloadId}>下载产物</button>
          </>
        }
      >
        {artifact.kind === 'config_export' && (
          <p>{artifact.item_count ?? (typeof artifact.summary?.item_count === 'number' ? artifact.summary.item_count : 0)} 项</p>
        )}
        {'current' in artifact && !artifact.current && <p className="mapping-warning">历史结果，可查看和下载。</p>}
        {resource.downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.downloadError.message}</p>}
      </ResultCard>
    )

  const mappingSummary = (artifact: FieldMappingArtifact) => {
    const draft = conversation?.drafts?.find(item => item.base_artifact_id === artifact.id && ['active', 'applying'].includes(item.status))
    return (
      <MappingSummaryCard
        key={identity?.id + ':' + activeId + ':' + artifact.id}
        artifact={artifact}
        editable={identity?.role === 'user'}
        draftId={draft?.id}
        draftSummary={draft}
        onDraftChange={session.draftChanged}
        onPendingChange={editingGuard.pendingChanged}
        onOpenFull={() => {
          if (resource.setMappingId(artifact.id)) {
            resource.setMappingDraftId(undefined)
            resource.resourceTrigger.current = document.getElementById('mapping-' + artifact.id)?.querySelector('button') || null
          }
        }}
        onOpenDrawer={() => void resource.openArtifact(artifact)}
        onDownload={() => void resource.downloadMapping(artifact.id)}
        downloading={resource.downloadId === artifact.id}
        downloadError={resource.downloadError?.id === artifact.id ? resource.downloadError.message : ''}
      />
    )
  }

  const classificationCard = (artifact: ClassificationArtifact) => {
    const identityKey = identity?.id + ':' + activeId + ':' + artifact.id
    // #472 J3：分类卡收敛为恰一个主操作（默认下一步=标准字段映射），其余低频动作进「···」次级区；
    // chips 与卡片按钮不重复同一动作的不变式由 ConversationTimeline 的分类轮次抑制保持。
    const canMap = identity?.role === 'user' && artifact.mapping_eligible
    const canExport = identity?.role === 'user' && artifact.mapping_eligible
    const canSubmit = identity?.role === 'user' && artifact.submission_eligible && (!artifact.submission_status || artifact.submission_status === 'error')
    const overflow: OverflowItem[] = [
      ...(canMap ? [{ key: 'open', label: '查看产物', onSelect: () => void resource.openArtifact(artifact) }] : []),
      { key: 'download', label: '下载产物', disabled: !!resource.downloadId, onSelect: () => void resource.downloadMapping(artifact.id) },
      ...(canExport ? [{ key: 'export', label: actions.actionBusy === 'export:' + artifact.id ? '导出中…' : '导出入口规则', disabled: !!actions.actionBusy, onSelect: () => void actions.exportEntryRules(artifact) }] : []),
      ...(canSubmit ? [{ key: 'submit', label: actions.actionBusy === artifact.id ? '提交中…' : '申请加入知识库', disabled: !!actions.actionBusy, onSelect: () => void actions.submitKnowledge(artifact) }] : []),
      { key: 'enum', label: '提取字段枚举值', onSelect: () => sendDomain.updateDraft('提取 threat_type 的枚举值') },
    ]
    return (
      <LogClassificationCard
        key={identityKey}
        artifact={artifact}
        identityKey={identityKey}
        actions={
          <>
            {canMap ? (
              <button className="button-primary" onClick={() => resource.setMappingSource({ id: artifact.id, kind: 'classification', label: '日志分类结果' })} disabled={!!actions.actionBusy}>
                标准字段映射
              </button>
            ) : (
              <button className="button-primary" onClick={() => void resource.openArtifact(artifact)}>查看产物</button>
            )}
            <OverflowMenu label="更多操作" items={overflow} />
          </>
        }
        footnotes={
          <>
            {resource.downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.downloadError.message}</p>}
            {resource.exportError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.exportError.message}</p>}
            {artifact.submission_status && (
              <p role="status">
                申请状态：
                {{ created: '待审核', pending_duplicate: '已有待审核申请', already_approved: '已批准', stale: '结果已过期', error: '提交失败' }[artifact.submission_status] ||
                  STATUS_NAME[artifact.submission_status] ||
                  artifact.submission_status}
                {artifact.application_id ? '（申请编号 ' + artifact.application_id + '）' : ''}
              </p>
            )}
            {identity?.role === 'user' && artifact.mapping_eligible && mappingForm({ id: artifact.id, kind: 'classification', label: '日志分类结果' })}
          </>
        }
      />
    )
  }

  const fillFormNode =
    conversation && resource.fillFrom ? (
      <div className="params-form-card" role="group" aria-label="填充值映射参数">
        <span className="params-form-tag">选择目标配置与字段后开始填充</span>
        <BusinessOperations
          conversation={conversation}
          preset="fill"
          onDone={async () => {
            resource.setFillFrom(null)
            if (activeId) await session.selectConversation(activeId)
          }}
          onCancel={() => resource.setFillFrom(null)}
        />
      </div>
    ) : null

  const fileMappingForm = resource.mappingSource?.kind === 'file' ? mappingForm(resource.mappingSource) : null
  const enumGeneration =
    conversation?.files?.filter(file => file.role === 'enum_mapping' && file.active !== false && file.parse_status === 'succeeded').at(-1)?.id || ''

  const timelineActions: TimelineActions = {
    onOpenRun: id => { void openRun(id) },
    onParseLog: file => { void actions.parseLog(file) },
    onFeatureField: (id, value) => actions.setFeatureFields(current => ({ ...current, [id]: value })),
    featureFields: actions.featureFields,
    actionBusy: actions.actionBusy,
    onMappingSource: source => {
      if (source.kind === 'file' && !resource.openResource('results')) return
      resource.setMappingSource(source)
    },
    onOpenFieldChanges: runId => {
      if (resource.openResource('results')) {
        resource.setEnumViewFileId(null)
        resource.setFieldChangesId(runId)
      }
    },
    onSuggestion: actions.applySuggestion,
    onStartFill: resource.startFill,
    onOpenEnumRules: resource.openEnumRules,
    canOperate: identity?.role === 'user',
  }

  const paramPrompt = (() => {
    if (!conversation || identity?.role !== 'user') return null
    const lastReply = [...conversation.messages].reverse().find(message => message.actor === 'assistant')
    if (!lastReply?.run_id || actions.dismissedParamRuns.includes(lastReply.run_id)) return null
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
      return (
        <div className="params-form-card" role="group" aria-label="补充标准字段映射参数">
          <span className="params-form-tag">需要你补充</span>
          <MappingForm
            source={paramPrompt.source}
            submitting={actions.actionBusy === paramPrompt.source.id}
            onSubmit={fields => actions.submitInlineMapping(paramPrompt.source, fields)}
            onCancel={() => actions.setDismissedParamRuns(current => [...current, paramPrompt.run.id])}
          />
        </div>
      )
    },
  }

  const editGuardInResource = !!editingGuard.editGuard && resource.resourceOpen && resource.activeResource === 'mapping'
  const composerSendBlock = sendDomain.computeComposerSendBlock({
    resourceOpen: resource.resourceOpen,
    activeResource: resource.activeResource,
    mappingArtifact,
    liveDrafts,
    fieldChangeRunId: fieldChange?.run_id,
    waitingRun,
  })

  if (identity?.role === 'admin') {
    return (
      <AdminConsole
        identity={identity}
        identities={session.identities}
        onSwitchIdentity={id => void session.switchIdentity(id)}
        theme={session.theme}
        onToggleTheme={session.toggleTheme}
      />
    )
  }
  if (identity?.role === 'developer' && developerDiagnostics) {
    return (
      <DeveloperConsole
        identity={identity}
        identities={session.identities}
        onSwitchIdentity={id => void session.switchIdentity(id)}
        onBack={() => setDeveloperDiagnostics(false)}
        theme={session.theme}
        onToggleTheme={session.toggleTheme}
      />
    )
  }

  return (
    <div className="app">
      <WorkbenchSidebar
        navOpen={session.navOpen}
        onToggleNav={() => session.setNavOpen(!session.navOpen)}
        busy={session.busy}
        workspaceTab={workspaceTab}
        onChangeWorkspaceTab={changeWorkspaceTab}
        identity={identity}
        identities={session.identities}
        onOpenDeveloperDiagnostics={() => setDeveloperDiagnostics(true)}
        conversations={session.conversations}
        activeId={activeId}
        onCreateConversation={() => void session.createConversation()}
        onSelectConversation={id => void session.selectConversation(id)}
        onDeleteConversation={id => session.deleteConversation(id)}
        onSwitchIdentity={userId => void session.switchIdentity(userId)}
      />

      <main className="workspace">
        <WorkspaceHeader
          workspaceTab={workspaceTab}
          onChangeWorkspaceTab={changeWorkspaceTab}
          conversation={conversation}
          identity={identity}
          activeId={activeId}
          renaming={session.renaming}
          titleDraft={session.titleDraft}
          onStartRename={title => {
            session.setTitleDraft(title)
            session.setRenaming(true)
          }}
          onTitleDraftChange={session.setTitleDraft}
          onSubmitRename={() => void session.submitRename()}
          onCancelRename={() => session.setRenaming(false)}
          onOpenResults={() => {
            resource.setSelectedResultId(null)
            resource.setEnumViewFileId(null)
            resource.setFieldChangesId(null)
            resource.openResource('results')
          }}
          onRequestClearBusiness={actions.requestClearBusiness}
          clearBusy={clearBusy}
          busy={session.busy}
          loading={session.loading}
          showReopenResource={!!conversation && !resource.resourceOpen && resource.resourceTabs.length > 0}
          onReopenResource={() => {
            resource.setResourceOpen(true)
            changeWorkspaceTab('conversation')
          }}
          theme={session.theme}
          onToggleTheme={session.toggleTheme}
          statusRun={hintedRun || latestRun}
          liveDrafts={liveDrafts}
        />

        {session.error && (
          <div role="alert" className="feedback error">
            <span>{session.error}</span>
            <button onClick={() => { session.setError(''); void session.initialize() }}>重试</button>
          </div>
        )}
        {actions.clearError && <div role="alert" className="feedback error">{actions.clearError}</div>}

        <div className="conversation-layout" ref={resource.layoutRef}>
          <div className="conversation-main">
            <div className={'conversation-content' + (workspaceTab === 'trace' ? ' trace-view' : '')} ref={contentRef} onScroll={onConversationScroll}>
              {(workspaceTab === 'tasks' || workspaceTab === 'runs') && (
                <div className="workbench-pane">
                  <UserHistory
                    key={identity?.id + ':' + workspaceTab}
                    kind={workspaceTab}
                    onOpen={(conversationId, runId, messageId) => { void openHistory(conversationId, runId, messageId) }}
                  />
                </div>
              )}

              <div className="workbench-pane conversation-pane" hidden={workspaceTab !== 'conversation'}>
                {session.loading ? (
                  <div className="empty-state"><h2>正在加载工作台…</h2></div>
                ) : (!conversation || (conversation.messages.length === 0 && conversation.files.length === 0 && conversation.runs.length === 0 && !conversation.session_facts_error && liveDrafts.length === 0)) ? (
                  <div className="empty-state">
                    <h2>从一句话或一个文件开始</h2>
                    <p>上传日志文件，或直接描述你要做的事。</p>
                    <button className="button-primary" onClick={() => upload.fileInput.current?.click()}>上传文件</button>
                    <div className="empty-templates">
                      {SCENE_TEMPLATES.map(template => (
                        <button
                          key={template.title}
                          type="button"
                          className="empty-template"
                          disabled={!!upload.templateBusy || session.busy || upload.uploading || session.loading}
                          onClick={() => void actions.runTemplate(template)}
                        >
                          <strong>{template.title}</strong>
                          <span>{upload.templateBusy === template.title ? '正在载入示例数据…' : template.hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <ConversationTimeline
                      conversation={conversation}
                      actions={timelineActions}
                      renderers={timelineRenderers}
                      liveEvents={stream.liveEvents}
                      connectionNotice={stream.connectionNotice}
                      onRefreshConnection={stream.refreshConnection}
                    />
                    {conversation.session_facts_error && (
                      <p className="mapping-error" role="alert">当前业务输入不可用，历史结果仍可查看。请重新加载或上传主数据。</p>
                    )}
                    {identity?.role === 'user' && liveDrafts.length > 0 && (
                      <section className="activity-section">
                        <h2>未应用的映射草稿</h2>
                        {liveDrafts.map(item => (
                          <article className="result-card" key={item.id}>
                            <p>
                              {item.changed_count} 处未应用修改
                              {!item.base_current ? ' · 来源已过期' : ''}
                              {item.status === 'applying' ? ' · 正在应用' : ''}
                            </p>
                            <button
                              className="button-secondary"
                              onClick={() => {
                                if (resource.setMappingId(item.base_artifact_id)) resource.setMappingDraftId(item.id)
                              }}
                            >
                              恢复草稿
                            </button>
                          </article>
                        ))}
                      </section>
                    )}
                  </>
                )}
              </div>

              {conversation && visitedTabs.includes('trace') && (
                <div className="workbench-pane" hidden={workspaceTab !== 'trace'}>
                  {diagnosticRunId ? (
                    <RunDiagnostics key={diagnosticRunId} initialRunId={diagnosticRunId} userMode onClose={() => setDiagnosticRunId(null)} />
                  ) : (
                    <TrajectoryLedger
                      key={identity?.id + ':' + activeId}
                      conversation={conversation}
                      onOpen={artifact => { void resource.openArtifact(artifact) }}
                      onDetails={setDiagnosticRunId}
                      targetId={traceTarget?.id}
                      targetToken={traceTarget?.token}
                      onRetry={id => void actions.retryRun(id)}
                      onStop={actions.requestStopRun}
                      onGoConfirm={() => setWorkspaceTab('conversation')}
                      canOperate={identity?.role === 'user'}
                      busy={!!actions.actionBusy}
                      liveEvents={stream.liveEvents}
                    />
                  )}
                </div>
              )}
            </div>

            {newReplies && workspaceTab === 'conversation' && (
              <div className="new-replies-bar">
                <button
                  className="button-secondary"
                  onClick={() => {
                    setNewReplies(false)
                    stickToBottom.current = true
                    requestAnimationFrame(() => scrollConversationToEnd('smooth'))
                  }}
                >
                  有新回复 · 点击查看
                </button>
              </div>
            )}

            <ComposerRegion
              hidden={workspaceTab !== 'conversation'}
              hintState={hintState}
              hintedRun={hintedRun}
              activeRun={activeRun}
              latestProgress={stream.latestProgress}
              identity={identity}
              actionBusy={actions.actionBusy}
              onOpenRun={id => void openRun(id)}
              onRequestStopRun={actions.requestStopRun}
              composerSendBlock={composerSendBlock}
              composerNotice={sendDomain.composerNotice}
              onApplyNoticePrompt={prompt => {
                sendDomain.updateDraft(prompt)
                sendDomain.setComposerNotice(null)
              }}
              onDismissNotice={() => sendDomain.setComposerNotice(null)}
              pendingFiles={upload.pendingFiles}
              onUpdatePendingRole={upload.updatePendingRole}
              onRemovePendingFile={upload.removePendingFile}
              onUploadPending={() => void upload.uploadPending()}
              draft={sendDomain.draft}
              onDraftChange={sendDomain.updateDraft}
              onSend={() => void sendDomain.send()}
              fileInput={upload.fileInput}
              onStageFiles={upload.stageFiles}
              enumFileInput={upload.enumFileInput}
              onStageEnumFiles={upload.stageEnumFiles}
              busy={session.busy}
              uploading={upload.uploading}
              clearBusy={clearBusy}
              loading={session.loading}
              editingPending={editingGuard.editingPending}
              hasSendResolution={!!sendDomain.sendResolution}
            />
          </div>

          <ResourceWorkspacePanel
            resourceTabs={resource.resourceTabs}
            activeResource={resource.activeResource}
            resourceOpen={resource.resourceOpen}
            resourceWidth={resource.resourceWidth}
            setResourceWidth={resource.setResourceWidth}
            layoutRef={resource.layoutRef}
            workspaceTab={workspaceTab}
            onSelectTab={resource.selectResourceTab}
            onTabKeyDown={resource.resourceTabKeyDown}
            onCloseTab={resource.closeResource}
            onCollapse={resource.collapseResource}
            editGuardInResource={editGuardInResource}
            editGuard={editingGuard.editGuard}
            onDismissEditGuard={() => editingGuard.setEditGuard('')}
            identity={identity}
            activeId={activeId}
            conversation={conversation}
            loading={session.loading}
            mappingArtifact={mappingArtifact}
            mappingDraftId={resource.mappingDraftId}
            downloadId={resource.downloadId}
            downloadError={resource.downloadError}
            onDownloadMapping={id => void resource.downloadMapping(id)}
            onDraftChange={session.draftChanged}
            onPendingChange={editingGuard.pendingChanged}
            onApplyDraft={current => sendDomain.applyAndWait(current, session.viewToken.current)}
            onDiscardDraft={current => sendDomain.discardDraft(current, session.viewToken.current)}
            fieldChange={fieldChange}
            onCloseFieldChange={() => {
              resource.setFieldChangesId(null)
              resource.collapseResource()
            }}
            onRefreshFieldChange={async () => {
              sendDomain.setFieldChangeBlock('')
              if (activeId) await session.refreshActive(activeId)
            }}
            onOpenRun={id => { void openRun(id) }}
            enumViewFileId={resource.enumViewFileId}
            enumGeneration={enumGeneration}
            fillFrom={resource.fillFrom}
            fillFormNode={fillFormNode}
            onStartFill={resource.startFill}
            onCloseEnumView={() => resource.setEnumViewFileId(null)}
            fileMappingForm={fileMappingForm}
            selectedResultId={resource.selectedResultId}
            selectedArtifact={selectedArtifact}
            artifactLoading={resource.artifactLoading}
            artifactError={resource.artifactError}
            artifactContent={resource.artifactContent}
            onOpenArtifact={artifact => void resource.openArtifact(artifact)}
          />
        </div>
      </main>

      <SendResolutionDialog
        sendResolution={sendDomain.sendResolution}
        identity={identity}
        activeId={activeId}
        busy={session.busy}
        resolutionError={sendDomain.resolutionError}
        resolutionConflict={sendDomain.resolutionConflict}
        onReturnToEditing={sendDomain.returnToEditing}
        onCloseConfirmation={() => sendDomain.setSendResolution(null)}
        onResolveDraft={choice => void sendDomain.resolveSend(choice)}
        onContinueAfterDrafts={sendDomain.continueSendAfterDrafts}
        onReloadResolution={() => void sendDomain.reloadResolution()}
        onConfirmationResolved={async pending => {
          if (!session.isCurrent(pending.version, pending.id)) return
          await session.refreshActive(pending.id)
          if (!session.isCurrent(pending.version, pending.id)) return
          if (pending.beforeSend) await sendDomain.sendContent(pending.id, pending.content, pending.version)
          else sendDomain.setSendResolution(null)
        }}
      />

      {actions.confirmClear && (
        <ConfirmDialog
          title="清空业务数据"
          message="清空当前业务数据将取消活动执行和待确认事项、丢弃未应用草稿。历史文件与结果仍可查看和下载，未发送文本会保留。确认清空？"
          confirmLabel="清空"
          onConfirm={() => {
            actions.setConfirmClear(false)
            void actions.clearBusiness()
          }}
          onCancel={() => actions.setConfirmClear(false)}
        />
      )}
      {actions.confirmStop && (
        <ConfirmDialog
          title="停止执行"
          message="确认停止这次执行？已完成的正式结果会保留。"
          confirmLabel="停止执行"
          onConfirm={() => {
            const runId = actions.confirmStop!
            actions.setConfirmStop(null)
            void actions.stopRun(runId)
          }}
          onCancel={() => actions.setConfirmStop(null)}
        />
      )}
    </div>
  )
}
