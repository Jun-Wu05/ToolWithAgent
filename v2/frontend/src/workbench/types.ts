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

// 空状态仅保留「你能做什么？」直发引导卡；具体业务流由用户上传真实文件或会话内 chips 引导。
export const SCENE_TEMPLATES: SceneTemplate[] = [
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

// #496 B3：取消中（cancelling）保持活跃语义——composer 守卫、保底校准与活跃 Run 提示不提前消失。
export const RUNNING_STATUS = new Set(['queued', 'pending', 'running', 'cancelling'])

export const readTheme = (): 'light' | 'dark' =>
  localStorage.getItem('twa-v2-theme') === 'dark' ? 'dark' : 'light'

// #504 O3：开发/验收专用控件（开发身份切换等）只对开发者形态可见。
// DEV 构建或 vite dev server 恒为真（验收需要）；生产构建里 user 角色默认隐藏，
// 临时验收可加 ?dev=1 显式开启；identity 未加载时按 user 处理（保守隐藏）。
export const isDevMode = (identity: { role: string } | null | undefined): boolean =>
  import.meta.env.DEV || (identity?.role ?? 'user') !== 'user' || new URLSearchParams(window.location.search).has('dev')

export const readableTime = (value?: string): string =>
  value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

// #471：xlsx 用途默认交给后端嗅探（role=auto），显式纠正走 chip 用途菜单（#511 O2）。
export const uploadRoleFor = (): 'auto' => 'auto'

export type UploadFileRole = 'auto' | 'primary' | 'enum_mapping'
// #511 O2：chip 用途小标签用短文案，完整三值文案在用途菜单项里。
export const uploadRoleLabels: Record<UploadFileRole, string> = {
  auto: '自动识别',
  primary: '主数据',
  enum_mapping: '枚举映射',
}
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
