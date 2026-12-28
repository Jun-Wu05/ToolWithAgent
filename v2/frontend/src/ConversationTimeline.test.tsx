import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildTurns, ConversationTimeline, dedupeStepLines, operationParamText } from './ConversationTimeline'
import { api } from './api'
import type { Conversation, EnumPreview, Run } from './api'

vi.mock('./api', () => ({ api: { enumPreview: vi.fn(), run: vi.fn() } }))

const base = { id: 'c1', title: '会话', created_at: '', updated_at: '' }
const noopActions = {
  onOpenRun: vi.fn(), onParseLog: vi.fn(), onFeatureField: vi.fn(), featureFields: {}, actionBusy: null,
  onMappingSource: vi.fn(), onOpenFieldChanges: vi.fn(), onOpenEnumRules: vi.fn(), canOperate: true,
}
const renderers = {
  mappingSummary: (artifact: { id: string }) => <p key={artifact.id}>映射摘要卡 {artifact.id}</p>,
  businessCard: (artifact: { id: string }) => <p key={artifact.id}>业务结果卡 {artifact.id}</p>,
  classificationCard: (artifact: { id: string }) => <p key={artifact.id}>解析结果卡 {artifact.id}</p>,
}

const linkedConversation: Conversation = {
  ...base,
  messages: [
    { id: 'm-file', actor: 'user', kind: 'file', content: '上传了主数据「demo.log」', payload: { action: 'file_upload', file_id: 'f1', name: 'demo.log', size: 2048, role: 'primary' } },
    { id: 'm-op', actor: 'user', kind: 'operation', content: '提交日志类型提取', payload: { action: 'log_parse', file_id: 'f1', name: 'demo.log', feature_field: 'level' } },
    { id: 'm-reply', actor: 'assistant', kind: 'text', content: '日志类型提取完成', run_id: 'run-parse' },
    { id: 'm-text', actor: 'user', kind: 'text', content: '继续导出规则' },
  ],
  files: [{ id: 'f1', name: 'demo.log', size: 2048, role: 'primary', parse_status: 'succeeded', mapping_eligible: true }],
  runs: [
    { id: 'run-parse', status: 'succeeded', kind: 'log_parse', message_id: 'm-op' },
    { id: 'run-legacy', status: 'failed', kind: 'file_ingest' },
  ],
  artifacts: [
    { id: 'art-class', run_id: 'run-parse', file_id: 'f1', kind: 'log_classification', status: 'published', result_message_id: 'm-reply', summary: {} } as never,
    { id: 'art-legacy', run_id: 'run-legacy', file_id: 'f-old', kind: 'config_export', status: 'stale' } as never,
  ],
  field_changes: [{ run_id: 'run-ghost', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }],
}

it('builds turns from stable links and isolates unlinked history', () => {
  const { turns, unlinked } = buildTurns(linkedConversation)
  expect(turns.map(turn => turn.message.id)).toEqual(['m-file', 'm-op', 'm-reply', 'm-text'])
  expect(turns[1].runs.map(run => run.id)).toEqual(['run-parse'])
  expect(turns[2].artifacts.map(artifact => artifact.id)).toEqual(['art-class'])
  expect(unlinked.files).toEqual([])
  expect(unlinked.artifacts.map(artifact => artifact.id)).toEqual(['art-legacy'])
  expect(unlinked.fieldChanges.map(change => change.run_id)).toEqual(['run-ghost'])
  expect(unlinked.runs.map(run => run.id)).toEqual(['run-legacy'])
})

it('suppresses suggestion chips on the classification result message whose card owns all actions', () => {
  const resultMessage = { id: 'm-result', actor: 'assistant', content: '日志类型提取完成', run_id: 'run-parse', payload: { suggestions: [{ type: 'action', id: 'field_mapping', label: '标准字段映射' }, { type: 'prompt', id: 'enum_extract', label: '提取字段枚举值', text: '提取 threat_type 的枚举值' }] } }
  const plainReply = { id: 'm-plain', actor: 'assistant', content: '文件校验完成', payload: { suggestions: [{ type: 'action', id: 'log_parse', label: '日志类型提取' }] } }
  const conversation: Conversation = {
    ...linkedConversation,
    messages: [...linkedConversation.messages, resultMessage, plainReply],
    artifacts: [
      { id: 'art-live', run_id: 'run-parse', file_id: 'f1', kind: 'log_classification', status: 'published' } as never,
    ],
  }
  render(<ConversationTimeline conversation={conversation} actions={{ ...noopActions, onSuggestion: vi.fn() }} renderers={renderers} />)
  // 分类结果消息的 chips 被卡片按钮行取代：仅保留普通助手消息的 chips。
  expect(screen.getAllByRole('group', { name: '下一步建议' }).length).toBe(1)
  expect(screen.getByRole('button', { name: '日志类型提取' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '提取字段枚举值' })).not.toBeInTheDocument()
  cleanup()
})

it('dismisses one suggestion group with the close control and keeps other groups (#476)', () => {
  const first = { id: 'm-a', actor: 'assistant', content: '文件校验完成', payload: { suggestions: [{ type: 'action', id: 'load_sample_enum', label: '载入示例字典' }] } }
  const second = { id: 'm-b', actor: 'assistant', content: '操作已完成', payload: { suggestions: [{ type: 'prompt', id: 'export_config', label: '导出当前解析规则', text: '导出当前解析规则' }] } }
  const conversation: Conversation = { ...linkedConversation, messages: [...linkedConversation.messages, first, second] }
  render(<ConversationTimeline conversation={conversation} actions={{ ...noopActions, onSuggestion: vi.fn() }} renderers={renderers} />)
  expect(screen.getAllByRole('group', { name: '下一步建议' }).length).toBe(2)
  const groups = screen.getAllByRole('group', { name: '下一步建议' })
  fireEvent.click(within(groups[0]).getByRole('button', { name: '关闭建议' }))
  expect(screen.getAllByRole('group', { name: '下一步建议' }).length).toBe(1)
  expect(screen.getByRole('button', { name: '导出当前解析规则' })).toBeInTheDocument()
  cleanup()
})

