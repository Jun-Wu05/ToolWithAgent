import { MappingDialog } from './MappingDialog'

// window.confirm 的统一替换外壳（#470）：复用 MappingDialog 的焦点圈、Esc 关闭与焦点还原。
// busy 期间禁用两个按钮并忽略 Esc/关闭请求（确认在途不允许关闭，与 #477 停止确认一致）。
export function ConfirmDialog({ title, message, confirmLabel = '确认', busy = false, onConfirm, onCancel }: {
  title: string
  message: string
  confirmLabel?: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return <MappingDialog title={title} onClose={() => { if (!busy) onCancel() }}>
    <p>{message}</p>
    <div className="mapping-actions">
      <button className="button-text" data-dialog-cancel onClick={onCancel} disabled={busy}>取消</button>
      <button className="button-text" onClick={onConfirm} disabled={busy}>{busy ? '处理中…' : confirmLabel}</button>
    </div>
  </MappingDialog>
}
