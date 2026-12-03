import type { MappingDraftSummary, MappingInput, ProgressSummary, Run } from '../api'

export const STATUS_NAME: Record<string, string> = {
  queued: '排队中',
  pending: '排队中',
  running: '运行中',
  succeeded: '已完成',
  waiting_confirmation: '待确认',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

export type SceneTemplate = {
  title: string
  hint: string
  prompt: string
  sample?: 'log' | 'enum'
}

// #476 空状态示例可直发（ChatGPT/Manus 先例）：话术为完整句，点击即发送；带 sample 的场景
// 先自动载入内置示例资产（经现有上传 API，契约不变）再发送——零准备也能端到端跑通。
// 依赖既有映射/产物的动作（修改映射、导出）不进空状态目录，由会话内 chips 适时引导。
export const SCENE_TEMPLATES: SceneTemplate[] = [
  {
    title: '用示例日志试跑解析与映射',
    hint: '自动载入内置示例日志（.log），完整跑一遍日志类型提取 + 标准字段映射',
    prompt: '对上传的日志做日志类型提取，然后进行标准字段映射',
    sample: 'log',
  },
  {
    title: '用示例字典提取枚举值',
    hint: '自动载入内置示例映射附件（.xlsx），提取示例字段的全部取值',
    prompt: '提取 threat_type 的枚举值',
    sample: 'enum',
  },
  {
    title: '用示例字典标注威胁类型',
    hint: '自动载入内置示例映射附件（.xlsx），对事件名称字段做威胁类型标注',
    prompt: '对事件名称字段做威胁类型标注',
    sample: 'enum',
  },
  {
    title: '你能做什么？',
    hint: '不清楚从哪开始时，直接问我',
    prompt: '你能做什么？',
  },
]

// #476 空状态示例通路：内置示例资产（v2/frontend/public/samples/）经 fetch 构造 File，
// 走既有 uploadStaged 上传与校验等待——契约不变。载入失败给错误、不发消息。
export const SAMPLE_ASSETS = {
  log: {
    url: '/samples/sample-firewall.log',
    name: 'sample-firewall.log',
    type: 'text/plain',
    role: 'auto' as const,
  },
  enum: {
    url: '/samples/sample-enum-mapping.xlsx',
    name: 'sample-enum-mapping.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    role: 'enum_mapping' as const,
  },
}

export const RUNNING_STATUS = new Set(['queued', 'pending', 'running'])

export const readTheme = (): 'light' | 'dark' =>
  localStorage.getItem('twa-v2-theme') === 'dark' ? 'dark' : 'light'

export const readableTime = (value?: string): string =>
  value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

// #471：xlsx 用途默认交给后端嗅探（role=auto），显式纠正走暂存行下拉。
export const uploadRoleFor = (): 'auto' => 'auto'

export type UploadFileRole = 'auto' | 'primary' | 'enum_mapping'
export type PendingUploadFile = { file: File; role: UploadFileRole }

export type MappingSource = { id: string; kind: 'file' | 'classification'; label: string }
export type SourceFields = Pick<MappingInput, 'product' | 'log_vendor' | 'data_source'>
export type ResourceTab = 'mapping' | 'results'

export type LiveProgressEvent = {
  runId: string
  sequence: number
  scopeId: string
  summary: ProgressSummary
}

export type ComposerNotice = { text: string; prompt?: string }

export type ComposerSendBlock = {
  kind: 'editing_pending' | 'draft' | 'field_changes' | 'confirmation'
  reason: string
  actionLabel?: string
  onAction?: () => void
  onDismiss?: () => void
}

// #478 W8：发送拦截链统一收口——所有需要阻断选择后再发送的场景共用同一弹窗状态机，
// 与 composer 上方单一就近拦截条构成 ≤2 种形态。
export type SendResolution =
  | { kind: 'draft'; id: string; content: string; version: number; drafts: MappingDraftSummary[] }
  | { kind: 'confirmation'; id: string; content: string; version: number; run: Run; beforeSend: boolean }

export const unresolvedDrafts = (items: MappingDraftSummary[] = []): MappingDraftSummary[] =>
  items.filter(item => item.status === 'applying' || (item.status === 'active' && item.changed_count > 0))