it('attaches artifacts without result_message_id through their run completion message', () => {
  // 真实后端的 log_classification 明细不携带 result_message_id；run_id 是稳定关联。
  const conversation: Conversation = {
    ...linkedConversation,
    artifacts: [
      { id: 'art-live', run_id: 'run-parse', file_id: 'f1', kind: 'log_classification', status: 'published' } as never,
      { id: 'art-orphan', run_id: 'run-legacy', file_id: 'f-old', kind: 'log_classification', status: 'stale' } as never,
    ],
  }
  const { turns, unlinked } = buildTurns(conversation)
  expect(turns[2].artifacts.map(artifact => artifact.id)).toEqual(['art-live'])
  // run-legacy 没有带 run_id 的消息，保持 unlinked，不猜相邻轮次。
  expect(unlinked.artifacts.map(artifact => artifact.id)).toEqual(['art-orphan'])
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(screen.getByText('解析结果卡 art-live')).toBeInTheDocument()
  expect(screen.queryByText('解析结果卡 art-orphan')).not.toBeInTheDocument()
  cleanup()
})

it('renders input records as attachment and operation cards without fabricated speech', () => {
  render(<ConversationTimeline conversation={linkedConversation} actions={noopActions} renderers={renderers} />)
  expect(screen.getByLabelText('输入附件：demo.log')).toBeInTheDocument()
  expect(screen.getByText('主数据 · 2.0 KB')).toBeInTheDocument()
  const operation = screen.getByLabelText('操作记录：日志类型提取')
  const chip = within(operation).getByRole('button', { name: '日志类型提取，已完成' })
  expect(chip).toBeEnabled()
  expect(operation).toHaveTextContent('分类特征字段 level')
  expect(screen.queryByText('提交日志类型提取')).not.toBeInTheDocument()
  expect(screen.getByText('解析结果卡 art-class')).toBeInTheDocument()
  expect(screen.queryByLabelText('历史独立操作')).not.toBeInTheDocument()
  expect(screen.queryByText('业务结果卡 art-legacy')).not.toBeInTheDocument()
})

it('opens the current run from the operation chip; without runs the chip is not clickable (#542)', () => {
  const onOpenRun = vi.fn()
  render(<ConversationTimeline conversation={linkedConversation} actions={{ ...noopActions, onOpenRun }} renderers={renderers} />)
  fireEvent.click(screen.getByRole('button', { name: '日志类型提取，已完成' }))
  expect(onOpenRun).toHaveBeenCalledWith('run-parse')
  cleanup()
  const orphan: Conversation = { ...linkedConversation, runs: [] }
  render(<ConversationTimeline conversation={orphan} actions={noopActions} renderers={renderers} />)
  expect(screen.getByRole('button', { name: '日志类型提取' })).toBeDisabled()
  cleanup()
})

it('falls back to an explicit unknown-state label on the operation chip (#542)', () => {
  const conversation: Conversation = { ...linkedConversation, runs: [{ id: 'run-x', status: 'mystery', kind: 'log_parse', message_id: 'm-op' } as Run] }
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const chip = screen.getByRole('button', { name: '日志类型提取，未知状态' })
  expect(chip).toHaveTextContent('未知状态')
  cleanup()
})

describe('day separators between rounds (#542)', () => {
  beforeAll(() => { vi.stubEnv('TZ', 'Asia/Shanghai') })
  afterAll(() => { vi.unstubAllEnvs() })
  const at = (id: string, iso: string) => ({ id, actor: 'user' as const, kind: 'text' as const, content: id, created_at: iso })
  const reply = (id: string, iso: string) => ({ id, actor: 'assistant' as const, kind: 'text' as const, content: '回复 ' + id, created_at: iso })

  it('does not insert a separator within the same day', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [at('m1', '2026-12-13T10:00:00+08:00'), reply('a1', '2026-12-13T10:01:00+08:00'), at('m2', '2026-12-13T18:00:00+08:00')] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    cleanup()
  })

  it('inserts one separator on a new day, labeled without the year in the current year', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [at('m1', '2026-12-13T10:00:00+08:00'), reply('a1', '2026-12-13T10:01:00+08:00'), at('m2', '2026-12-14T09:00:00+08:00')] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.getAllByRole('separator')).toHaveLength(1)
    expect(screen.getByRole('separator', { name: '12月14日' })).toBeInTheDocument()
    cleanup()
  })

  it('labels a separator from another year with the year', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [at('m1', '2025-12-30T10:00:00+08:00'), at('m2', '2026-01-02T09:00:00+08:00')] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.getByRole('separator', { name: '2026年1月2日' })).toBeInTheDocument()
    cleanup()
  })

  it('does not insert a separator when the round head has no time', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [at('m1', '2026-12-13T10:00:00+08:00'), { id: 'm2', actor: 'user', kind: 'text', content: 'm2' }] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    cleanup()
  })

  it('does not insert a separator for an invalid timestamp (#542 复审)', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [at('m1', '2026-12-13T10:00:00+08:00'), { id: 'm2', actor: 'user', kind: 'text', content: 'm2', created_at: '不是时间' }] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(document.querySelector('.timeline-day')).toBeNull()
    cleanup()
  })

  it('labels a cross-year separator even when an earlier round head lacks valid time (#542 复审)', () => {
    const conversation: Conversation = { ...base, files: [], runs: [], messages: [{ id: 'm1', actor: 'user', kind: 'text', content: 'm1' }, at('m2', '2025-12-31T10:00:00+08:00'), at('m3', '2026-01-02T09:00:00+08:00')] }
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    expect(screen.getByRole('separator', { name: '2026年1月2日' })).toBeInTheDocument()
    cleanup()
  })
})

it('summarizes submitted parameters across upload, mapping and operations', () => {
  expect(operationParamText({ action: 'log_parse', feature_field: 'level' })).toBe('分类特征字段 level')
  expect(operationParamText({ action: 'field_mapping', product: '防火墙', log_vendor: '华为' })).toBe('产品 防火墙 · 厂商 华为')
  expect(operationParamText({ action: 'fill', step: { target_fields: ['威胁类型'], fill_kind: 'threat' } })).toContain('目标字段 威胁类型')
  expect(operationParamText({ action: 'enum_extract' })).toBe('')
})

