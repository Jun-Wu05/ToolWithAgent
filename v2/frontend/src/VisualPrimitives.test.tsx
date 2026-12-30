import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrandMark, CopyButton, ContextPanel, ICON_NAMES, Icon, OverflowMenu, ResultCard, SegmentedControl, StatusText, TaskHintBar, ToolCallBlock, fmtMs, fmtTokens, overflowMenuPosition } from './VisualPrimitives'

afterEach(cleanup)
describe('approved visual primitives', () => {
  it.each([['queued', '排队中'], ['running', '运行中'], ['waiting_confirmation', '等待确认'], ['failed', '失败'], ['succeeded', '已完成'], ['cancelled', '已取消'], ['constructor', '未知状态']])('pairs %s with visible text', (status, label) => {
    render(<StatusText status={status} />)
    expect(screen.getByText(label)).toBeVisible()
    expect(document.querySelector('.status-dot')).toHaveAttribute('aria-hidden', 'true')
  })
  it('leaves no task hint space when idle', () => {
    render(<TaskHintBar state={null} title="空闲" />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
  it.each(['running', 'waiting_confirmation', 'failed'] as const)('renders the %s hint with its action', state => {
    const action = vi.fn()
    render(<TaskHintBar state={state} title="规则任务" description="查看当前结果"><button onClick={action}>查看</button></TaskHintBar>)
    expect(screen.getByRole('status')).toHaveTextContent('规则任务')
    fireEvent.click(screen.getByRole('button', { name: '查看' }))
    expect(action).toHaveBeenCalledOnce()
  })
  it('keeps tool input and output collapsed until requested', () => {
    render(<ToolCallBlock name="semantic_lookup" status="succeeded" input="INPUT" output="OUTPUT" durationMs={1200} tokens={8400} />)
    const toggle = screen.getByRole('button', { name: /semantic_lookup/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('INPUT')).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('INPUT')).toBeVisible()
    expect(screen.getByText('OUTPUT')).toBeVisible()
    expect(toggle).toHaveTextContent('1.2 秒 · 8.4k Token')
    fireEvent.click(toggle)
    expect(screen.queryByText('OUTPUT')).not.toBeInTheDocument()
  })
  it('uses accessible tabs, keeps tab contents and restores the initiating focus', () => {
    const origin = document.createElement('button'); document.body.append(origin); origin.focus()
    const close = vi.fn()
    const view = render(<ContextPanel panel={{ type: 'execution', id: 'r1' }} title="规则执行" onClose={close} tabs={[
      { id: 'timeline', label: '执行时间线', content: <p>步骤完成</p> },
      { id: 'io', label: '输入与输出', content: <input aria-label="未发送参数" defaultValue="草稿" /> },
    ]} />)
    const panel = screen.getByLabelText('执行详情')
    expect(within(panel).getByRole('button', { name: '关闭执行详情' })).toHaveFocus()
    const first = screen.getByRole('tab', { name: '执行时间线' })
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: '输入与输出' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(screen.getByLabelText('未发送参数'), { target: { value: '保留输入' } })
    fireEvent.keyDown(screen.getByRole('tab', { name: '输入与输出' }), { key: 'Home' })
    expect(screen.getByText('步骤完成')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '输入与输出' }))
    expect(screen.getByLabelText('未发送参数')).toHaveValue('保留输入')
    fireEvent.keyDown(panel, { key: 'Escape' }); expect(close).toHaveBeenCalledOnce()
    view.unmount(); expect(origin).toHaveFocus(); origin.remove()
  })
  it.each([[null, '—'], [0, '0 ms'], [999, '999 ms'], [1000, '1.0 秒'], [61000, '1 分 1 秒']])('formats duration %s', (value, expected) => {
    expect(fmtMs(value as number | null)).toBe(expected)
  })
  it.each([[null, '—'], [0, '0'], [999, '999'], [1000, '1k'], [8400, '8.4k']])('formats token count %s', (value, expected) => {
    expect(fmtTokens(value as number | null)).toBe(expected)
  })
  it('renders the unified result card shell: one h3 title, optional meta, content and actions', () => {
    render(<ResultCard title="日志类型提取完成" meta={<span>11月26日 14:00</span>} actions={<button>查看产物</button>}><p>已识别出 3 类日志。</p></ResultCard>)
    const card = screen.getByRole('button', { name: '查看产物' }).closest('article') as HTMLElement
    expect(within(card).getByRole('heading', { level: 3, name: '日志类型提取完成' })).toBeVisible()
    expect(within(card).getAllByRole('heading').length).toBe(1)
    expect(within(card).getByText('11月26日 14:00')).toBeVisible()
    expect(within(card).getByText('已识别出 3 类日志。')).toBeVisible()
  })
  it('renders an optional leading slot before the title (#542)', () => {
    render(<ResultCard leading={<span data-testid="leading-icon" />} title="日志类型提取完成" />)
    const leading = screen.getByTestId('leading-icon')
    const first = leading.closest('.result-card-head')?.firstElementChild
    expect(first).toHaveClass('result-card-leading')
    expect(first).toContainElement(leading)
  })
  it('keeps overflow actions hidden until expanded, closes after selection or Escape and restores toggle focus', () => {
    const picked = vi.fn()
    render(<OverflowMenu items={[
      { key: 'download', label: '下载产物', onSelect: picked },
      { key: 'export', label: '导出入口规则', disabled: true, onSelect: picked },
    ]} label="更多操作" />)
    const toggle = screen.getByRole('button', { name: '更多操作' })
    expect(toggle).toHaveAttribute('aria-haspopup', 'menu')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.click(toggle)
    const menu = screen.getByRole('menu', { name: '更多操作' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const disabled = within(menu).getByRole('menuitem', { name: '导出入口规则' })
    expect(disabled).toBeDisabled()
    fireEvent.click(within(menu).getByRole('menuitem', { name: '下载产物' }))
    expect(picked).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    // 选择后焦点归还触发钮，键盘用户不丢失位置。
    expect(toggle).toHaveFocus()
    fireEvent.click(toggle)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(toggle).toHaveFocus()
    expect(picked).toHaveBeenCalledOnce()
  })
  it('navigates overflow menu items with arrow keys and Home/End, skipping disabled items', () => {
    const picked = vi.fn()
    render(<OverflowMenu items={[
      { key: 'open', label: '查看产物', onSelect: picked },
      { key: 'export', label: '导出入口规则', disabled: true, onSelect: picked },
      { key: 'enum', label: '提取字段枚举值', onSelect: picked },
    ]} label="更多操作" />)
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    const menu = screen.getByRole('menu', { name: '更多操作' })
    const [open, , enumItem] = within(menu).getAllByRole('menuitem')
    open.focus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(enumItem).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(open).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(enumItem).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Home' })
    expect(open).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'End' })
    expect(enumItem).toHaveFocus()
  })
  it('computes fixed placement: default down, flips up only when below lacks room and above is roomier (#529)', () => {
    const viewport = [1000, 800] as const
    // 下方放得下 → 向下
    expect(overflowMenuPosition({ top: 100, bottom: 140, left: 800, right: 900 }, { width: 160, height: 100 }, ...viewport))
      .toEqual({ left: 740, top: 146, placement: 'down' })
    // 下方放不下、上方更宽裕 → 向上翻转
    expect(overflowMenuPosition({ top: 700, bottom: 740, left: 800, right: 900 }, { width: 160, height: 100 }, ...viewport))
      .toEqual({ left: 740, top: 594, placement: 'up' })
    // 两侧都放不下 → 留在下方并夹取到 12px 边距内（内部滚动兜底）
    expect(overflowMenuPosition({ top: 100, bottom: 500, left: 0, right: 90 }, { width: 160, height: 900 }, ...viewport))
      .toEqual({ left: 12, top: 12, placement: 'down' })
  })
  it('portals the menu to body and fixes its position within viewport margins (#529)', () => {
    render(<OverflowMenu items={[{ key: 'a', label: '动作甲', onSelect: vi.fn() }]} label="更多操作" />)
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    const menu = screen.getByRole('menu', { name: '更多操作' })
    expect(menu.parentElement).toBe(document.body)
    // jsdom 无布局：触发钮 rect 全 0、菜单未测量 → 上下左右都夹取到 12px 边距下限
    expect(menu.style.left).toBe('12px')
    expect(menu.style.top).toBe('12px')
    expect(menu.getAttribute('data-placement')).toBe('down')
  })
  it('marks destructive items with the danger tone and exposes disabled reasons on hover (#529)', () => {
    render(<OverflowMenu items={[
      { key: 'clear', label: '清空业务数据（保留历史）', onSelect: vi.fn(), danger: true },
      { key: 'rename', label: '重命名会话', onSelect: vi.fn(), disabled: true, disabledReason: '执行进行中' },
    ]} label="会话操作" />)
    fireEvent.click(screen.getByRole('button', { name: '会话操作' }))
    const menu = screen.getByRole('menu', { name: '会话操作' })
    expect(within(menu).getByRole('menuitem', { name: '清空业务数据（保留历史）' }).className).toContain('danger')
    expect(within(menu).getByRole('menuitem', { name: '重命名会话' })).toHaveAttribute('title', '执行进行中')
  })
})


it('returns focus to the latest trigger when one context replaces another', () => {
  function SwitchingContext() {
    const [selected, setSelected] = useState<string | null>(null)
    return <><button onClick={() => setSelected('a')}>查看 A</button><button onClick={() => setSelected('b')}>查看 B</button>{selected && <ContextPanel key={selected} panel={{type: 'artifact', id: selected}} title={selected} onClose={() => setSelected(null)} tabs={[{id: 'preview', label: '内容预览', content: <p>{selected}</p>}]} />}</>
  }
  render(<SwitchingContext />)
  const a = screen.getByRole('button', {name: '查看 A'}), b = screen.getByRole('button', {name: '查看 B'})
  a.focus(); fireEvent.click(a)
  expect(screen.getByRole('button', {name: '关闭产物详情'})).toHaveFocus()
  b.focus(); fireEvent.click(b)
  fireEvent.click(screen.getByRole('button', {name: '关闭产物详情'}))
  expect(b).toHaveFocus()
})


it('traps narrow context focus, closes via mask and returns focus to the trigger', () => {
  const previous = window.matchMedia
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) })
  try {
    const close = vi.fn()
    const trigger = document.createElement('button'); document.body.append(trigger); trigger.focus()
    const view = render(<ContextPanel panel={{type: 'task', id: 'conv'}} title="任务上下文" onClose={close} tabs={[{id: 'facts', label: '任务信息', content: <button>最后一个动作</button>}]} />)
    const panel = screen.getByRole('dialog', { name: '任务上下文' })
    const first = screen.getByRole('button', {name: '关闭任务上下文'})
    const last = screen.getByRole('button', {name: '最后一个动作'})
    last.focus(); fireEvent.keyDown(panel, {key: 'Tab'}); expect(first).toHaveFocus()
    fireEvent.keyDown(panel, {key: 'Tab', shiftKey: true}); expect(last).toHaveFocus()
    view.rerender(<ContextPanel panel={{type: 'task', id: 'conv'}} title="任务上下文" onClose={close} tabs={[
      {id: 'facts', label: '任务信息', content: <p>只有任务事实</p>},
      {id: 'artifacts', label: '产物与草稿', content: <button>隐藏页动作</button>},
    ]} />)
    const activeTab = screen.getByRole('tab', {name: '任务信息'})
    activeTab.focus(); fireEvent.keyDown(panel, {key: 'Tab'}); expect(first).toHaveFocus()
    fireEvent.keyDown(panel, {key: 'Tab', shiftKey: true}); expect(activeTab).toHaveFocus()
    fireEvent.click(screen.getByRole('button', {name: '收起任务上下文'})); expect(close).toHaveBeenCalledOnce()
    view.unmount(); expect(trigger).toHaveFocus(); trigger.remove()
  } finally { Object.defineProperty(window, 'matchMedia', {configurable: true, value: previous}) }
})

