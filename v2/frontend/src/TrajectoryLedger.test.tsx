import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TrajectoryLedger } from './TrajectoryLedger'
import { api, type Conversation, type DiagnosticRun, type Run } from './api'

vi.mock('./api', () => ({ api: { run: vi.fn(), userDiagnosticRun: vi.fn(), userDiagnosticCall: vi.fn() } }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

const succeeded = { id: 'run-s', kind: 'field_mapping', status: 'succeeded', message_id: 'message-1', queued_at: '2026-11-09T06:13:26Z', started_at: '2026-11-09T06:13:26Z', finished_at: '2026-11-09T06:14:11Z' } as Run
const makeConversation = (runs: Run[]): Conversation => ({
  id: 'conv', title: '验收会话', created_at: '', updated_at: '', files: [],
  messages: [{ id: 'message-1', actor: 'user', content: '完成字段映射' }],
  runs, artifacts: [],
})

it('folds lifecycle noise into the conclusion row and never shows internal fallbacks', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...succeeded, events: [
    { sequence: 1, scope_type: 'run', scope_id: 'run-s', event_type: 'run_started', status: 'running', created_at: '2026-11-09T06:13:26Z' },
    { sequence: 2, scope_type: 'step', scope_id: 'step-1', event_type: 'run_progress', status: 'running', summary: { phase: 'retrieval', operation: 'field_mapping', current_batch: 2, total_batches: 2 }, created_at: '2026-11-09T06:13:27Z' },
    { sequence: 3, scope_type: 'run', scope_id: 'run-s', event_type: 'run_succeeded', status: 'succeeded', created_at: '2026-11-09T06:14:11Z' },
  ] })
  render(<TrajectoryLedger conversation={makeConversation([succeeded])} onOpen={vi.fn()} />)
  const ledger = screen.getByRole('list', { name: '事件账本' })
  const conclusion = await within(ledger).findByRole('button', { name: '查看执行 标准字段映射' })
  expect(conclusion.textContent).toContain('45 秒')
  expect(within(ledger).queryByText('已排队')).not.toBeInTheDocument()
  expect(within(ledger).queryByText('开始执行')).not.toBeInTheDocument()
  expect(within(ledger).queryByText('执行完成')).not.toBeInTheDocument()
  expect(ledger.textContent).not.toContain('Run ')
  expect(ledger.textContent).not.toContain('未采集')
  expect(ledger.textContent).not.toContain('独立工具事件')
  fireEvent.click(within(ledger).getByRole('button', { name: '标准字段映射 展开步骤' }))
  expect(await within(ledger).findByRole('button', { name: '查看事件 检索候选字段' }).then(row => row.textContent)).toContain('批次 2/2')
})

it('pins failed and running runs expanded above folded finished runs', async () => {
  const failed = { id: 'run-f', kind: 'log_classification', status: 'failed', error_code: 'classification_failed', message_id: 'message-1', queued_at: '2026-11-09T06:10:00Z', started_at: '2026-11-09T06:10:00Z', finished_at: '2026-11-09T06:10:05Z' } as Run
  const events: Record<string, unknown[]> = {
    'run-f': [{ sequence: 1, scope_type: 'step', scope_id: 'classify', event_type: 'run_progress', status: 'running', summary: { phase: 'model_call', pipeline_stage: 'classification', operation: 'log_classification' }, created_at: '2026-11-09T06:10:03Z' }],
    'run-s': [{ sequence: 1, scope_type: 'step', scope_id: 'step-1', event_type: 'run_progress', status: 'running', summary: { phase: 'retrieval', operation: 'field_mapping' }, created_at: '2026-11-09T06:13:40Z' }],
  }
  const byId: Record<string, Run> = { 'run-f': failed, 'run-s': succeeded }
  vi.mocked(api.run).mockImplementation((async (id: string) => ({ ...byId[id], events: events[id] })) as typeof api.run)
  render(<TrajectoryLedger conversation={makeConversation([succeeded, failed])} onOpen={vi.fn()} />)
  const ledger = screen.getByRole('list', { name: '事件账本' })
  await waitFor(() => expect(within(ledger).getByRole('button', { name: '查看执行 日志类型提取' }).textContent).toContain('日志分类失败'))
  const items = within(ledger).getAllByRole('listitem')
  expect(within(items[0]).getByRole('button', { name: '查看执行 日志类型提取' })).toBeInTheDocument()
  expect(items[0].textContent).toContain('进行中 / 需处理')
  // 失败执行置顶且默认展开；成功执行折叠成一行、点开才看步骤
  expect(within(items[0]).getByRole('button', { name: /查看事件/ })).toBeInTheDocument()
  const folded = items.at(-1) as HTMLElement
  expect(within(folded).getByRole('button', { name: '查看执行 标准字段映射' })).toBeInTheDocument()
  expect(within(folded).queryByRole('button', { name: /查看事件/ })).not.toBeInTheDocument()
  expect(ledger.textContent).toContain('已完成')
})