it('merges duplicate progress scopes and appends the real failure reason', () => {
  const run = { id: 'run-1', status: 'failed', error_message: '请填写产品和厂商。' } as Run
  const lines = dedupeStepLines([
    { sequence: 1, scope_type: 'step', scope_id: 'plan-a', event_type: 'run_progress', status: 'running', summary: { operation: 'field_mapping', phase: 'planning', progress_status: 'running' } },
    { sequence: 2, scope_type: 'step', scope_id: 'plan-a', event_type: 'run_progress', status: 'running', summary: { operation: 'field_mapping', phase: 'planning', progress_status: 'success' } },
    { sequence: 3, scope_type: 'step', scope_id: 'step-b', event_type: 'run_progress', status: 'running', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 2, total_batches: 4, elapsed_seconds: 16.4 } },
    { sequence: 4, scope_type: 'run', scope_id: 'run-1', event_type: 'state', status: 'running', summary: {} },
  ], run)
  expect(lines).toHaveLength(3)
  expect(lines[0]).toEqual({ label: '标准字段映射', detail: '规划任务', failed: false, running: false })
  expect(lines[1].detail).toContain('第 2/4 批')
  expect(lines[1].detail).toContain('16 秒')
  // 最新进度仍在运行的步骤带 running 标记，供对话流内标识当前步骤（#474）。
  expect(lines[1].running).toBe(true)
  expect(lines[2]).toEqual({ label: '失败原因', detail: '请填写产品和厂商。', failed: true, running: false })
})

it('aligns agent replies with one role cue and exposes the parameter form slot on the failing turn', () => {
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '请填写数据源产品和数据源厂商后继续；数据源可留空自动生成。', run_id: 'run-fail' },
    ],
    files: [{ id: 'f1', name: 'demo.log', parse_status: 'succeeded' }],
    runs: [{ id: 'run-fail', status: 'failed', kind: 'user_request', message_id: 'm-ask', file_id: 'f1', error_code: 'data_source_fields_required', error_message: '请填写产品和厂商。' }],
  }
  const actions = { ...noopActions }
  const withParams = { ...renderers, paramsForm: (message: { id: string }) => message.id === 'm-reply' ? <p>参数补充表单</p> : null }
  const view = render(<ConversationTimeline conversation={conversation} actions={actions} renderers={withParams} />)
  const replyTurn = view.container.querySelector('.chat-row')!
  expect(replyTurn.id).toBe('message-m-reply')
  expect(replyTurn.querySelector('.chat-role')).toBeNull()
  expect(replyTurn.textContent).toContain('参数补充表单')
  expect(view.container.querySelectorAll('.chat-row-user')).toHaveLength(0)
})

it('groups consecutive assistant messages into one round with a single accessible head (#472)', () => {
  const conversation: Conversation = { ...base, messages: [
    { id: 'one', actor: 'assistant', content: '文件校验完成。' },
    { id: 'two', actor: 'assistant', content: '正在处理字段映射。' },
  ], files: [], runs: [] }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(view.container.querySelector('.chat-role')).toBeNull()
  // 轮次分组：两条助手消息同属一轮，轮次头只出现一次且保留可访问身份（无视觉身份列）。
  expect(view.container.querySelectorAll('.chat-round')).toHaveLength(1)
  expect(view.container.querySelectorAll('.message-head')).toHaveLength(1)
  expect(view.container.querySelector('.message-head strong')).toHaveTextContent('ToolWithAgent')
  // 轮次头必须留在无障碍树内：不得被 aria-hidden 或其他隐藏手段变成不可访问（Sourcery 复核项）。
  const head = screen.getByText('ToolWithAgent')
  expect(head.closest('[aria-hidden="true"]')).toBeNull()
  expect(view.container.querySelector('.chat-avatar')).toBeNull()
})

it('routes a late assistant reply back to its originating request round via run linkage (#472)', () => {
  // 串行队列下请求 B 可先于 A 的回复落库：按相邻顺序会串轮，run.message_id 才是稳定归属。
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-a', actor: 'user', content: '请求A' },
      { id: 'm-b', actor: 'user', content: '请求B' },
      { id: 'm-reply-a', actor: 'assistant', content: '回复A', run_id: 'run-a' },
      { id: 'm-reply-b', actor: 'assistant', content: '回复B', run_id: 'run-b' },
    ],
    files: [],
    runs: [
      { id: 'run-a', status: 'succeeded', kind: 'user_request', message_id: 'm-a' },
      { id: 'run-b', status: 'succeeded', kind: 'user_request', message_id: 'm-b' },
    ],
    artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const roundTexts = [...view.container.querySelectorAll('.chat-round')].map(round => round.textContent)
  expect(roundTexts).toHaveLength(2)
  expect(roundTexts[0]).toContain('请求A')
  expect(roundTexts[0]).toContain('回复A')
  expect(roundTexts[1]).toContain('请求B')
  expect(roundTexts[1]).toContain('回复B')
})

it('renders exactly one round head per user-initiated round and keeps per-message anchors (#472)', () => {
  const view = render(<ConversationTimeline conversation={linkedConversation} actions={noopActions} renderers={renderers} />)
  // m-file 开启轮次；m-op 开启轮次并吸收 m-reply；m-text 开启新轮次 → 三轮三头。
  expect(view.container.querySelectorAll('.chat-round')).toHaveLength(3)
  const heads = view.container.querySelectorAll('.message-head strong')
  expect(heads).toHaveLength(3)
  expect([...heads].map(element => element.textContent)).toEqual(['你', '你', '你'])
  // 逐消息锚点保留，openHistory 定位助手回复不受分组影响。
  expect(document.getElementById('message-m-reply')).not.toBeNull()
  expect(document.getElementById('message-m-text')).not.toBeNull()
})

it('renders suggestion chips on assistant messages and forwards clicks (#435)', () => {
  const onSuggestion = vi.fn()
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-guide', actor: 'assistant', kind: 'text', content: '文件校验完成。想做什么？', run_id: 'run-1',
        payload: { suggestions: [
          { type: 'prompt', id: 'enum_extract', label: '提取字段枚举值', text: '提取【字段名】的枚举值' },
          { type: 'action', id: 'log_parse', label: '日志类型提取', file_id: 'f1' },
        ] } },
    ],
    files: [], runs: [{ id: 'run-1', status: 'succeeded', kind: 'file_ingest' }], artifacts: [], field_changes: [],
  }
  render(<ConversationTimeline conversation={conversation} actions={{ ...noopActions, onSuggestion }} renderers={renderers} />)
  const group = screen.getByLabelText('下一步建议')
  expect(group).toHaveTextContent('提取字段枚举值')
  expect(group).toHaveTextContent('日志类型提取')
  fireEvent.click(screen.getByRole('button', { name: '日志类型提取' }))
  expect(onSuggestion).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'log_parse', type: 'action', file_id: 'f1' }),
    expect.objectContaining({ id: 'm-guide' }))
})

