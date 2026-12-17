import { useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { api, type ApiError, type Conversation, type FieldMappingArtifact, type Identity, type MappingDraft, type MappingDraftSummary, type Run } from '../api'
import { unresolvedDrafts, type ComposerNotice, type ComposerSendBlock, type PendingUploadFile, type ResourceTab, type SendResolution } from './types'

export function useEditingGuard() {
  const [editingPending, setEditingPending] = useState(false)
  const editingPendingRef = useRef(false)
  const [editGuard, setEditGuard] = useState('')

  const pendingChanged = (value: boolean) => {
    editingPendingRef.current = value
    setEditingPending(value)
    if (!value) setEditGuard('')
  }

  const resetEditingGuard = () => {
    setEditingPending(false)
    editingPendingRef.current = false
    setEditGuard('')
  }

  return {
    editingPending,
    editingPendingRef,
    editGuard,
    setEditGuard,
    pendingChanged,
    resetEditingGuard,
  }
}

type UseSendResolutionParams = {
  viewToken: MutableRefObject<number>
  isCurrent: (version: number, id?: string) => boolean
  identity: Identity | null
  activeId: string | null
  conversation: Conversation | null
  setConversation: Dispatch<SetStateAction<Conversation | null>>
  busy: boolean
  setBusy: Dispatch<SetStateAction<boolean>>
  clearBusy: boolean
  uploading: boolean
  pendingFiles: PendingUploadFile[]
  uploadStaged: (version: number, items?: PendingUploadFile[], withText?: boolean) => Promise<{ id: string; detail: Conversation } | null>
  ensureConversation: (version: number) => Promise<string | null>
  refreshActive: (id: string) => Promise<Conversation | undefined>
  draftChanged: (next: MappingDraft) => void
  setError: Dispatch<SetStateAction<string>>
  editingGuard: ReturnType<typeof useEditingGuard>
  setMappingId: (id: string | null) => boolean
  setMappingDraftId: Dispatch<SetStateAction<string | undefined>>
  setFieldChangesId: (id: string | null) => void
  openResource: (tab: ResourceTab) => boolean
  onMessageSent: () => void
}

export function useSendResolution({
  viewToken,
  isCurrent,
  identity,
  activeId,
  conversation,
  setConversation,
  busy,
  setBusy,
  clearBusy,
  uploading,
  pendingFiles,
  uploadStaged,
  ensureConversation,
  refreshActive,
  draftChanged,
  setError,
  editingGuard,
  setMappingId,
  setMappingDraftId,
  setFieldChangesId,
  openResource,
  onMessageSent,
}: UseSendResolutionParams) {
  const [draft, setDraft] = useState('')
  const draftRef = useRef('')
  const [sendResolution, setSendResolution] = useState<SendResolution | null>(null)
  const [resolutionError, setResolutionError] = useState('')
  const [resolutionConflict, setResolutionConflict] = useState(false)
  const applyReceipts = useRef(new Map<string, { revision: number; key: string }>())
  const [fieldChangeBlock, setFieldChangeBlock] = useState('')
  const [composerNotice, setComposerNotice] = useState<ComposerNotice | null>(null)

  const updateDraft = (value: string) => {
    setDraft(value)
    draftRef.current = value
  }

  const resetSendState = () => {
    setSendResolution(null)
    editingGuard.resetEditingGuard()
    setFieldChangeBlock('')
    setComposerNotice(null)
    setResolutionError('')
    setResolutionConflict(false)
  }

  const applyAndWait = async (initial: MappingDraft, version: number): Promise<MappingDraft | null> => {
    const id = initial.conversation_id
    if (!isCurrent(version, id)) return null
    let current = initial
    if (current.status !== 'applying') {
      let receipt = applyReceipts.current.get(current.id)
      if (!receipt || receipt.revision !== current.revision) {
        receipt = { revision: current.revision, key: crypto.randomUUID() }
        applyReceipts.current.set(current.id, receipt)
      }
      const result = await api.applyMappingDraft(current.id, current.revision, receipt.key)
      if (!isCurrent(version, id)) return null
      current = result.draft
      draftChanged(current)
      await refreshActive(id)
    }
    if (!isCurrent(version, id)) return null
    while (current.status === 'applying') {
      if (!current.apply_run_id) throw new Error('应用执行信息不完整，请重新加载草稿。')
      const queriedRun = current.apply_run_id
      const [run, next] = await Promise.all([api.run(queriedRun), api.mappingDraft(current.id)])
      if (!isCurrent(version, id)) return null
      if (next.revision !== initial.revision) {
        throw Object.assign(new Error('草稿已更新，已停止等待旧版本。请重新加载草稿。'), { code: 'draft_revision_conflict' })
      }
      current = next
      draftChanged(current)
      // REST reads can straddle the atomic publication transaction. The applied
      // Draft is the publication receipt; an earlier queued Run read is harmless.
      if (current.apply_run_id && current.apply_run_id !== queriedRun) continue
      if (current.status === 'applied' && current.applied_artifact_id && current.apply_run_id === queriedRun) break
      if (run.status === 'succeeded') {
        if (current.status !== 'applying') throw new Error('尚未确认正式结果发布，请重新查询应用结果。')
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (!isCurrent(version, id)) return null
        continue
      }
      if (run.status === 'failed' || run.status === 'cancelled') {
        applyReceipts.current.delete(current.id)
        await refreshActive(id)
        throw Object.assign(new Error(run.error_message || '修改未应用，草稿和旧正式结果已保留。'), { mappingDraft: current })
      }
      if (current.status !== 'applying') {
        throw Object.assign(new Error('修改未应用，草稿已恢复，请检查后重试。'), { mappingDraft: current })
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
      if (!isCurrent(version, id)) return null
    }
    if (current.status !== 'applied' || !current.applied_artifact_id) {
      throw new Error('没有可确认的新正式结果，请重新加载草稿。')
    }
    await refreshActive(id)
    return isCurrent(version, id) ? current : null
  }

  const discardDraft = async (current: MappingDraft, version: number) => {
    if (!isCurrent(version, current.conversation_id)) return null
    const next = await api.discardMappingDraft(current.id, current.revision)
    if (!isCurrent(version, current.conversation_id)) return null
    draftChanged(next)
    await refreshActive(current.conversation_id)
    return isCurrent(version, current.conversation_id) ? next : null
  }

  const interceptBeforeSend = (source: Conversation | null, id: string, content: string, version: number): boolean => {
    const remaining = unresolvedDrafts(source?.drafts)
    if (remaining.length) {
      setSendResolution({ kind: 'draft', id, content, version, drafts: remaining })
      setResolutionError('')
      return true
    }
    const pendingFields = source?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
    if (pendingFields) {
      setFieldChangesId(pendingFields.run_id)
      setFieldChangeBlock('消息尚未发送，请先处理当前字段变更。')
      return true
    }
    const waiting = source?.runs.find(
      run => run.status === 'waiting_confirmation' && !source?.field_changes?.some(item => item.run_id === run.id)
    )
    if (waiting) {
      setSendResolution({ kind: 'confirmation', id, content, version, run: waiting, beforeSend: true })
      return true
    }
    return false
  }

  const sendContent = async (id: string, content: string, version: number) => {
    if (!isCurrent(version, id) || editingGuard.editingPendingRef.current) return
    try {
      await api.sendMessage(id, content)
      if (!isCurrent(version, id)) return
      // #513 自动命名：首条文字消息发送成功且标题仍是后端默认「新会话」时，以前 20 字命名；
      // 手动改过名（≠默认值）不覆盖；纯文件上传不经 sendContent，天然不触发。
      // 命名经 setConversation updater 读实时态（发送中 ensureConversation 刚建会话时渲染闭包里的
      // conversation 还是 null）；失败静默保持默认标题，下一次文字发送重试。
      const liveTitle = await new Promise<string | null>(resolve => {
        setConversation(current => { resolve(current?.title ?? null); return current })
      })
      if (liveTitle === '新会话') {
        try {
          await api.renameConversation(id, content.trim().slice(0, 20))
        } catch {
          // 命名失败不阻断发送链路；下方 refreshActive 照常刷新明细与列表。
        }
      }
      updateDraft('')
      setSendResolution(null)
      setResolutionError('')
      setComposerNotice(null)
      setFieldChangeBlock('')
      await refreshActive(id)
      if (isCurrent(version, id)) onMessageSent()
    } catch (caught) {
      if (!isCurrent(version, id)) return
      const code = (caught as ApiError).code
      if (code === 'draft_resolution_required') {
        const detail = await api.conversation(id)
        if (!isCurrent(version, id)) return
        setConversation(detail)
        setSendResolution({ kind: 'draft', id, content, version, drafts: unresolvedDrafts(detail.drafts) })
        setResolutionError('还有未应用的修改，请选择如何处理后继续发送。')
      } else if (code === 'field_preview_resolution_required') {
        // #496 D1：拦截弹窗让位——字段变更就近拦截条在 composer 呈现，不再被未关闭的弹窗遮住。
        setSendResolution(null)
        const detail = await refreshActive(id)
        if (!isCurrent(version, id)) return
        const locate = (source: Conversation | null) => source?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
        let pending = locate(detail ?? null)
        if (!pending) {
          // #496 C8：拦截刷新被更快刷新取代时 detail 为空——回退读当前会话态再定位，「查看变更」入口不丢失。
          pending = await new Promise(resolve => {
            setConversation(current => { resolve(locate(current)); return current })
          })
        }
        if (pending && isCurrent(version, id)) setFieldChangesId(pending.run_id)
        setFieldChangeBlock('请先查看字段变更，应用或取消后再发送。')
      } else if (code === 'confirmation_resolution_required') {
        const detail = await api.conversation(id)
        if (!isCurrent(version, id)) return
        setConversation(detail)
        const run = detail.runs.find(item => item.status === 'waiting_confirmation')
        if (run) setSendResolution({ kind: 'confirmation', id, content, version, run, beforeSend: true })
        else throw caught
      } else {
        throw caught
      }
    }
  }

  const send = async (input?: string) => {
    let content = (input ?? draftRef.current).trim()
    const version = viewToken.current
    if (!content || busy || clearBusy || uploading || sendResolution || editingGuard.editingPendingRef.current) return
    setError('')
    try {
      // #457：发送即携带——暂存文件自动「上传→等校验完成」再发消息；期间 busy 未置位，输入区保持可编辑，
      // 发送内容取等待后的最新草稿（draftRef），等待期间补打的内容不丢。
      // #529：走到这里必然有文本随行（草稿已非空），上传带 with_text 让校验完成后不再插播引导语。
      let fresh: Conversation | null = null
      if (pendingFiles.length) {
        const staged = await uploadStaged(version, pendingFiles, true)
        if (!staged) return
        fresh = staged.detail
        if (!input) {
          content = draftRef.current.trim()
          if (!content) return
        }
      }
      setBusy(true)
      const id = await ensureConversation(version)
      if (!id || !isCurrent(version, id)) return
      if (interceptBeforeSend(fresh ?? conversation, id, content, version)) return
      await sendContent(id, content, version)
    } catch (caught) {
      if (isCurrent(version)) {
        if (input) {
          setDraft(current => current || content)
          draftRef.current = draftRef.current || content
        }
        setError(caught instanceof Error ? caught.message : '消息发送失败。')
      }
    } finally {
      if (isCurrent(version)) setBusy(false)
    }
  }

  const resolveSend = async (choice: 'apply' | 'discard') => {
    if (sendResolution?.kind !== 'draft' || busy || resolutionConflict) return
    const { id, content, version } = sendResolution
    const target = sendResolution.drafts[0]
    if (!target || !isCurrent(version, id)) return
    setBusy(true)
    setResolutionError('')
    try {
      const current = await api.mappingDraft(target.id)
      if (!isCurrent(version, id)) return
      if (
        current.id !== target.id ||
        current.conversation_id !== id ||
        current.conversation_id !== target.conversation_id ||
        current.base_artifact_id !== target.base_artifact_id ||
        current.revision !== target.revision
      ) {
        throw Object.assign(new Error('草稿已更新，已停止处理。请重新加载草稿状态后确认。'), { code: 'draft_revision_conflict' })
      }
      if (current.status === 'active' || current.status === 'applying') {
        const resolved = choice === 'apply' ? await applyAndWait(current, version) : await discardDraft(current, version)
        if (!resolved || !isCurrent(version, id)) return
      }
      const detail = await api.conversation(id)
      if (!isCurrent(version, id)) return
      setConversation(detail)
      const remaining = unresolvedDrafts(detail.drafts)
      if (remaining.length) {
        setSendResolution({ kind: 'draft', id, content, version, drafts: remaining })
      } else {
        setSendResolution({ kind: 'draft', id, content, version, drafts: [] })
        setMappingId(null)
        setMappingDraftId(undefined)
        await sendContent(id, content, version)
      }
    } catch (caught) {
      if (isCurrent(version, id)) {
        setResolutionError(caught instanceof Error ? caught.message : '草稿处理失败，消息尚未发送。')
        if ((caught as ApiError).code === 'draft_revision_conflict') setResolutionConflict(true)
      }
    } finally {
      if (isCurrent(version, id)) setBusy(false)
    }
  }

  const reloadResolution = async () => {
    if (sendResolution?.kind !== 'draft' || busy) return
    const { id, content, version } = sendResolution
    setBusy(true)
    try {
      const detail = await api.conversation(id)
      if (!isCurrent(version, id)) return
      setConversation(detail)
      setSendResolution({ kind: 'draft', id, content, version, drafts: unresolvedDrafts(detail.drafts) })
      setResolutionError('')
      setResolutionConflict(false)
    } catch (caught) {
      if (isCurrent(version, id)) setResolutionError(caught instanceof Error ? caught.message : '草稿状态加载失败。')
    } finally {
      if (isCurrent(version, id)) setBusy(false)
    }
  }

  const returnToEditing = () => {
    if (sendResolution?.kind !== 'draft' || busy) return
    const next = sendResolution.drafts[0]
    setSendResolution(null)
    setResolutionError('')
    setResolutionConflict(false)
    if (next) {
      setMappingId(next.base_artifact_id)
      setMappingDraftId(next.id)
    }
  }

  const continueSendAfterDrafts = () => {
    if (sendResolution?.kind !== 'draft') return
    const pending = sendResolution
    setSendResolution(null)
    setBusy(true)
    void sendContent(pending.id, pending.content, pending.version)
      .catch(caught => {
        if (isCurrent(pending.version, pending.id)) setError(caught instanceof Error ? caught.message : '消息发送失败。')
      })
      .finally(() => {
        if (isCurrent(pending.version, pending.id)) setBusy(false)
      })
  }

  // #478 W8：发送拦截链合并为 composer 上方单一就近提示条（形态 1），按拦截优先级至多呈现 1 条，
  // 清晰告知「为何未发出 / 为何受阻」与「下一步点什么」；需阻断选择后自动续发的场景走单一弹窗（形态 2）。
  const computeComposerSendBlock = ({
    resourceOpen,
    activeResource,
    mappingArtifact,
    liveDrafts,
    fieldChangeRunId,
    waitingRun,
  }: {
    resourceOpen: boolean
    activeResource: ResourceTab
    mappingArtifact: FieldMappingArtifact | undefined
    liveDrafts: MappingDraftSummary[]
    fieldChangeRunId: string | undefined
    waitingRun: Run | undefined
  }): ComposerSendBlock | null => {
    if (sendResolution) return null
    const editGuardInResource = !!editingGuard.editGuard && resourceOpen && activeResource === 'mapping'
    if (editingGuard.editingPending) {
      const reason = editingGuard.editGuard && !editGuardInResource ? editingGuard.editGuard : '消息暂不可发送：请先完成或取消当前字段修改。'
      return {
        kind: 'editing_pending',
        reason,
        actionLabel: !resourceOpen && mappingArtifact ? '打开字段编辑' : undefined,
        onAction: !resourceOpen && mappingArtifact ? () => { openResource('mapping') } : undefined,
        onDismiss: editingGuard.editGuard && !editGuardInResource ? () => editingGuard.setEditGuard('') : undefined,
      }
    }
    if (identity?.role !== 'user') return null
    if (liveDrafts.length > 0) {
      const changedTotal = liveDrafts.reduce((sum, item) => sum + item.changed_count, 0)
      return {
        kind: 'draft',
        reason: `当前有 ${changedTotal} 处未应用的映射草稿，发送新消息前需先应用或丢弃。`,
        actionLabel: '处理映射草稿',
        onAction: () => {
          const pendingText = draftRef.current.trim()
          if (pendingText && activeId) {
            setSendResolution({ kind: 'draft', id: activeId, content: pendingText, version: viewToken.current, drafts: liveDrafts })
            setResolutionError('')
          } else {
            const first = liveDrafts[0]
            if (setMappingId(first.base_artifact_id)) setMappingDraftId(first.id)
          }
        },
        onDismiss: undefined,
      }
    }
    const pendingFieldChange = conversation?.field_changes?.find(item => ['ready', 'applying'].includes(item.status))
    if (fieldChangeBlock || pendingFieldChange) {
      const previewVisible =
        resourceOpen &&
        activeResource === 'results' &&
        !!fieldChangeRunId &&
        (!pendingFieldChange || fieldChangeRunId === pendingFieldChange.run_id)
      return {
        kind: 'field_changes',
        reason: fieldChangeBlock || '当前有待处理的字段变更，发送新消息前需先应用或取消。',
        actionLabel: pendingFieldChange && !previewVisible ? '打开变更预览' : undefined,
        onAction: pendingFieldChange && !previewVisible ? () => setFieldChangesId(pendingFieldChange.run_id) : undefined,
        onDismiss: fieldChangeBlock ? () => setFieldChangeBlock('') : undefined,
      }
    }
    if (waitingRun && activeId) {
      return {
        kind: 'confirmation',
        reason: '当前有待确认的执行方案，发送新消息前需先确认或取消。',
        actionLabel: '去确认执行方案',
        onAction: () => {
          const pendingText = draftRef.current.trim()
          setSendResolution({
            kind: 'confirmation',
            id: activeId,
            content: pendingText,
            version: viewToken.current,
            run: waitingRun,
            beforeSend: !!pendingText,
          })
        },
        onDismiss: undefined,
      }
    }
    return null
  }

  return {
    draft,
    draftRef,
    updateDraft,
    sendResolution,
    setSendResolution,
    resolutionError,
    setResolutionError,
    resolutionConflict,
    setResolutionConflict,
    fieldChangeBlock,
    setFieldChangeBlock,
    composerNotice,
    setComposerNotice,
    resetSendState,
    applyAndWait,
    discardDraft,
    sendContent,
    send,
    resolveSend,
    reloadResolution,
    returnToEditing,
    continueSendAfterDrafts,
    computeComposerSendBlock,
  }
}
