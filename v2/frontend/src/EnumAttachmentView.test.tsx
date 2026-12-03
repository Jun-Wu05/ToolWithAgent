import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EnumAttachmentView } from './EnumAttachmentView'
import { api, type EnumPreview } from './api'

vi.mock('./api', () => ({ api: { enumPreview: vi.fn() } }))

const previewRow = (field: string, original: string, mapped: string, mappingType = 'EQUAL') => ({ '目标字段': field, '原始值': original, '映射值': mapped, mappingType })
const previewResult = (current: boolean, total = 12): EnumPreview => ({
  file_id: 'f-enum', name: 'enum.xlsx', current,
  sheets: [{ name: '事件结果', count: total }, { name: '事件级别', count: 6 }],
  sheet: { name: '事件结果', page: 1, size: 50, total, rows: [previewRow('事件结果', 'success', '成功'), previewRow('事件结果', 'fail', '失败')] },
})
afterEach(() => { cleanup(); vi.mocked(api.enumPreview).mockReset() })

it('hosts the full rules table with sheet tabs, search, sort and pagination', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true, 120))
  const onFill = vi.fn()
  render(<EnumAttachmentView fileId="f-enum" canOperate onFill={onFill} onBack={vi.fn()} />)
  await screen.findByRole('heading', { name: '枚举附件规则' })
  // 工作区视图始终展开：直接按全量分页（size 50）取数，不再有对话流内的折叠态。
  expect(api.enumPreview).toHaveBeenCalledWith('f-enum', { sheet: undefined, q: '', page: 1, size: 50, sort: undefined })
  expect(screen.getByText('待填充')).toBeInTheDocument()
  expect(document.querySelector('.enum-result-state .status-dot')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText(/附件：enum.xlsx · 本次上传 2 个工作表 · 共 126 条规则/)).toBeInTheDocument()
  // 表格本体必须随控件一起在：移除表格只留控件不能通过本测试。
  expect(screen.getByRole('table')).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: /原始值/ })).toBeInTheDocument()
  expect(screen.getByText('success')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: /事件结果 120/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: /事件级别 6/ }))
  await waitFor(() => expect(api.enumPreview).toHaveBeenCalledWith('f-enum', expect.objectContaining({ sheet: '事件级别', page: 1, size: 50 })))
  fireEvent.change(screen.getByLabelText('搜索全部映射'), { target: { value: 'success' } })
  await waitFor(() => expect(api.enumPreview).toHaveBeenCalledWith('f-enum', expect.objectContaining({ q: 'success', size: 50 })))
  fireEvent.click(screen.getByRole('button', { name: '按原始值排序' }))
  await waitFor(() => expect(api.enumPreview).toHaveBeenCalledWith('f-enum', expect.objectContaining({ sort: '原始值' })))
  fireEvent.click(screen.getByRole('button', { name: '按原始值排序' }))
  await waitFor(() => expect(api.enumPreview).toHaveBeenCalledWith('f-enum', expect.objectContaining({ sort: '-原始值' })))
  fireEvent.click(screen.getByRole('button', { name: '下一页' }))
  await waitFor(() => expect(api.enumPreview).toHaveBeenCalledWith('f-enum', expect.objectContaining({ page: 2 })))
})

it('keeps history read-only and routes back through onBack when not filling', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(false))
  const onFill = vi.fn()
  const onBack = vi.fn()
  render(<EnumAttachmentView fileId="f-enum" canOperate onFill={onFill} onBack={onBack} />)
  await screen.findByText('历史预览')
  expect(screen.queryByRole('button', { name: '开始填充' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '返回结果列表' }))
  expect(onBack).toHaveBeenCalledTimes(1)
})

it('disables back while filling so a pending submission cannot be abandoned into a duplicate', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true))
  const onBack = vi.fn()
  render(<EnumAttachmentView fileId="f-enum" canOperate onFill={vi.fn()} onBack={onBack} fillForm={<p>填充表单</p>} />)
  await screen.findByText('填充表单')
  const back = screen.getByRole('button', { name: '返回结果列表' })
  expect(back).toBeDisabled()
})

it('refetches when the conversation generation changes so a superseded attachment loses fill', async () => {
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true))
  const view = render(<EnumAttachmentView fileId="f-enum" canOperate generation="f-old" onBack={vi.fn()} />)
  await screen.findByRole('heading', { name: '枚举附件规则' })
  const callsAfterFirstRender = vi.mocked(api.enumPreview).mock.calls.length
  view.rerender(<EnumAttachmentView fileId="f-enum" canOperate generation="f-new" onBack={vi.fn()} />)
  await waitFor(() => expect(vi.mocked(api.enumPreview).mock.calls.length).toBeGreaterThan(callsAfterFirstRender))
  expect(vi.mocked(api.enumPreview)).toHaveBeenLastCalledWith('f-enum', expect.objectContaining({ page: 1 }))
})

it('shows a retry path when the preview read fails', async () => {
  vi.mocked(api.enumPreview).mockRejectedValueOnce(new Error('network'))
  render(<EnumAttachmentView fileId="f-enum" canOperate onBack={vi.fn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('结果读取失败')
  vi.mocked(api.enumPreview).mockResolvedValue(previewResult(true))
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await screen.findByRole('heading', { name: '枚举附件规则' })
})
