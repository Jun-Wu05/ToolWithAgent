import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { api, saveDownload, type ClassificationArtifact, type FileRecord, type MappingInput, type Message, type OperationInput, type Suggestion } from '../api'
import type { MappingSource, SceneTemplate, SourceFields } from './types'
import type { useConversationSession } from './useConversationSession'
import type { useResourceWorkspace } from './useResourceWorkspace'
import type { useEditingGuard, useSendResolution } from './useSendResolution'
import type { useUploadStaging } from './useUploadStaging'

type UseConversationActionsParams = {
  session: ReturnType<typeof useConversationSession>
  resource: ReturnType<typeof useResourceWorkspace>
  upload: ReturnType<typeof useUploadStaging>
  sendDomain: ReturnType<typeof useSendResolution>
  editingGuard: ReturnType<typeof useEditingGuard>
  clearBusy: boolean
  setClearBusy: Dispatch<SetStateAction<boolean>>
  openRun: (runId: string) => Promise<void>
}

export function useConversationActions({
  session,
  resource,
  upload,
  sendDomain,
  editingGuard,
  clearBusy,
  setClearBusy,
  openRun,
}: UseConversationActionsParams) {
  const [clearError, setClearError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmStop, setConfirmStop] = useState<string | null>(null)
  const clearReceipt = useRef<{ id: string; key: string } | null>(null)
  // #496 E2：clearBusy 的 ref 镜像——异步载入过程中复查，state 闭包读不到最新值。
  const clearBusyRef = useRef(clearBusy)
  clearBusyRef.current = clearBusy

  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [featureFields, setFeatureFields] = useState<Record<string, string>>({})
  const [dismissedParamRuns, setDismissedParamRuns] = useState<string[]>([])
  const exportReceipt = useRef<{ payload: string; key: string } | null>(null)

  const resetActionState = () => {
    clearReceipt.current = null
    setClearBusy(false)
    setClearError('')
    setActionBusy(null)
  }

  const submitInlineMapping = async (source: MappingSource, fields: SourceFields) => {
    if (!session.activeId || session.identity?.role !== 'user') return
    const input: MappingInput = { ...fields, file_id: source.id }
    await api.fieldMapping(session.activeId, input, crypto.randomUUID())
    await session.refreshActive(session.activeId)
  }

  // #470：确认文案收进 ConfirmDialog；触发器只开弹窗，用户确认后才执行。
  const requestClearBusiness = () => {
    if (!session.activeId || session.identity?.role !== 'user' || clearBusy || session.busy) return
    setConfirmClear(true)
  }

  const clearBusiness = async () => {
    if (!session.activeId || session.identity?.role !== 'user' || clearBusy || session.busy) return
    const version = session.viewToken.current
    const id = session.activeId
    if (clearReceipt.current?.id !== id) clearReceipt.current = { id, key: crypto.randomUUID() }
    setClearBusy(true)
    setClearError('')
    try {
      await api.sendMessage(id, '清空数据', clearReceipt.current.key)
      if (!session.isCurrent(version, id)) return
      sendDomain.resetSendState()
      resource.setMappingId(null)
      resource.setMappingDraftId(undefined)
      resource.setMappingSource(null)
      await session.refreshActive(id)
      if (session.isCurrent(version, id)) clearReceipt.current = null
    } catch (caught) {
      if (session.isCurrent(version, id)) {
        setClearError(caught instanceof Error ? caught.message : '清空未能启动，业务数据和未发送文本已保留。')
      }
    } finally {
      if (session.isCurrent(version, id)) setClearBusy(false)
    }
  }

  const runTemplate = async (template: SceneTemplate) => {
    if (session.busy || upload.uploading || clearBusy || session.loading || !!sendDomain.sendResolution || editingGuard.editingPendingRef.current || upload.templateBusy) return
    if (!template.sample) {
      void sendDomain.send(template.prompt)
      return
    }
    const version = session.viewToken.current
    upload.setTemplateBusy(template.title)
    session.setError('')
    try {
      if (await upload.loadSampleAsset(template.sample, version)) await sendDomain.send(template.prompt)
    } catch (caught) {
      if (session.isCurrent(version)) session.setError(caught instanceof Error ? caught.message : '示例载入失败，请重试。')
    } finally {
      upload.setTemplateBusy(null)
    }
  }

  const parseLog = async (file: FileRecord) => {
    if (!session.activeId || actionBusy || file.active === false) return
    setActionBusy(file.id)
    session.setError('')
    try {
      await api.logParse(session.activeId, file.id, featureFields[file.id]?.trim() || undefined)
      await session.refreshActive(session.activeId)
    } catch (caught) {
      session.setError(caught instanceof Error ? caught.message : '日志类型提取未能启动。')
    } finally {
      setActionBusy(null)
    }
  }

  const submitKnowledge = async (artifact: ClassificationArtifact) => {
    if (!session.activeId || actionBusy) return
    setActionBusy(artifact.id)
    session.setError('')
    try {
      await api.submitLogKnowledge(artifact.id)
      await session.refreshActive(session.activeId)
    } catch (caught) {
      session.setError(caught instanceof Error ? caught.message : '日志知识申请未能启动。')
    } finally {
      setActionBusy(null)
    }
  }

  // 导出入口规则一键直出：排队既有 export 操作 → 等完成 → 自动下载规则 TXT（#444 验收反馈）。
  // 规则文件头要求数据源产品/厂商，元数据由标准字段映射带入；未映射的会话直接指引，不发注定失败的导出。
  const exportEntryRules = async (artifact: ClassificationArtifact) => {
    if (!session.activeId || session.identity?.role !== 'user' || actionBusy) return
    const hasMapping = (session.conversation?.artifacts || []).some(item => item.kind === 'field_mapping' && 'current' in item && item.current)
    if (!hasMapping) {
      resource.setExportError({ id: artifact.id, message: '导出入口规则需要数据源产品/厂商：请先完成「标准字段映射」后重试。' })
      return
    }
    const version = session.viewToken.current
    const id = session.activeId
    const input: OperationInput = {
      step: { step_id: 'operation', type: 'export', source_ref: 'session.log_classification.entry_rules' },
      source_artifact_id: artifact.id,
    }
    const payload = JSON.stringify([id, input])
    if (exportReceipt.current?.payload !== payload) exportReceipt.current = { payload, key: crypto.randomUUID() }
    setActionBusy('export:' + artifact.id)
    resource.setExportError(null)
    try {
      const queued = await api.operation(id, input, exportReceipt.current.key)
      if (!session.isCurrent(version, id)) return
      let run = await api.run(queued.run.id)
      while (!['succeeded', 'failed', 'cancelled'].includes(run.status)) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (!session.isCurrent(version, id)) return
        run = await api.run(queued.run.id)
      }
      if (run.status !== 'succeeded') throw new Error(run.error_message || '规则导出未完成，请重试。')
      const detail = await api.conversation(id)
      if (!session.isCurrent(version, id)) return
      const produced = (detail.artifacts || []).find(item => item.kind === 'config_export' && item.run_id === queued.run.id)
      if (!produced) throw new Error('未找到导出的规则产物，请到结果与产物中查看。')
      const file = await api.mappingDownload(produced.id)
      if (session.isCurrent(version, id)) saveDownload(file)
    } catch (caught) {
      if (session.isCurrent(version, id)) {
        resource.setExportError({ id: artifact.id, message: caught instanceof Error ? caught.message : '规则导出失败，请重试。' })
      }
    } finally {
      if (session.isCurrent(version, id)) setActionBusy(null)
    }
  }

  const startMapping = async (fields: SourceFields) => {
    if (!session.activeId || !resource.mappingSource || actionBusy || session.identity?.role !== 'user') return
    const version = session.viewToken.current
    const id = session.activeId
    if (resource.mappingSource.kind === 'file' && session.conversation?.files.find(file => file.id === resource.mappingSource!.id)?.active === false) return
    const input: MappingInput = {
      ...fields,
      ...(resource.mappingSource.kind === 'file' ? { file_id: resource.mappingSource.id } : { classification_artifact_id: resource.mappingSource.id }),
    }
    const payload = JSON.stringify([id, input])
    if (resource.mappingReceipt.current?.payload !== payload) resource.mappingReceipt.current = { payload, key: crypto.randomUUID() }
    setActionBusy(resource.mappingSource.id)
    try {
      await api.fieldMapping(id, input, resource.mappingReceipt.current.key)
      if (version !== session.viewToken.current) return
      resource.setMappingSource(null)
      resource.mappingReceipt.current = null
      await session.refreshActive(id)
    } finally {
      if (version === session.viewToken.current) setActionBusy(null)
    }
  }

  const retryRun = async (runId: string) => {
    if (!session.activeId || actionBusy) return
    setActionBusy(runId)
    session.setError('')
    try {
      await api.retryRun(runId)
      await session.refreshActive(session.activeId)
    } catch (caught) {
      session.setError(caught instanceof Error ? caught.message : '重新执行失败。')
    } finally {
      setActionBusy(null)
    }
  }

  const requestStopRun = (runId: string) => {
    if (!session.activeId || actionBusy) return
    setConfirmStop(runId)
  }

  const stopRun = async (runId: string) => {
    if (!session.activeId || actionBusy) return
    setActionBusy(runId)
    session.setError('')
    try {
      const { token } = await api.cancelToken(runId)
      await api.cancelRun(runId, token)
      await session.refreshActive(session.activeId)
    } catch (caught) {
      session.setError(caught instanceof Error ? caught.message : '停止执行失败。')
    } finally {
      setActionBusy(null)
    }
  }

  const applySuggestion = (suggestion: Suggestion, message: Message) => {
    if (suggestion.type === 'prompt') {
      sendDomain.updateDraft(suggestion.text || '')
      return
    }
    if (suggestion.id === 'log_parse') {
      const file = session.conversation?.files.find(item => item.id === suggestion.file_id)
      if (file) void parseLog(file)
    } else if (suggestion.id === 'field_mapping') {
      void sendDomain.send('标准字段映射')
    } else if (suggestion.id === 'open_results' || suggestion.id === 'download') {
      const artifact =
        session.conversation?.artifacts?.find(item => item.id === suggestion.artifact_id) ||
        session.conversation?.artifacts?.[(session.conversation.artifacts?.length || 1) - 1]
      if (!artifact) return
      if (suggestion.id === 'open_results') void resource.openArtifact(artifact)
      else void resource.downloadMapping(artifact.id)
    } else if (suggestion.id === 'retry') {
      if (message.run_id) void retryRun(message.run_id)
    } else if (suggestion.id === 'open_trace') {
      if (message.run_id) void openRun(message.run_id)
    } else if (suggestion.id === 'upload_enum_attachment') {
      // #496 E1：专用附件选择器——选择即钉 enum_mapping，非映射 xlsx 由后端校验拒绝而非误归主数据。
      upload.enumFileInput.current?.click()
    } else if (suggestion.id === 'load_sample_enum') {
      // #476 J4 填充双通路：载入内置示例映射附件；#477 W5 方案 A——改 composer 上方就近轻提示（可填入/关闭）。
      // #496 E2：loadSampleAsset 内部 ref 锁去重双击；载入前后复查 clearBusy，清空竞态不落提示。
      const version = session.viewToken.current
      void (async () => {
        if (session.busy || upload.uploading || clearBusyRef.current || session.loading || upload.templateBusy) return
        try {
          const loaded = await upload.loadSampleAsset('enum', version)
          if (clearBusyRef.current || !session.isCurrent(version)) return
          if (loaded) {
            sendDomain.setComposerNotice({
              text: '示例字典已载入，发送「提取 threat_type 的枚举值」即可试跑。',
              prompt: '提取 threat_type 的枚举值',
            })
          }
        } catch (caught) {
          if (!clearBusyRef.current && session.isCurrent(version)) session.setError(caught instanceof Error ? caught.message : '示例字典载入失败，请重试。')
        }
      })()
    }
  }

  return {
    clearBusy,
    clearError,
    confirmClear,
    setConfirmClear,
    confirmStop,
    setConfirmStop,
    actionBusy,
    featureFields,
    setFeatureFields,
    dismissedParamRuns,
    setDismissedParamRuns,
    resetActionState,
    submitInlineMapping,
    requestClearBusiness,
    clearBusiness,
    runTemplate,
    parseLog,
    submitKnowledge,
    exportEntryRules,
    startMapping,
    retryRun,
    requestStopRun,
    stopRun,
    applySuggestion,
  }
}
