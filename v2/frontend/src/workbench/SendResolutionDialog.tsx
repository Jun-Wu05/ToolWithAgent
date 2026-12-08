import { useEffect, useState } from 'react'
import type { Identity } from '../api'
import { BusinessConfirmation } from '../BusinessWorkspace'
import { MappingDialog } from '../MappingDialog'
import type { SendResolution } from './types'

type SendResolutionDialogProps = {
  sendResolution: SendResolution | null
  identity: Identity | null
  activeId: string | null
  busy: boolean
  resolutionError: string
  resolutionConflict: boolean
  onReturnToEditing: () => void
  onCloseConfirmation: () => void
  onResolveDraft: (choice: 'apply' | 'discard') => void
  onContinueAfterDrafts: () => void
  onReloadResolution: () => void
  onConfirmationResolved: (pending: Extract<SendResolution, { kind: 'confirmation' }>) => Promise<void>
}

export function SendResolutionDialog({
  sendResolution,
  identity,
  activeId,
  busy,
  resolutionError,
  resolutionConflict,
  onReturnToEditing,
  onCloseConfirmation,
  onResolveDraft,
  onContinueAfterDrafts,
  onReloadResolution,
  onConfirmationResolved,
}: SendResolutionDialogProps) {
  // #496 D2：确认在途期间 Esc/关闭一律无效——轮询中断会让确认结果与消息悬挂。
  const [confirmBusy, setConfirmBusy] = useState(false)
  const confirmationRunId = sendResolution?.kind === 'confirmation' ? sendResolution.run.id : null
  useEffect(() => { setConfirmBusy(false) }, [confirmationRunId])
  if (!sendResolution) return null

  return (
    <MappingDialog
      title={
        sendResolution.kind === 'draft'
          ? '发送前处理映射草稿'
          : sendResolution.beforeSend
            ? '发送前处理执行方案'
            : '确认执行方案'
      }
      onClose={() => {
        if (sendResolution.kind === 'draft') onReturnToEditing()
        else if (!confirmBusy) onCloseConfirmation()
      }}
    >
      {sendResolution.kind === 'confirmation' ? (
        <BusinessConfirmation
          key={identity?.id + ':' + activeId + ':' + sendResolution.run.id + (sendResolution.beforeSend ? ':send' : ':direct')}
          run={sendResolution.run}
          beforeSend={sendResolution.beforeSend}
          inDialog
          onBack={onCloseConfirmation}
          onBusyChange={setConfirmBusy}
          onResolved={() => onConfirmationResolved(sendResolution)}
        />
      ) : (
        <>
          <p>
            消息尚未发送。请处理
            {sendResolution.drafts.length > 1 ? '当前草稿，再逐个处理其余草稿' : '未应用的修改'}。
          </p>
          {sendResolution.drafts[0] && (
            <p>
              {sendResolution.drafts[0].changed_count} 处修改
              {!sendResolution.drafts[0].base_current ? '，来源已过期，只能丢弃或返回查看' : ''}。
            </p>
          )}
          {resolutionError && <p role="alert" className="mapping-error">{resolutionError}</p>}
          <div className="mapping-actions">
            <button className="button-text" data-dialog-cancel onClick={onReturnToEditing} disabled={busy}>
              返回编辑
            </button>
            {sendResolution.drafts.length ? (
              <>
                <button
                  className="button-text"
                  onClick={() => onResolveDraft('apply')}
                  disabled={busy || resolutionConflict || !sendResolution.drafts[0].base_current}
                >
                  应用后发送
                </button>
                <button
                  className="button-text"
                  onClick={() => onResolveDraft('discard')}
                  disabled={busy || resolutionConflict || sendResolution.drafts[0].status === 'applying'}
                >
                  丢弃后发送
                </button>
              </>
            ) : (
              <button className="button-text" onClick={onContinueAfterDrafts}>
                继续发送
              </button>
            )}
            <button className="button-text" onClick={onReloadResolution} disabled={busy}>
              重新加载草稿状态
            </button>
          </div>
        </>
      )}
    </MappingDialog>
  )
}