it('reports copy failure and drops a delayed success after the source changes', async () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  let finish!: () => void
  const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  try {
    const view = render(<CopyButton text="old" label="复制记录" />)
    fireEvent.click(screen.getByRole('button', {name: '复制记录'}))
    await screen.findByText('复制失败，请展开内容手动复制。')
    fireEvent.click(screen.getByRole('button', {name: '复制记录'}))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    view.rerender(<CopyButton text="new" label="复制记录" />)
    await act(async () => finish())
    expect(screen.queryByText('已复制')).not.toBeInTheDocument()
    expect(screen.queryByText(/复制失败/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '复制记录'})).toBeEnabled()
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})

describe('self-authored inline SVG icon set (#479)', () => {
  it.each(ICON_NAMES)('renders %s as an accessible inline SVG without external icon packages', name => {
    const { container } = render(<Icon name={name} size={16} />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('data-icon', name)
    expect(svg).toHaveAttribute('viewBox', '0 0 16 16')
    expect(svg?.querySelectorAll('path, circle').length).toBeGreaterThan(0)
  })

  it('renders the geometric BrandMark SVG instead of a letter placeholder', () => {
    const { container } = render(<BrandMark />)
    const mark = container.querySelector('.brand-mark')
    expect(mark).toHaveAttribute('aria-hidden', 'true')
    expect(mark?.textContent).toBe('')
    expect(mark?.querySelector('svg[data-icon="brand"]')).not.toBeNull()
  })
})

describe('SegmentedControl (#548)', () => {
  const options = [{ id: 'conversation', label: '对话' }, { id: 'trace', label: '轨迹' }] as const

  it('renders a tablist with roving tabindex and correct aria-selected', () => {
    render(<SegmentedControl label="工作区视图" value="conversation" options={options} onChange={vi.fn()} />)
    const list = screen.getByRole('tablist', { name: '工作区视图' })
    expect(within(list).getByRole('tab', { name: '对话' })).toHaveAttribute('aria-selected', 'true')
    expect(within(list).getByRole('tab', { name: '对话' })).toHaveAttribute('tabindex', '0')
    expect(within(list).getByRole('tab', { name: '轨迹' })).toHaveAttribute('aria-selected', 'false')
    expect(within(list).getByRole('tab', { name: '轨迹' })).toHaveAttribute('tabindex', '-1')
  })

  it('moves selection and focus with arrow keys, Home/End and wraps around', () => {
    const change = vi.fn()
    render(<SegmentedControl label="工作区视图" value="conversation" options={options} onChange={change} />)
    const list = screen.getByRole('tablist', { name: '工作区视图' })
    screen.getByRole('tab', { name: '对话' }).focus()
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(change).toHaveBeenCalledWith('trace')
    expect(screen.getByRole('tab', { name: '轨迹' })).toHaveFocus()
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(change).toHaveBeenLastCalledWith('conversation')
    fireEvent.keyDown(list, { key: 'Home' })
    expect(change).toHaveBeenLastCalledWith('conversation')
    expect(screen.getByRole('tab', { name: '对话' })).toHaveFocus()
    fireEvent.keyDown(list, { key: 'End' })
    expect(change).toHaveBeenLastCalledWith('trace')
    expect(screen.getByRole('tab', { name: '轨迹' })).toHaveFocus()
    fireEvent.keyDown(list, { key: 'ArrowLeft' })
    expect(change).toHaveBeenLastCalledWith('conversation')
  })

  it('keeps the first tab tabbable and nothing selected when the value is outside the options (tasks/runs views)', () => {
    render(<SegmentedControl label="工作区视图" value="tasks" options={options} onChange={vi.fn()} />)
    const list = screen.getByRole('tablist', { name: '工作区视图' })
    expect(within(list).getByRole('tab', { name: '对话' })).toHaveAttribute('aria-selected', 'false')
    expect(within(list).getByRole('tab', { name: '对话' })).toHaveAttribute('tabindex', '0')
    expect(within(list).getByRole('tab', { name: '轨迹' })).toHaveAttribute('tabindex', '-1')
  })
})