it('renders no chips without suggestions or without a handler', () => {
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-plain', actor: 'assistant', kind: 'text', content: '普通回复' }],
    files: [], runs: [], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(view.container.querySelector('.suggestion-chips')).toBeNull()
})

const previewRow = (field: string, original: string, mapped: string, mappingType = 'EQUAL') => ({ '目标字段': field, '原始值': original, '映射值': mapped, mappingType })
const previewConversation: Conversation = {
  ...base,
  messages: [
    { id: 'm-upload', actor: 'user', kind: 'file', content: '上传了枚举映射附件「enum.xlsx」', payload: { action: 'file_upload', file_id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping' } },
    { id: 'm-receipt', actor: 'assistant', kind: 'text', content: '已读取枚举映射表，请检查预览后开始填充。', run_id: 'run-enum' },
  ],
  files: [{ id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping', parse_status: 'succeeded' }],
  runs: [{ id: 'run-enum', status: 'succeeded', kind: 'file_ingest', message_id: 'm-upload', file_id: 'f-enum' }],
  artifacts: [], field_changes: [],
}
const previewResult = (current: boolean, rows = [previewRow('事件结果', 'success', '成功'), previewRow('事件结果', 'fail', '失败')]): EnumPreview => ({
  file_id: 'f-enum', name: 'enum.xlsx', current,
  sheets: [{ name: '事件结果', count: 12 }, { name: '事件级别', count: 6 }],
  sheet: { name: '事件结果', page: 1, size: 5, total: 12, rows },
})
afterEach(() => {
  cleanup(); vi.mocked(api.enumPreview).mockReset(); vi.mocked(api.run).mockReset()
  // 挂载即取执行明细（#474）：给未显式 mock api.run 的用例一个空明细默认值。
  vi.mocked(api.run).mockResolvedValue({ id: 'run-none', status: 'succeeded', events: [] })
})

it('attaches a summary enum card to the validation run without an embedded table (#473)', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true))
  const onStartFill = vi.fn()
  const onOpenEnumRules = vi.fn()
  render(<ConversationTimeline conversation={previewConversation} actions={{ ...noopActions, onStartFill, onOpenEnumRules }} renderers={renderers} />)
  await screen.findByLabelText('枚举映射预览')
  // 摘要卡只取元数据（size 1）；完整规则表在结果工作区的「枚举附件」视图承载。
  expect(api.enumPreview).toHaveBeenCalledWith('f-enum', { page: 1, size: 1 })
  expect(screen.getByText('待填充')).toBeInTheDocument()
  expect(document.querySelector('.enum-result-state .status-dot')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText(/附件：enum.xlsx · 本次上传 2 个工作表 · 共 18 条规则/)).toBeInTheDocument()
  expect(screen.queryByRole('tablist', { name: '工作表' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('搜索全部映射')).not.toBeInTheDocument()
  expect(screen.queryByText('success')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始填充' }))
  expect(onStartFill).toHaveBeenCalledWith('f-enum')
  fireEvent.click(screen.getByRole('button', { name: '查看全部规则' }))
  expect(onOpenEnumRules).toHaveBeenCalledWith('f-enum')
})

it('keeps history attachments read-only with the rules entry as primary action', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(false))
  render(<ConversationTimeline conversation={previewConversation} actions={noopActions} renderers={renderers} />)
  await screen.findByText('历史预览')
  // 历史附件只读：无开始填充入口；查看全部规则升为主操作样式。
  expect(screen.queryByRole('button', { name: '开始填充' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '查看全部规则' })).toHaveClass('button-primary')
})

it('keeps the file card free of inline forms and routes mapping to the workspace (#473)', () => {
  render(<ConversationTimeline conversation={linkedConversation} actions={noopActions} renderers={renderers} />)
  // #473：不再内嵌映射参数表单——表单迁入结果工作区承接位。
  expect(screen.queryByRole('form', { name: '标准字段映射参数' })).not.toBeInTheDocument()
  // #510 O1：f1 已有分类产物——文件卡收成一行，操作按钮不再出现，动作由分类结果卡承担。
  expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '提取日志类型' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('demo.log 分类特征字段')).not.toBeInTheDocument()
})

it('collapses the file card by state: artifact, active run, fresh file and history (#510)', () => {
  const baseFile = { id: 'f1', name: 'demo.log', size: 2048, role: 'primary' as const, parse_status: 'succeeded', mapping_eligible: true }
  const renderFileCard = (conversation: Conversation) =>
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const expectCompact = () => {
    expect(screen.queryByRole('button', { name: '提取日志类型' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
  }
  const expectOperable = () => {
    expect(screen.getByRole('button', { name: '提取日志类型' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '标准字段映射' })).toBeInTheDocument()
    // 高级选项默认折叠（<details> 关闭时内容仍在 DOM，折叠态以 open 属性断言）。
    expect(screen.getByText('高级选项').closest('details')).not.toHaveAttribute('open')
  }
  // ① 已有分类产物 → 收成一行
  renderFileCard({ ...linkedConversation, runs: [] })
  expectCompact(); cleanup()
  // ② 活跃执行 → 收成一行
  renderFileCard({ ...linkedConversation, artifacts: [], runs: [{ id: 'run-live', status: 'running', kind: 'log_parse', file_id: 'f1', message_id: 'm-file' }] })
  expectCompact(); cleanup()
  // ③ 新上传、无产物无活跃执行 → 操作态：主按钮 + 高级选项折叠区，展开后可输入
  renderFileCard({ ...linkedConversation, artifacts: [], runs: [] })
  expectOperable()
  fireEvent.click(screen.getByText('高级选项'))
  expect(screen.getByLabelText('demo.log 分类特征字段')).toHaveValue('')
  cleanup()
  // ④ 历史输入（active=false）→ 无任何操作
  renderFileCard({ ...linkedConversation, artifacts: [], runs: [], files: [{ ...baseFile, active: false }] })
  expect(screen.queryByRole('button', { name: '提取日志类型' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
})

it('exposes the full file name on hover when the card title truncates (#529)', () => {
  const longName = '2024年12月舟山港务集团安全生产周报系统防火墙策略导出日志文件原始记录汇总.txt'
  render(<ConversationTimeline conversation={{ ...base, messages: [{ id: 'm-f', actor: 'user', kind: 'file', content: '上传了主数据', payload: { action: 'file_upload', file_id: 'f1', name: longName, role: 'primary' } }], files: [{ id: 'f1', name: longName, role: 'primary', parse_status: 'succeeded' }], runs: [], artifacts: [], field_changes: [] }} actions={noopActions} renderers={renderers} />)
  const title = screen.getByRole('heading', { level: 3, name: longName })
  expect(title).toHaveAttribute('title', longName)
})

it('shows a retry path when the preview read fails', async () => {
  vi.mocked(api.enumPreview).mockRejectedValueOnce(new Error('network'))
  render(<ConversationTimeline conversation={previewConversation} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('结果读取失败')
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true))
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await screen.findByLabelText('枚举映射预览')
})

const liveEvents = (batch: number) => [
  { sequence: 1, scope_type: 'step', scope_id: 's1', event_type: 'run_progress', status: 'success', summary: { operation: 'field_mapping', phase: 'planning', progress_status: 'success' } },
  { sequence: 2, scope_type: 'step', scope_id: 's2', event_type: 'run_progress', status: 'running', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: batch, total_batches: 5 } },
]
const liveRun = (status: string): Run => ({ id: 'run-live', status, kind: 'field_mapping', message_id: 'm-live', started_at: '2026-01-01T00:00:00Z', finished_at: status === 'running' ? null : '2026-01-01T00:00:12Z' })
// 会话载荷的 runs 不带 events（后端 _run 序列化约定），步骤明细只经 /runs/:id 重取获得。
const liveConversation = (status: string): Conversation => ({
  ...base,
  messages: [{ id: 'm-live', actor: 'assistant', kind: 'text', content: '开始执行标准字段映射。', run_id: 'run-live' }],
  files: [], runs: [liveRun(status)], artifacts: [], field_changes: [],
})

it('keeps the running disclosure collapsed with a live step line (#529, #474)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 2, total_batches: 5 } }] }} />)
  // 运行中不自动展开：折叠行本身就是实时说明（「正在检索依据 · 第 2/5 批」+微光），明细只在展开后可见。
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  expect(view.container.querySelector('.run-step-list')).toBeNull()
  const toggle = screen.getByRole('button', { name: /正在检索依据 · 第 2\/5 批/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle.className).toContain('running')
  // 运行中明细仍随取数（inProgress 可取），展开即见分步行。
  expect(api.run).toHaveBeenCalledWith('run-live')
})

it('expands the running run only on user action and shows the step list (#529)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} />)
  const toggle = await screen.findByRole('button', { name: /正在检索依据 · 第 2\/5 批/ })
  expect(view.container.querySelector('.run-step-list')).toBeNull()
  fireEvent.click(toggle)
  expect(view.container.querySelector('.run-step-list')).not.toBeNull()
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
})

it('collapses to one summary line after the run completes (#474)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('succeeded'), events: liveEvents(2) })
  view.rerender(<ConversationTimeline conversation={liveConversation('succeeded')} actions={noopActions} renderers={renderers} />)
  expect(view.container.querySelector('.run-step-list')).toBeNull()
  expect(screen.getByRole('button', { name: /执行了 2 步 · 12 秒/ })).toHaveAttribute('aria-expanded', 'false')
})

it('expands failed runs by default so the failing step is visible (#529)', async () => {
  vi.mocked(api.run).mockResolvedValue({ id: 'run-live', status: 'failed', kind: 'field_mapping', message_id: 'm-live', error_message: '数据源产品不能为空。', events: liveEvents(1) })
  const conversation: Conversation = { ...liveConversation('failed'), runs: [{ ...liveRun('failed'), error_message: '数据源产品不能为空。' }] }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 失败默认展开：失败步骤与原因就地可见，无需先点击。
  const toggle = await screen.findByRole('button', { name: /执行了 3 步/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText('失败原因')).toBeInTheDocument()
  expect(view.container.textContent).toContain('数据源产品不能为空。')
})

it('defers terminal run detail fetches until first expand (#496 B5)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('succeeded'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('succeeded')} actions={noopActions} renderers={renderers} />)
  // 终态折叠态懒取数：挂载零 GET，壳行可展开；展开动作触发取数并显示分步摘要。
  expect(screen.getByRole('button', { name: '查看执行明细' })).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: '查看执行明细' }))
  expect(await screen.findByRole('button', { name: /执行了 2 步 · 12 秒/ })).toBeInTheDocument()
  expect(view.container.querySelector('.run-step-list')).not.toBeNull()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(1)
})