it('offers inline actions for waiting and running runs and never leaks English event titles', async () => {
  const waiting = { id: 'run-w', kind: 'business', status: 'waiting_confirmation', message_id: 'message-1', queued_at: '2026-11-09T06:16:00Z' } as Run
  const running = { id: 'run-r', kind: 'field_mapping', status: 'running', queued_at: '2026-11-09T06:17:00Z' } as Run
  const events: Record<string, unknown[]> = {
    'run-w': [{ sequence: 1, scope_type: 'run', scope_id: 'run-w', event_type: 'run_waiting_confirmation', status: 'waiting_confirmation', created_at: '2026-11-09T06:16:10Z' }],
    'run-r': [{ sequence: 1, scope_type: 'run', scope_id: 'run-r', event_type: 'run_started', status: 'running', created_at: '2026-11-09T06:17:01Z' }],
  }
  const byId: Record<string, Run> = { 'run-w': waiting, 'run-r': running }
  vi.mocked(api.run).mockImplementation((async (id: string) => ({ ...byId[id], events: events[id] })) as typeof api.run)
  const onGoConfirm = vi.fn()
  const onStop = vi.fn()
  render(<TrajectoryLedger conversation={makeConversation([waiting, running])} onOpen={vi.fn()} onGoConfirm={onGoConfirm} onStop={onStop} canOperate />)
  const ledger = screen.getByRole('list', { name: '事件账本' })
  expect(screen.getByRole('button', { name: '查看执行 业务处理' }).textContent).toContain('等待确认')
  expect(ledger.textContent).not.toContain('run waiting confirmation')
  expect(ledger.textContent).not.toContain('未采集')
  fireEvent.click(screen.getByRole('button', { name: '去确认' }))
  expect(onGoConfirm).toHaveBeenCalledWith('run-w')
  fireEvent.click(screen.getByRole('button', { name: '停止' }))
  expect(onStop).toHaveBeenCalledWith('run-r')
})

it('renders live progress for the running run without waiting for a refetch', async () => {
  const running = { id: 'run-r', kind: 'field_mapping', status: 'running', queued_at: '2026-11-09T06:17:00Z' } as Run
  vi.mocked(api.run).mockResolvedValue({ ...running, events: [] })
  render(
    <TrajectoryLedger
      conversation={makeConversation([running])}
      onOpen={vi.fn()}
      liveEvents={{ 'run-r': [{ runId: 'run-r', sequence: 7, scopeId: 'step-live', summary: { phase: 'retrieval', operation: 'field_mapping' } }] }}
    />,
  )
  const ledger = screen.getByRole('list', { name: '事件账本' })
  // 运行中置顶且默认展开：直播步骤即时可见，不依赖明细回读
  expect(within(ledger).getByRole('button', { name: '查看事件 检索候选字段' })).toBeInTheDocument()
  expect(within(ledger).queryByRole('status')).not.toBeInTheDocument()
})

it('collapses repeated step events by scope and stage, and backfills status from the finished Run', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...succeeded, events: [
    { sequence: 2, scope_type: 'step', scope_id: 'classify', event_type: 'run_progress', status: 'running', summary: { phase: 'model_call', pipeline_stage: 'classification', operation: 'log_classification' }, created_at: '2026-11-09T06:13:30Z' },
    { sequence: 3, scope_type: 'step', scope_id: 'classify', event_type: 'run_progress', status: 'running', summary: { phase: 'model_call', pipeline_stage: 'classification', operation: 'log_classification', current_batch: 1, total_batches: 2 }, created_at: '2026-11-09T06:13:40Z' },
    { sequence: 4, scope_type: 'step', scope_id: 'classify', event_type: 'run_progress', status: 'running', summary: { phase: 'model_call', pipeline_stage: 'classification', operation: 'log_classification', progress_status: 'success', current_batch: 2, total_batches: 2 }, created_at: '2026-11-09T06:14:00Z' },
  ] })
  render(<TrajectoryLedger conversation={makeConversation([succeeded])} onOpen={vi.fn()} />)
  const ledger = screen.getByRole('list', { name: '事件账本' })
  fireEvent.click(await within(ledger).findByRole('button', { name: '标准字段映射 展开步骤' }))
  const groupRow = within(ledger).getByRole('button', { name: /日志分类/ })
  expect(groupRow).toHaveAttribute('aria-expanded', 'false')
  expect(groupRow.textContent).toContain('3 条事件')
  expect(within(ledger).queryByRole('button', { name: /查看事件 模型调用/ })).not.toBeInTheDocument()
  expect(within(ledger).queryByText('运行中')).not.toBeInTheDocument()
  fireEvent.click(groupRow)
  expect(groupRow).toHaveAttribute('aria-expanded', 'true')
  const members = within(ledger).getAllByRole('button', { name: /查看事件 模型调用/ })
  expect(members).toHaveLength(3)
  members.forEach(member => expect(member.textContent).toContain('已完成'))
})

