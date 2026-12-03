import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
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
  expect(operation).toHaveTextContent('操作')
  expect(operation).toHaveTextContent('分类特征字段 level')
  expect(screen.queryByText('提交日志类型提取')).not.toBeInTheDocument()
  expect(screen.getByText('解析结果卡 art-class')).toBeInTheDocument()
  expect(screen.queryByLabelText('历史独立操作')).not.toBeInTheDocument()
  expect(screen.queryByText('业务结果卡 art-legacy')).not.toBeInTheDocument()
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
  // f1 mapping_eligible：卡上保留入口按钮，但不再内嵌映射参数表单——表单迁入结果工作区承接位。
  expect(screen.queryByRole('form', { name: '标准字段映射参数' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '标准字段映射' }))
  expect(noopActions.onMappingSource).toHaveBeenCalledWith({ id: 'f1', kind: 'file', label: 'demo.log' })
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

it('expands live steps inline while the run is running without switching views (#474)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 2, total_batches: 5 } }] }} />)
  // 运行中默认展开：当前步骤与批次进度就地可见，无需点击或切换视图。
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  expect(view.container.querySelector('.run-step-list')).not.toBeNull()
  expect(view.container.querySelector('.run-step-running strong')?.textContent).toBe('标准字段映射')
  expect(screen.getByRole('button', { name: /执行中 · 已 2 步/ })).toHaveAttribute('aria-expanded', 'true')
  expect(api.run).toHaveBeenCalledWith('run-live')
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

it('shows the failure reason in place when a failed run is expanded (#474)', async () => {
  vi.mocked(api.run).mockResolvedValue({ id: 'run-live', status: 'failed', kind: 'field_mapping', message_id: 'm-live', error_message: '数据源产品不能为空。', events: liveEvents(1) })
  const conversation: Conversation = { ...liveConversation('failed'), runs: [{ ...liveRun('failed'), error_message: '数据源产品不能为空。' }] }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  // 失败运行默认折叠为一行摘要；展开即见失败原因，无需切视图。
  const toggle = await screen.findByRole('button', { name: /执行了 3 步/ })
  expect(view.container.querySelector('.run-step-list')).toBeNull()
  fireEvent.click(toggle)
  expect(await screen.findByText('失败原因')).toBeInTheDocument()
  expect(view.container.textContent).toContain('数据源产品不能为空。')
})

it('merges live SSE progress into step lines without extra run detail fetches (#475)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const view = render(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [{ runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 3, total_batches: 5 } }] }} />)
  // 挂载即取一次执行明细；SSE 进度无损并入（数组不丢帧、sequence 去重），不再逐事件重取 /runs/:id。
  expect(await screen.findByText(/第 3\/5 批/)).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(1)
  view.rerender(<ConversationTimeline conversation={liveConversation('running')} actions={noopActions} renderers={renderers} liveEvents={{ 'run-live': [
    { runId: 'run-live', sequence: 3, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 3, total_batches: 5 } },
    { runId: 'run-live', sequence: 4, scopeId: 's2', summary: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 4, total_batches: 5 } },
  ] }} />)
  expect(await screen.findByText(/第 4\/5 批/)).toBeInTheDocument()
  expect(vi.mocked(api.run).mock.calls).toHaveLength(1)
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
  expect(card.querySelector('.run-step-list')).not.toBeNull()
  expect(card.querySelector('.run-step-running strong')?.textContent).toBe('标准字段映射')
})

it('does not duplicate the step disclosure on the operation record after completion (#474)', async () => {
  // 完成后操作卡不再渲染披露——摘要由完成回复行承担，不出现两份。
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('succeeded'), events: liveEvents(2) })
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-op', actor: 'user', kind: 'operation', content: '提交标准字段映射', payload: { action: 'field_mapping', file_id: 'f1', product: '防火墙', log_vendor: '华为' } },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '标准字段映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [{ ...liveRun('succeeded') }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByRole('button', { name: /执行了 2 步 · 12 秒/ })).toBeInTheDocument()
  const operation = screen.getByLabelText('操作记录：标准字段映射')
  expect(operation.querySelector('.run-disclosure')).toBeNull()
  // 全时间线只有完成回复行一份摘要披露。
  expect(view.container.querySelectorAll('.run-disclosure')).toHaveLength(1)
})

it('expands live steps under the request row while a plain-chat run is running (#474)', async () => {
  // 纯文本请求的运行中没有助手回复可挂——请求行是唯一的对话流内位置。
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('running'), events: liveEvents(2) })
  const conversation: Conversation = {
    ...base,
    messages: [{ id: 'm-ask', actor: 'user', kind: 'text', content: '请把这份防火墙日志映射到标准字段。' }],
    files: [], runs: [{ ...liveRun('running'), message_id: 'm-ask' }], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
  const row = view.container.querySelector('#message-m-ask')!
  expect(row.querySelector('.run-disclosure-toggle')).toHaveAttribute('aria-expanded', 'true')
  expect(row.querySelector('.run-step-list')).not.toBeNull()
})

it('keeps one summary home: finished runs disclose on the reply row only (#474)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...liveRun('succeeded'), events: liveEvents(2) })
  const conversation: Conversation = {
    ...base,
    messages: [
      { id: 'm-ask', actor: 'user', kind: 'text', content: '请做标准字段映射。' },
      { id: 'm-reply', actor: 'assistant', kind: 'text', content: '映射完成。', run_id: 'run-live' },
    ],
    files: [], runs: [liveRun('succeeded')], artifacts: [], field_changes: [],
  }
  const view = render(<ConversationTimeline conversation={conversation} actions={noopActions} renderers={renderers} />)
  expect(await screen.findByRole('button', { name: /执行了 2 步 · 12 秒/ })).toBeInTheDocument()
  const rows = view.container.querySelectorAll('.chat-row')
  // 请求行在完成后不再渲染执行行；摘要披露只出现在回复行。
  expect(rows[0].querySelector('.chat-run-row')).toBeNull()
  expect(rows[1].querySelector('.chat-run-row')).not.toBeNull()
  expect(view.container.querySelectorAll('.run-disclosure')).toHaveLength(1)
})