it('auto-retries a failed detail fetch and recovers the live line (#496 B1)', async () => {
  vi.mocked(api.run).mockRejectedValueOnce(new Error('network'))
  vi.mocked(api.run).mockResolvedValueOnce({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} />)
  // 首取失败自动重试（≤2 次）后恢复实时说明，不再永久丢失。
  expect(await screen.findByText(/第 2\/5 批/, {}, { timeout: 3000 })).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(2)
  // 运行中保持折叠：恢复的是折叠实时说明，分步行仍需展开。
  expect(view.container.querySelector('.run-step-list')).toBeNull()
})

it('refetches run detail on re-expand after exhausted retries (#496 B1)', async () => {
  vi.mocked(api.run).mockRejectedValue(new Error('network'))
  const conversation: Conversation = { ...liveConversation('failed'), runs: [{ ...liveRun('failed'), error_message: '数据源产品不能为空。' }] }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 失败默认展开：失败原因先由会话载荷就地可见（未取数也有失败行）；自动重试 ≤2 次耗尽后收起再展开手动重取。
  const toggle = screen.getByRole('button', { name: /执行了 1 步/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(view.container.textContent).toContain('数据源产品不能为空。')
  expect(vi.mocked(api.run).mock.calls.length).toBeGreaterThan(0)
  vi.mocked(api.run).mockResolvedValue({ id: 'run-live', status: 'failed', kind: 'field_mapping', message_id: 'm-live', error_message: '数据源产品不能为空。', events: liveEvents(1) })
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  expect(await screen.findByRole('button', { name: /执行了 3 步/ })).toBeInTheDocument()
  expect(view.container.textContent).toContain('数据源产品不能为空。')
})

it('ignores live events that arrived before the detail snapshot (#496 B8)', async () => {
  // 快照含 scope s2 的 failed 终态；快照落地前（首个渲染窗口）直播事件先按到达时间显示，落地后被快照取代。
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: [
    { sequence: 1, scope_type: 'step', scope_id: 's2', event_type: 'run_progress', status: 'failed', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'failed', error_code: 'runtime_error' } },
  ] })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 99, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 1, total_batches: 5 } }] }} />)
  // 等快照落地，此时先于快照到达的直播事件不得把进度打回 running（第 1/5 批消失，折叠行回退快照步骤）。
  expect(await screen.findByText(/正在检索依据/)).toBeInTheDocument()
  expect(screen.queryByText(/第 1\/5 批/)).not.toBeInTheDocument()
  // 运行中不展开：快照里的 failed 步骤行只存在于展开态。
  expect(view.container.querySelector('.run-step-failed')).toBeNull()
  // 快照之后到达的新直播事件照常并入：折叠实时说明切到最新步骤。
  view.rerender(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [
    { runId: 'run-live', sequence: 99, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 1, total_batches: 5 } },
    { runId: 'run-live', sequence: 100, scopeId: 's3', summary: { operation: 'field_mapping', phase: 'validation', progress_status: 'running' } },
  ] }} />)
  expect(await screen.findByText(/正在校验结果/)).toBeInTheDocument()
})

