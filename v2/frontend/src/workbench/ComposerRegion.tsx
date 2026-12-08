import type { RefObject } from 'react'
import type { Identity, ProgressSummary, Run } from '../api'
import { businessName, progressLabel } from '../BusinessWorkspace'
import { Icon, TaskHintBar } from '../VisualPrimitives'
import type { ComposerNotice, ComposerSendBlock, PendingUploadFile, UploadFileRole } from './types'

type ComposerRegionProps = {
  hidden: boolean
  hintState: 'running' | 'waiting_confirmation' | 'failed' | null
  hintedRun: Run | undefined
  activeRun: Run | undefined
  latestProgress: { runId: string; summary: ProgressSummary } | null
  identity: Identity | null
  actionBusy: string | null
  onOpenRun: (runId: string) => void
  onRequestStopRun: (runId: string) => void
  composerSendBlock: ComposerSendBlock | null
  composerNotice: ComposerNotice | null
  onApplyNoticePrompt: (prompt: string) => void
  onDismissNotice: () => void
  pendingFiles: PendingUploadFile[]
  onUpdatePendingRole: (index: number, role: UploadFileRole) => void
  onRemovePendingFile: (index: number) => void
  onUploadPending: () => void
  onClearPendingFiles: () => void
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  fileInput: RefObject<HTMLInputElement>
  onStageFiles: (files: FileList | null) => void
  enumFileInput: RefObject<HTMLInputElement>
  onStageEnumFiles: (files: FileList | null) => void
  busy: boolean
  uploading: boolean
  clearBusy: boolean
  loading: boolean
  editingPending: boolean
  hasSendResolution: boolean
}