it('localizes failure reasons so no internal English enum leaks into the ledger', async () => {
  const failed = { id: 'run-f', kind: 'log_classification', status: 'failed', message_id: 'message-1', queued_at: '2026-11-09T06:13:26Z', started_at: '2026-11-09T06:13:26Z', finished_at: '2026-11-09T06:14:11Z' } as Run
  vi.mocked(api.run).mockResolvedValue({ ...failed, events: [
    { sequence: 1, scope_type: 'step', scope_id: 'locate', event_type: 'run_progress', status: 'running', summary: { phase: 'execution', pipeline_stage: 'feature_location', operation: 'log_classification', error_code: 'feature_location_failed' }, created_at: '2026-11-09T06:13:30Z' },
  ] })
  render(<TrajectoryLedger conversation={makeConversation([failed])} onOpen={vi.fn()} />)
  const ledger = screen.getByRole('list', { name: '事件账本' })
  const row = await within(ledger).findByRole('button', { name: /查看事件/ })
  expect(row.textContent).toContain('特征定位')
  expect(row.textContent).toContain('日志类型提取')
  expect(row.textContent).toContain('特征定位失败')
  expect(row.textContent).toContain('失败')
  expect(row.textContent).not.toContain('feature_location_failed')
  expect(row.textContent).not.toContain('log_classification')
  fireEvent.click(row)
  const inspector = screen.getByRole('complementary', { name: '选中事件详情' })
  expect(inspector).toHaveTextContent('步骤')
  expect(inspector).not.toHaveTextContent(/^.*step.*$/)
})

it('explains the timeband colors with a visible legend', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...succeeded, events: [] })
  render(<TrajectoryLedger conversation={makeConversation([succeeded])} onOpen={vi.fn()} />)
  await screen.findByRole('list', { name: '事件账本' })
  const legend = screen.getByLabelText('时间条颜色图例')
  expect(legend.textContent).toContain('已完成')
  expect(legend.textContent).toContain('进行中')
  expect(legend.textContent).toContain('失败')
})

it('reads call metadata and raw content only after explicit selection', async () => {
  const diagnostic = { calls: [{ id: 'call-1', run_id: 'run-s', task_id: 'task-1', scope_id: 'step-1', provider: 'test', model: 'test-model', operation: 'field_mapping', error_code: null }], artifacts: [], timeline: [] } as unknown as DiagnosticRun
  vi.mocked(api.run).mockResolvedValue({ ...succeeded, events: [
    { sequence: 2, scope_type: 'step', scope_id: 'step-1', event_type: 'run_progress', status: 'running', summary: { phase: 'retrieval', operation: 'field_mapping' }, created_at: '2026-11-09T06:13:27Z' },
  ] })
  vi.mocked(api.userDiagnosticRun).mockResolvedValue(diagnostic)
  vi.mocked(api.userDiagnosticCall).mockResolvedValue({ ...diagnostic.calls[0], request: 'redacted by server', response: 'redacted result' })
  render(<TrajectoryLedger conversation={makeConversation([succeeded])} onOpen={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: '查看执行 标准字段映射' }))
  const inspector = screen.getByRole('complementary', { name: '选中事件详情' })
  // Run ID 只保留在选中详情面板（#522 裁量：账本行不出现）
  expect(inspector).toHaveTextContent('run-s')
  fireEvent.click(within(inspector).getByRole('button', { name: '查看模型调用' }))
  await screen.findByText('模型调用 · 1')
  expect(api.userDiagnosticCall).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /field_mapping/ }))
  fireEvent.click(screen.getByRole('tab', { name: '参数' }))
  await screen.findByText('redacted by server')
  expect(api.userDiagnosticCall).toHaveBeenCalledWith('run-s', 'call-1')
  fireEvent.keyDown(inspector, { key: 'Escape' })
  expect(screen.queryByRole('complementary', { name: '选中事件详情' })).not.toBeInTheDocument()
})

it('resizes the inspector column via drag handle and arrow keys (#529)', async () => {
  vi.mocked(api.run).mockResolvedValue({ ...succeeded, events: [] })
  render(<TrajectoryLedger conversation={makeConversation([succeeded])} onOpen={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: '查看执行 标准字段映射' }))
  const handle = screen.getByRole('separator', { name: '调整详情栏宽度' })
  expect(handle).toHaveAttribute('aria-orientation', 'vertical')
  expect(handle).not.toHaveAttribute('aria-valuenow')
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  // jsdom 无布局：测量不可用时以 380px 为基，方向键 ±16px 步进，宽度写进列容器 CSS 变量
  expect(handle).toHaveAttribute('aria-valuenow', '396')
  const columns = document.querySelector('.trajectory-columns') as HTMLElement
  expect(columns.style.getPropertyValue('--trajectory-inspector-width')).toBe('396px')
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(handle).toHaveAttribute('aria-valuenow', '380')
  fireEvent.pointerDown(handle)
  fireEvent.pointerMove(window, { clientX: 900 })
  fireEvent.pointerUp(window)
  // jsdom getBoundingClientRect 全 0：rect.right - clientX 为负，夹取到 320 下限
  expect(handle).toHaveAttribute('aria-valuenow', '320')
})