it('discloses the failure on the operation card when no reply row carries it (#496 B2)', async () => {
  vi.mocked(api.run).mockClear()
  vi.mocked(api.run).mockResolvedValue({ id: 'run-live', status: 'failed', kind: 'field_mapping', message_id: 'm-op', error_message: '数据源产品不能为空。', events: [] })
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-op', actor: 'user', kind: 'operation', content: '提交标准字段映射', payload: { action: 'field_mapping', file_id: 'f1' } }],
    files: [], runs: [{ ...liveRun('failed'), message_id: 'm-op', error_message: '数据源产品不能为空。' }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 无回复行的失败 Run：操作卡栈内渲染披露（有回复行时由回复行承担）；披露在卡片气泡外、等宽左缘对齐。
  const card = screen.getByLabelText('操作记录：标准字段映射')
  expect(card.querySelector('.run-disclosure')).toBeNull()
  const row = card.closest('.chat-stack')!.querySelector('.chat-run-row')!
  expect(row.querySelector('.run-disclosure')).not.toBeNull()
  // 失败默认展开即见失败原因。
  const toggle = await within(row as HTMLElement).findByRole('button', { name: /执行了 1 步/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText('失败原因')).toBeInTheDocument()
  expect(view.container.textContent).toContain('数据源产品不能为空。')
})

it('keeps a cancelling run disclosed on the request row (#496 B3)', () => {
  vi.mocked(api.run).mockClear()
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-ask', actor: 'user', content: '请映射这份日志。' }],
    files: [], runs: [{ ...liveRun('cancelling'), message_id: 'm-ask' }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 取消中保持活跃披露：请求行不丢执行位置。
  expect(view.container.querySelector('#message-m-ask .chat-run-row')).not.toBeNull()
})

it('discloses the active ingest run on the file message card (#496 B4)', async () => {
  vi.mocked(api.run).mockClear()
  vi.mocked(api.run).mockResolvedValue({ id: 'run-file', status: 'running', kind: 'file_ingest', file_id: 'f-up', events: [] })
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-up', actor: 'user', kind: 'file', content: '上传了主数据「demo.log」', payload: { action: 'file_upload', file_id: 'f-up', name: 'demo.log', role: 'primary' } }],
    files: [{ id: 'f-up', name: 'demo.log', role: 'primary', parse_status: 'running' }],
    runs: [{ id: 'run-file', status: 'running', kind: 'file_ingest', file_id: 'f-up' }], artifacts: [], field_changes: [],
  }
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 上传校验进度按 file_id 关联渲染在附件卡栈内的披露行上（明细行在卡片气泡外）。
  const card = screen.getByLabelText('输入附件：demo.log')
  expect(card.querySelector('.run-disclosure-toggle')).toBeNull()
  const row = card.closest('.chat-stack')!.querySelector('.chat-run-row')!
  expect(row.querySelector('.run-disclosure-toggle')).not.toBeNull()
})

it('resets disclosure state when a retry swaps in a new run (#496 B6)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /正在检索依据 · 第 2\/5 批/ })).toHaveAttribute('aria-expanded', 'false')
  // 重试换新 Run：披露按 run.id 重挂，不残留旧明细与展开态。
  view.rerender(<ConversationTimeline conversation={{ ...liveConversation('running'), runs: [{ ...liveRun('running'), id: 'run-retry' }] }} actions={noopActions} renderers={renderers} />)
  expect(view.container.querySelector('.run-step-list')).toBeNull()
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /正在检索依据 · 第 2\/5 批/ })).toHaveAttribute('aria-expanded', 'false')
})

it('assigns the waiting-confirmation disclosure to the reply row only (#496 B7)', () => {
  vi.mocked(api.run).mockClear()
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-op', actor: 'user', kind: 'operation', content: '提交标准字段映射', payload: { action: 'field_mapping', file_id: 'f1' } },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '请确认方案。', run_id: 'run-live' },
    ],
    files: [], runs: [liveRun('waiting_confirmation')], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 待确认披露归回复行：操作卡不再重复渲染。
  const op = screen.getByLabelText('操作记录：标准字段映射')
  expect(op.querySelector('.run-disclosure')).toBeNull()
  expect(view.container.querySelectorAll('.run-disclosure')).toHaveLength(1)
})