export function ComposerRegion({
  hidden,
  hintState,
  hintedRun,
  activeRun,
  latestProgress,
  identity,
  actionBusy,
  onOpenRun,
  onRequestStopRun,
  composerSendBlock,
  composerNotice,
  onApplyNoticePrompt,
  onDismissNotice,
  pendingFiles,
  onUpdatePendingRole,
  onRemovePendingFile,
  onUploadPending,
  onClearPendingFiles,
  draft,
  onDraftChange,
  onSend,
  fileInput,
  onStageFiles,
  enumFileInput,
  onStageEnumFiles,
  busy,
  uploading,
  clearBusy,
  loading,
  editingPending,
  hasSendResolution,
}: ComposerRegionProps) {
  const canSend = identity?.role === 'user'
  const hintDescription =
    latestProgress && hintedRun && latestProgress.runId === hintedRun.id
      ? hintedRun.status === 'running' && latestProgress.summary.phase === 'completed'
        ? '正在整理并发布结果'
        : progressLabel(latestProgress.summary)
      : undefined

  return (
    <div className="composer-region" hidden={hidden}>
      {/* #496 D3：非用户身份为只读观察——禁用发送入口并就近说明，不再让发送静默失败。 */}
      {identity && !canSend && (
        <div className="inline-notice inline-notice-info composer-inline-notice" role="status" data-readonly-notice="true">
          <span>{identity.role === 'developer' ? '开发者身份为只读观察，发送与上传仅对用户身份开放。' : '管理员身份为只读观察，发送与上传仅对用户身份开放。'}</span>
        </div>
      )}
      <TaskHintBar
        state={hintState}
        status={hintedRun?.status}
        title={hintedRun ? businessName(hintedRun.kind || '') : ''}
        description={hintDescription}
      >
        {hintedRun && (
          <button className="button-text" onClick={() => onOpenRun(hintedRun.id)}>
            {hintState === 'failed' ? '查看失败原因' : '查看执行详情'}
          </button>
        )}
        {activeRun && hintedRun?.id === activeRun.id && identity?.role === 'user' && (
          <button className="button-text" onClick={() => onRequestStopRun(activeRun.id)} disabled={!!actionBusy}>
            停止
          </button>
        )}
      </TaskHintBar>

      {composerSendBlock && (
        <div
          className="inline-notice inline-notice-warning composer-inline-notice composer-send-block"
          role="status"
          data-send-block={composerSendBlock.kind}
        >
          <span>{composerSendBlock.reason}</span>
          <span className="inline-notice-actions">
            {composerSendBlock.actionLabel && composerSendBlock.onAction && (
              <button type="button" className="button-text" onClick={composerSendBlock.onAction}>
                {composerSendBlock.actionLabel}
              </button>
            )}
            {composerSendBlock.onDismiss && (
              <button type="button" className="button-text" aria-label="关闭提示" onClick={composerSendBlock.onDismiss}>
                关闭
              </button>
            )}
          </span>
        </div>
      )}

      {composerNotice && !composerSendBlock && (
        <div className="inline-notice inline-notice-info composer-inline-notice" role="status">
          <span>{composerNotice.text}</span>
          <span className="inline-notice-actions">
            {composerNotice.prompt && (
              <button type="button" className="button-text" onClick={() => onApplyNoticePrompt(composerNotice.prompt!)}>
                填入输入框
              </button>
            )}
            <button type="button" className="button-text" aria-label="关闭提示" onClick={onDismissNotice}>
              关闭
            </button>
          </span>
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div className="upload-staging" aria-label="待上传文件">
          {pendingFiles.map((item, index) => (
            <div className="upload-staging-row" key={item.file.name + ':' + index}>
              <strong className="upload-staging-name">{item.file.name}</strong>
              <label>
                用途
                <select
                  aria-label={item.file.name + ' 用途'}
                  value={item.role}
                  onChange={event => onUpdatePendingRole(index, event.target.value as UploadFileRole)}
                  disabled={busy || uploading || clearBusy || loading}
                >
                  <option value="auto">自动识别</option>
                  <option value="primary">日志或规则主数据</option>
                  <option value="enum_mapping">枚举映射附件</option>
                </select>
              </label>
              <button
                type="button"
                className="button-text"
                aria-label={'移除 ' + item.file.name}
                onClick={() => onRemovePendingFile(index)}
                disabled={busy || uploading || clearBusy}
              >
                移除
              </button>
            </div>
          ))}
          <div className="upload-staging-actions">
            <button
              className="button-secondary"
              onClick={onUploadPending}
              disabled={busy || uploading || clearBusy || loading}
            >
              {busy || uploading ? '上传中…' : '上传 ' + pendingFiles.length + ' 份'}
            </button>
            <button
              className="button-text"
              onClick={onClearPendingFiles}
              disabled={busy || uploading || clearBusy || loading}
            >
              清空待传
            </button>
            <span className="composer-hint">用途自动识别（映射表归附件，其余归主数据），可逐份调整</span>
          </div>
        </div>
      )}

      <div className="composer">
        <textarea
          aria-label="消息内容"
          placeholder="描述要处理的日志、字段或规则…"
          value={draft}
          onChange={event => onDraftChange(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              onSend()
            }
          }}
          rows={2}
          disabled={busy || clearBusy || loading || hasSendResolution}
        />
        <div className="composer-toolbar">
          <div>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              aria-label="选择文件"
              onChange={event => onStageFiles(event.target.files)}
            />
            {/* #496 E1：映射附件专用选择器，选择即钉 enum_mapping。 */}
            <input
              ref={enumFileInput}
              type="file"
              multiple
              hidden
              aria-label="选择映射附件"
              onChange={event => onStageEnumFiles(event.target.files)}
            />
            <button
              className="attach-button"
              onClick={() => fileInput.current?.click()}
              disabled={!canSend || busy || uploading || clearBusy || loading}
            >
              <Icon name="plus" size={13} /> 添加文件
            </button>
            <span className="composer-hint">Enter 发送 · Shift+Enter 换行</span>
          </div>
          <button
            className="button-primary send-button"
            onClick={onSend}
            disabled={!draft.trim() || !canSend || busy || uploading || clearBusy || loading || editingPending || hasSendResolution}
          >
            {busy ? '处理中…' : uploading ? '上传校验中…' : '发送'}
          </button>
        </div>
      </div>
    </div>
  )
}
