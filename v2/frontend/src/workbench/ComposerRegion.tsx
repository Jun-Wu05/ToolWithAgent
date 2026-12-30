import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Identity, ProgressSummary, Run } from '../api'
import { businessName, progressLabel } from '../BusinessWorkspace'
import { Icon, OverflowMenu, TaskHintBar, type OverflowItem } from '../VisualPrimitives'
import { uploadRoleLabels, type ComposerNotice, type ComposerSendBlock, type PendingUploadFile, type UploadFileRole } from './types'

// #511 O2：待上传 chip 直接纳入 composer 容器，超 5 份折叠为「+N」，点开即全量展开。
const COMPOSER_CHIP_LIMIT = 5
// 用途菜单项保持三值契约文案不变（auto/primary/enum_mapping）；chip 上的小标签用短文案。
const UPLOAD_ROLE_MENU_LABELS: Record<UploadFileRole, string> = {
  auto: '自动识别',
  primary: '日志或规则主数据',
  enum_mapping: '枚举映射附件',
}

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
  const [chipsExpanded, setChipsExpanded] = useState(false)
  // U5 #546：输入坞 textarea 聚焦态——提示文字只在聚焦且有内容时显示（见 .composer-hint）。
  const [composerFocused, setComposerFocused] = useState(false)
  const roleLocked = busy || uploading || clearBusy || loading
  // #511 O2：仅附件无文本时发送按钮变「上传」，只执行上传（#457 发送链不加拦截分支）。
  const attachmentsOnly = pendingFiles.length > 0 && !draft.trim()
  const visibleChips = chipsExpanded ? pendingFiles : pendingFiles.slice(0, COMPOSER_CHIP_LIMIT)
  const hiddenChipCount = pendingFiles.length - visibleChips.length
  const hintDescription =
    latestProgress && hintedRun && latestProgress.runId === hintedRun.id
      ? hintedRun.status === 'running' && latestProgress.summary.phase === 'completed'
        ? '正在整理并发布结果'
        : progressLabel(latestProgress.summary)
      : undefined

  const chipKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    // 焦点在 chip 内层按钮上时放行原生行为，只在焦点正落 chip 本体时接管。
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.querySelector<HTMLButtonElement>('.overflow-toggle')?.click()
    } else if (event.key === 'Delete') {
      event.preventDefault()
      onRemovePendingFile(index)
    }
  }

  const textareaDisabled = busy || clearBusy || loading || hasSendResolution
  // U5 #546：发送钮三态——运行中（activeRun 存在且 user 身份，且非请求在途 / 清数据 / 会话加载）主按钮位变「停止」，
  // 复用既有 requestStopRun →「停止执行」确认弹窗，不新增取消链路；Enter 发送链不变（#478 拦截顺序不动）。
  // TaskHintBar 内「停止」文字钮随之退场，停止入口统一到发送钮位（轨迹页 onStop 入口不变）。
  const runningStop =
    !!activeRun && identity?.role === 'user' && !busy && !uploading && !clearBusy && !loading
  const sendLabel = runningStop
    ? '停止执行'
    : busy
      ? '处理中…'
      : uploading
        ? '上传校验中…'
        : attachmentsOnly
          ? '上传'
          : '发送'
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  // U5 #546：textarea 随内容增高（1 行起步，6 行封顶后内滚，见 .composer textarea 的 max-height: 142px）；
  // 先归 auto 再取 scrollHeight，保证删除内容时能正确收缩。宽度变化（面板拖宽、视口缩放）会改变折行，
  // 经 ResizeObserver 一并重算，避免旧高度裁切内容；只认宽度变化，高度本身的变化不触发（防环）。
  // jsdom 无 ResizeObserver（scrollHeight 恒为 0），宽度自适应仅浏览器生效，不影响断言。
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver(entries => {
      const width = entries[0].contentRect.width
      if (Math.abs(width - lastWidth) < 0.5) return
      lastWidth = width
      fit()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [draft])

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

      <div className="composer">
        {pendingFiles.length > 0 && (
          <div className="composer-chips" aria-label="待上传文件">
            {visibleChips.map((item, index) => {
              const roleItems: OverflowItem[] = (['auto', 'primary', 'enum_mapping'] as const).map(role => ({
                key: role,
                label: UPLOAD_ROLE_MENU_LABELS[role],
                onSelect: () => onUpdatePendingRole(index, role),
                disabled: roleLocked,
              }))
              return (
                <div
                  className="composer-chip"
                  key={item.file.name + ':' + index}
                  role="group"
                  tabIndex={0}
                  aria-label={'待上传 ' + item.file.name}
                  title={item.file.name}
                  onKeyDown={event => chipKeyDown(event, index)}
                >
                  <span className="composer-chip-name">{item.file.name}</span>
                  <span className="composer-chip-role">{uploadRoleLabels[item.role]}</span>
                  <OverflowMenu label={item.file.name + ' 用途'} items={roleItems} />
                  <button
                    type="button"
                    className="composer-chip-remove"
                    aria-label={'移除 ' + item.file.name}
                    onClick={() => onRemovePendingFile(index)}
                    disabled={busy || uploading || clearBusy}
                  >
                    ×
                  </button>
                </div>
              )
            })}
            {hiddenChipCount > 0 && (
              <button
                type="button"
                className="composer-chip-more"
                aria-label={'展开其余 ' + hiddenChipCount + ' 份待传文件'}
                onClick={() => setChipsExpanded(true)}
              >
                +{hiddenChipCount}
              </button>
            )}
          </div>
        )}
        <div className="composer-row">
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
            aria-label="添加文件"
            title="添加文件"
            onClick={() => fileInput.current?.click()}
            disabled={!canSend || busy || uploading || clearBusy || loading}
          >
            <Icon name="plus" size={16} />
          </button>
          <textarea
            ref={textareaRef}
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
            onFocus={() => setComposerFocused(true)}
            onBlur={() => setComposerFocused(false)}
            onPaste={event => {
              // U5 #546：粘贴文件直接进入待上传清单；身份与禁用守卫与拖拽（App.tsx）一致，
              // 上传中（uploading）同样拒绝——在途批次按既有快照上传，新暂存只会滞留到下一轮。
              const files = event.clipboardData?.files
              if (files && files.length > 0 && identity?.role === 'user' && !textareaDisabled && !uploading) {
                event.preventDefault()
                onStageFiles(files)
              }
            }}
            rows={1}
            disabled={textareaDisabled}
          />
          {composerFocused && draft.trim() && (
            <span className="composer-hint">Enter 发送 · Shift+Enter 换行</span>
          )}
          <button
            className="button-primary send-button"
            aria-label={sendLabel}
            title={sendLabel}
            onClick={runningStop ? () => onRequestStopRun(activeRun.id) : attachmentsOnly ? onUploadPending : onSend}
            disabled={runningStop ? !!actionBusy : !(draft.trim() || pendingFiles.length > 0) || !canSend || busy || uploading || clearBusy || loading || editingPending || hasSendResolution}
          >
            <Icon name={runningStop ? 'stop' : 'arrow-up'} size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}