it('merges live SSE progress into step lines without extra run detail fetches (#475)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} />)
  // 挂载即取一次执行明细；#496 B8：快照落地后到达的直播事件按到达时间并入（会话级/Run 级序列不可比）。
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  view.rerender(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 3, total_batches: 5 } }] }} />)
  expect(await screen.findByText(/第 3\/5 批/)).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(1)
  view.rerender(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [
    { runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 3, total_batches: 5 } },
    { runId: 'run-live', sequence: 4, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 4, total_batches: 5 } },
  ] }} />)
  expect(await screen.findByText(/第 4\/5 批/)).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(1)
  // #496 F2：多 scope 断言——单 scope 合并通过时，跨 scope 的行数与内容仍可能丢步。
  view.rerender(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [
    { runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 4, total_batches: 5 } },
    { runId: 'run-live', sequence: 5, scopeId: 's3', summary: { operation: 'field_mapping', phase: 'validation', progress_status: 'running' } },
  ] }} />)
  expect(await screen.findByText(/校验结果/)).toBeInTheDocument()
  // 运行中保持折叠：跨 scope 合并的行数不可直接见，「执行中 · 已 N 步」只在展开态出现。
  expect(screen.queryByRole('button', { name: /执行中 · 已/ })).not.toBeInTheDocument()
  expect(view.container.querySelector('.run-step-list')).toBeNull()
})

it('drops live feed events already covered by the run detail snapshot (#475)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 2, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 1, total_batches: 5 } }] }} />)
  // detail 已覆盖 sequence ≤ 2：feed 旧事件不参与合并，行内容以 detail 为准（SSE 重放幂等）。
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  expect(screen.queryByText(/第 1\/5 批/)).not.toBeInTheDocument()
})

it('expands live steps on the operation record while a mapping run is active (#474)', async () => {
  // 运行中的映射挂在操作记录卡轮次（run.message_id 指向输入留痕）——批次进度必须就地可见。
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-op', actor: 'user', kind: 'operation', content: '提交标准字段映射', payload: { action: 'field_mapping', file_id: 'f1', product: '防火墙', log_vendor: '华为' } }],
    files: [], runs: [{ ...liveRun('running'), message_id: 'm-op' }], artifacts: [], field_changes: [],
  }
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 2, total_batches: 5 } }] }} />)
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  const card = screen.getByLabelText('操作记录：标准字段映射')
  // 运行中折叠：批次进度在折叠实时说明里，明细行在卡片气泡外的披露行上。
  expect(card.querySelector('.run-step-list')).toBeNull()
  const row = card.closest('.chat-stack')!.querySelector('.chat-run-row')!
  const toggle = row.querySelector('.run-disclosure-toggle')!
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle.className).toContain('running')
})

