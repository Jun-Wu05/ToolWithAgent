import { useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { api, type Conversation } from '../api'
import { SAMPLE_ASSETS, uploadRoleFor, type PendingUploadFile, type UploadFileRole } from './types'

type UseUploadStagingParams = {
  viewToken: MutableRefObject<number>
  isCurrent: (version: number, id?: string) => boolean
  ensureConversation: (version: number) => Promise<string | null>
  setConversation: Dispatch<SetStateAction<Conversation | null>>
  setError: Dispatch<SetStateAction<string>>
  busy: boolean
  clearBusy: boolean
}

export function useUploadStaging({
  viewToken,
  isCurrent,
  ensureConversation,
  setConversation,
  setError,
  busy,
  clearBusy,
}: UseUploadStagingParams) {
  const [pendingFiles, setPendingFiles] = useState<PendingUploadFile[]>([])
  const [uploading, setUploading] = useState(false)
  const [templateBusy, setTemplateBusy] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const enumFileInput = useRef<HTMLInputElement>(null)
  // #496 E2：示例资产载入的原子锁——状态位在双击间隔内不可见，ref 锁才去重得了同步双击。
  const templateBusyRef = useRef(false)

  // #454：多文件暂存清单——一次选多份，按扩展名默认分派用途，确认后逐份上传。
  // #459：selected 是 input 的 live FileList，必须先物化再清空 value——
  // updater 延迟求值时（fiber 有 pending 更新，如挂载 initialize 之后）原引用已被清空，状态会静默丢失。
  const stageFiles = (selected: FileList | null, role: UploadFileRole = uploadRoleFor()) => {
    if (!selected?.length) return
    const picked = Array.from(selected, file => ({ file, role }))
    setPendingFiles(current => [...current, ...picked])
    if (fileInput.current) fileInput.current.value = ''
  }

  // #496 E1：「上传映射附件」chip 专用入口——选择即钉 enum_mapping，非映射 xlsx 由后端校验拒绝，
  // 不经 auto 嗅探误归主数据。独立 input 与手动添加互不串扰（取消选择也不残留钉住状态）。
  const stageEnumFiles = (selected: FileList | null) => {
    stageFiles(selected, 'enum_mapping')
    if (enumFileInput.current) enumFileInput.current.value = ''
  }

  const updatePendingRole = (index: number, role: UploadFileRole) => {
    setPendingFiles(current => current.map((entry, position) => (position === index ? { ...entry, role } : entry)))
  }

  const removePendingFile = (index: number) => {
    setPendingFiles(current => current.filter((_, position) => position !== index))
  }

  // #457：发送即携带——上传暂存并等待全部文件校验完成（_freeze_business 在消息创建时冻结附件，
  // 未等到 succeeded 就发送会丢附件），返回最新会话；失败/超时返回 null 且不回滚已成功文件。
  // #476：items 可显式传入（空状态示例资产直载），缺省仍取暂存清单；显式清单不属于暂存，不回写 UI。
  // #529：withText 透传 with_text——文本紧随其后的上传（同发发送/示例模板）由 Worker 跳过引导语，只答一次。
  const uploadStaged = async (
    version: number,
    items: PendingUploadFile[] = pendingFiles,
    withText = false
  ): Promise<{ id: string; detail: Conversation } | null> => {
    setUploading(true)
    setError('')
    try {
      const id = await ensureConversation(version)
      if (!id || !isCurrent(version, id)) return null
      const uploadedIds: string[] = []
      for (const item of [...items]) {
        const result = await api.uploadFile(id, item.file, item.role, withText)
        uploadedIds.push(result.file.id)
        setPendingFiles(current => current.filter(entry => entry !== item))
        if (!isCurrent(version, id)) return null
      }
      const deadline = Date.now() + 30000
      while (Date.now() < deadline) {
        const detail = await api.conversation(id)
        if (!isCurrent(version, id)) return null
        const files = detail.files.filter(file => uploadedIds.includes(file.id))
        if (files.length === uploadedIds.length) {
          const failed = files.filter(file => file.parse_status === 'failed')
          if (failed.length) {
            setError(`文件校验未通过：${failed.map(file => file.name).join('、')}，请处理后重试。`)
            return null
          }
          if (files.every(file => file.parse_status === 'succeeded')) {
            setConversation(detail)
            return { id, detail }
          }
        }
        await new Promise(resolve => setTimeout(resolve, 500))
      }
      setError('文件校验超时，请稍后重试。')
      return null
    } catch (caught) {
      if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '上传失败，请检查文件后重试。')
      return null
    } finally {
      setUploading(false)
    }
  }

  const uploadPending = async () => {
    if (clearBusy || uploading || busy || !pendingFiles.length) return
    await uploadStaged(viewToken.current)
  }

  const loadSampleAsset = async (sample: 'log' | 'enum', version: number) => {
    // #496 E2：ref 锁去重同步双击，载入期间第二次调用直接让位。
    if (templateBusyRef.current) return false
    templateBusyRef.current = true
    try {
      const asset = SAMPLE_ASSETS[sample]
      const response = await fetch(asset.url)
      if (!response.ok) throw new Error(`示例资源加载失败（HTTP ${response.status}），请重试。`)
      const file = new File([await response.blob()], asset.name, { type: asset.type })
      // #529：示例资产载入后 runTemplate 立即发送模板 prompt，属文件+文本同发，校验完成不发引导语。
      return await uploadStaged(version, [{ file, role: asset.role }], true)
    } finally {
      templateBusyRef.current = false
    }
  }

  return {
    pendingFiles,
    uploading,
    templateBusy,
    setTemplateBusy,
    fileInput,
    enumFileInput,
    stageFiles,
    stageEnumFiles,
    updatePendingRole,
    removePendingFile,
    uploadStaged,
    uploadPending,
    loadSampleAsset,
  }
}