it('does not duplicate the step disclosure on the operation record after completion (#474)', () => {
  // 完成后操作卡不再渲染披露——摘要由完成回复行承担，不出现两份（coveredRunIds）。
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-op', actor: 'user', kind: 'operation', content: '提交标准字段映射', payload: { action: 'field_mapping', file_id: 'f1', product: '防火墙', log_vendor: '华为' } },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '标准字段映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [{ ...liveRun('succeeded') }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const operation = screen.getByLabelText('操作记录：标准字段映射')
  expect(operation.querySelector('.run-disclosure')).toBeNull()
  // 全时间线只有完成回复行一份摘要披露；#496 B5：折叠终态挂载零 GET。
  expect(view.container.querySelectorAll('.run-disclosure')).toHaveLength(1)
  expect(vi.mocked(api.run).mock.calls).toHaveLength(0)
})

it('keeps the running disclosure under the request row for plain-chat runs (#474, #529)', async () => {
  // 纯文本请求的运行中没有助手回复可挂——请求行下方的披露行是唯一的对话流内位置。
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-ask', actor: 'user', kind: 'text', content: '请把这份防火墙日志映射到标准字段。' }],
    files: [], runs: [{ ...liveRun('running'), message_id: 'm-ask' }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  const row = view.container.querySelector('#message-m-ask')!
  const toggle = row.querySelector('.run-disclosure-toggle')!
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(row.querySelector('.run-step-list')).toBeNull()
  // 披露行在气泡外（chat-stack 兄弟行），与气泡左缘对齐。
  expect(row.querySelector('.chat-stack .chat-run-row')).not.toBeNull()
})

it('keeps one summary home: finished runs disclose on the reply row only (#474)', () => {
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-ask', actor: 'user', kind: 'text', content: '请做标准字段映射。' },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [liveRun('succeeded')], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const rows = view.container.querySelectorAll('.chat-row')
  // 请求行在完成后不再渲染执行行；摘要披露只出现在回复行。
  expect(rows[0].querySelector('.chat-run-row')).toBeNull()
  expect(rows[1].querySelector('.chat-run-row')).not.toBeNull()
  expect(view.container.querySelectorAll('.run-disclosure')).toHaveLength(1)
  // #496 B5：折叠终态挂载零 GET。
  expect(vi.mocked(api.run).mock.calls).toHaveLength(0)
})

it('keeps the disclosure row with an end-of-row jump icon into the trace (#529)', () => {
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-ask', actor: 'user', kind: 'text', content: '请做标准字段映射。' },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [liveRun('succeeded')], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const row = view.container.querySelector('.chat-run-row')!
  // 一行披露 + 行尾独立跳转图标：行内展开与跳转是两个动作，不再有并排文字入口与「·」分隔。
  expect(row.querySelector(':scope > .run-disclosure')).not.toBeNull()
  const jump = row.querySelector(':scope > .run-jump')!
  expect(jump).toHaveAttribute('aria-label', '在轨迹中查看')
  expect(jump).toHaveAttribute('title', '在轨迹中查看')
  expect(row.querySelector(':scope > .chat-run-row-sep')).toBeNull()
  expect(screen.queryByText('查看本次执行')).not.toBeInTheDocument()
})

it('jumps to the trace from the row-end icon without expanding (#529)', () => {
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-ask', actor: 'user', kind: 'text', content: '请做标准字段映射。' },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [liveRun('succeeded')], artifacts: [], field_changes: [],
  }
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  fireEvent.click(screen.getByRole('button', { name: '在轨迹中查看' }))
  expect(noopActions.onOpenRun).toHaveBeenCalledWith('run-live')
  // 折叠终态仍是懒取数：跳转动作本身不触发明细 GET。
  expect(vi.mocked(api.run).mock.calls).toHaveLength(0)
})

// #544：有结果卡的助手回复只留一句结论，原文经「复制原文」可得；纯文本回复不变。
const classifyConversation = (content: string, artifacts: Conversation['artifacts']): Conversation => ({
  ...base,
  messages: [
    { id: 'm-op', actor: 'user', kind: 'operation', content: '提交日志类型提取', payload: { action: 'log_parse', file_id: 'f1', name: 'demo.log', feature_field: 'level' } },
    { id: 'm-reply', actor: 'assistant', kind: 'text', content, run_id: 'run-parse' },
  ],
  files: [], runs: [{ id: 'run-parse', status: 'succeeded', kind: 'log_parse', message_id: 'm-op' }],
  artifacts, field_changes: [],
})
const originalReply = '日志类型提取完成：web 28、intrusion 22、auth 18、ddos 18、malware 17、data 8；覆盖率 111/111；解析规则：格式 KV；分类字段 event_type；键值分隔符 "="'
const classificationArtifact = (summary: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
  ({ id: 'art-1', run_id: 'run-parse', file_id: 'f1', kind: 'log_classification', status: 'published', submission_eligible: true, result_message_id: 'm-reply', summary, ...overrides }) as never

it('replaces the reply text with one summary sentence when the turn carries a summarizable artifact (#544)', () => {
  const conversation = classifyConversation(originalReply, [classificationArtifact({ log_types: [{ name: 'web', count: 28 }], coverage: { matched_lines: 111, total_lines: 111 }, rule_summary: 'KV' })])
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  const paragraph = screen.getByText('识别出 1 类日志，覆盖全部 111 行。')
  expect(paragraph).toBeInTheDocument()
  // 结论句段落不复述明细；原文只从「查看原文」折叠与「复制原文」可得。
  expect(within(paragraph).queryByText(/解析规则：格式 KV/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '复制原文' })).toBeInTheDocument()
  // 复制可能失败（剪贴板不可用/被拒）：原文折叠默认收起，展开后可得，不依赖复制成功。
  const details = screen.getByText('查看原文').closest('details')!
  expect(details).not.toHaveAttribute('open')
  fireEvent.click(screen.getByText('查看原文'))
  expect(details).toHaveAttribute('open')
  expect(details.textContent).toContain('解析规则：格式 KV')
})

it('copies the original backend text from the reply summary button (#544)', () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  try {
    const conversation = classifyConversation(originalReply, [classificationArtifact({ log_types: [{ name: 'web', count: 28 }], coverage: { matched_lines: 111, total_lines: 111 } })])
    render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
    fireEvent.click(screen.getByRole('button', { name: '复制原文' }))
    // 「复制原文」复制后端原文（被替换前的完整回复），不是结论句。
    expect(writeText).toHaveBeenCalledWith(originalReply)
    expect(writeText).not.toHaveBeenCalledWith('识别出 1 类日志，覆盖全部 111 行。')
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})

it('keeps the original reply text when the artifact is not summarizable (#544)', () => {
  // summary 缺字段（历史夹具口径）与枚举填充产物都不可摘要——正文回退后端原文，不出复制按钮。
  const emptySummary = classifyConversation('日志类型提取完成', [classificationArtifact({})])
  render(<ConversationTimeline conversation={emptySummary} actions={noopActions} renderers={renderers} />)
  expect(screen.getByText('日志类型提取完成')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '复制原文' })).not.toBeInTheDocument()
  cleanup()
  const enumFill = classifyConversation('提取完成：6 个枚举值', [{ id: 'art-2', run_id: 'run-parse', file_id: 'f1', kind: 'enum_values', status: 'published', current: true, result_message_id: 'm-reply', summary: { item_count: 6 } } as never])
  render(<ConversationTimeline conversation={enumFill} actions={noopActions} renderers={renderers} />)
  expect(screen.getByText('提取完成：6 个枚举值')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '复制原文' })).not.toBeInTheDocument()
})

it('keeps the original reply when more than one summarizable artifact would lose a conclusion (#544)', () => {
  const conversation = classifyConversation('日志类型提取完成，字段映射完成。', [
    classificationArtifact({ log_types: [{ name: 'web', count: 28 }], coverage: { matched_lines: 111, total_lines: 111 } }),
    { id: 'art-3', run_id: 'run-parse', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true, result_message_id: 'm-reply', summary: { rule_count: 4, field_count: 44, matched_count: 36, unmatched_count: 8, parse_error_count: 0 } } as never,
  ])
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 两个可摘要产物时替换会丢其一的结论，保守保留原文。
  expect(screen.getByText('日志类型提取完成，字段映射完成。')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '复制原文' })).not.toBeInTheDocument()
})

it('keeps the original reply when the turn also carries another artifact alongside a summarizable one (#545 复审)', () => {
  // 一个可摘要 + 一个不可摘要（导出产物）：替换会遮蔽导出完成的确认，保守保留原文。
  const conversation = classifyConversation(originalReply, [
    classificationArtifact({ log_types: [{ name: 'web', count: 28 }], coverage: { matched_lines: 111, total_lines: 111 } }),
    { id: 'art-4', run_id: 'run-parse', file_id: 'f1', kind: 'config_export', status: 'published', current: true, result_message_id: 'm-reply' } as never,
  ])
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(screen.getByText(originalReply)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '复制原文' })).not.toBeInTheDocument()
})

it('keeps the original reply for fill-operation artifacts even when the summary has field counts (#545 复审)', () => {
  // enum_fill / threat_fill 发布的映射产物带 operation 元数据，不是映射生成结论——回退原文。
  const conversation = classifyConversation('枚举值填充完成：事件结果 6 个值已写入当前配置。', [
    { id: 'art-5', run_id: 'run-parse', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true, result_message_id: 'm-reply', operation: 'enum_fill', target_fields: ['事件结果'], summary: { rule_count: 4, field_count: 44, matched_count: 36, unmatched_count: 8, parse_error_count: 0 } } as never,
  ])
  render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(screen.getByText('枚举值填充完成：事件结果 6 个值已写入当前配置。')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '复制原文' })).not.toBeInTheDocument()
})
