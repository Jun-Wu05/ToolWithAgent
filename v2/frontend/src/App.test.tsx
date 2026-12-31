import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { api, saveDownload, type Conversation, type FieldMappingArtifact } from './api'

vi.mock('./api', () => ({
  saveDownload: vi.fn(),
  api: {
    me: vi.fn(), identities: vi.fn(), selectIdentity: vi.fn(), conversations: vi.fn(), createConversation: vi.fn(), userTasks: vi.fn(), userRuns: vi.fn(),
    conversation: vi.fn(), sendMessage: vi.fn(), uploadFile: vi.fn(), logParse: vi.fn(), submitLogKnowledge: vi.fn(), retryRun: vi.fn(), cancelToken: vi.fn(), cancelRun: vi.fn(), confirmationToken: vi.fn(), confirmRun: vi.fn(), run: vi.fn(), eventsUrl: vi.fn(), fieldMapping: vi.fn(), mappingView: vi.fn(), mappingDownload: vi.fn(), artifactContent: vi.fn(), operation: vi.fn(), createMappingDraft: vi.fn(), mappingDraft: vi.fn(), standardFields: vi.fn(), saveMapping: vi.fn(), confirmMapping: vi.fn(), mappingCandidates: vi.fn(), applyMappingDraft: vi.fn(), discardMappingDraft: vi.fn(), deleteConversation: vi.fn(), renameConversation: vi.fn(), adminOverview: vi.fn(), adminRuns: vi.fn(), adminCancelRun: vi.fn(), adminForceStop: vi.fn(), adminAuditEvents: vi.fn(), fieldPreview: vi.fn(), diagnosticRuns: vi.fn(), diagnosticRun: vi.fn(), diagnosticCall: vi.fn(), diagnosticBundle: vi.fn(), userDiagnosticRun: vi.fn(), enumPreview: vi.fn()
  }
}))
class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  static instances: FakeEventSource[] = []
  constructor(public url: string) { FakeEventSource.instances.push(this) }
  close() { this.readyState = FakeEventSource.CLOSED }
}
const summary = { id: 'conv-1', title: '日志任务', created_at: '2026-09-23T01:00:00Z', updated_at: '2026-09-23T01:00:00Z' }
const detail = { ...summary, messages: [], files: [], runs: [] }
const baseConversation = api.conversation
const linkRecentFixture = (conversation: Conversation): Conversation => {
  const messages = [...conversation.messages]
  const artifacts = (conversation.artifacts || []).map(artifact => {
    const id = ('result_message_id' in artifact && artifact.result_message_id) || `fixture-result-${artifact.id}`
    if (!messages.some(message => message.id === id)) messages.push({ id, actor: 'assistant', content: '结果已发布', run_id: artifact.run_id })
    return { ...artifact, result_message_id: id }
  })
  for (const file of conversation.files) {
    if (file.active === false || messages.some(message => message.kind === 'file' && message.payload?.file_id === file.id)) continue
    messages.push({ id: `fixture-file-${file.id}`, actor: 'user', kind: 'file', content: '', payload: { file_id: file.id, name: file.name } })
  }
  for (const change of conversation.field_changes || []) {
    if (!messages.some(message => message.run_id === change.run_id)) messages.push({ id: `fixture-change-${change.run_id}`, actor: 'assistant', content: '字段变更', run_id: change.run_id })
  }
  return { ...conversation, messages, artifacts }
}
const renderApp = () => {
  vi.spyOn(api, 'conversation').mockImplementation(async id => linkRecentFixture(await baseConversation(id)))
  return render(<App />)
}
const openFirstTrace = () => {
  fireEvent.click(screen.getByRole('tab', { name: '轨迹' }))
  const trace = screen.getByRole('region', { name: '执行轨迹' })
  fireEvent.click(within(trace).getAllByRole('button', { name: /查看执行/ })[0])
  return trace
}
beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource)
  localStorage.clear(); sessionStorage.clear(); FakeEventSource.instances = []
  vi.mocked(api.me).mockResolvedValue({ id: 'u1', display_name: '测试用户', role: 'user' })
  vi.mocked(api.identities).mockResolvedValue({ items: [] })
  vi.mocked(api.conversations).mockResolvedValue({ items: [summary] })
  vi.mocked(api.conversation).mockResolvedValue(detail)
  vi.mocked(api.userTasks).mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50 })
  vi.mocked(api.userRuns).mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50 })
  vi.mocked(api.diagnosticRuns).mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50 })
  vi.mocked(api.createConversation).mockResolvedValue(summary)
  vi.mocked(api.sendMessage).mockResolvedValue({ id: 'm1', content: '检查日志', actor: 'user' })
  vi.mocked(api.uploadFile).mockResolvedValue({ file: { id: 'f1', name: 'log.txt' }, task: { id: 't1', status: 'queued' }, run: { id: 'r1', status: 'queued' } })
  vi.mocked(api.logParse).mockResolvedValue({ task: { id: 't2', status: 'queued' }, run: { id: 'r2', status: 'queued' } })
  vi.mocked(api.submitLogKnowledge).mockResolvedValue({ task: { id: 't3', status: 'queued' }, run: { id: 'r3', status: 'queued' } })
  vi.mocked(api.fieldMapping).mockResolvedValue({ task: { id: 'tm1', status: 'queued' }, run: { id: 'rm1', status: 'queued' } })
  vi.mocked(api.mappingView).mockResolvedValue({ artifact_id: 'map-1', sub_rules: [{ id: '0', name: '登录', field_count: 1 }], sub_rule_id: '0', items: [{ source_path: 'src_ip', samples: ['敏感样例'], expanded_samples: [{ value: '敏感样例', line_number: 1 }], standard_field: '源地址', evidence: '名称匹配', status: 'matched', warning: '', user_modified: false }], total: 1, page: 1, page_size: 50, sample_line_reference: 'log_entry' })
  vi.mocked(api.createMappingDraft).mockResolvedValue({ id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 0, status: 'active', changed_count: 0, operation_count: 0, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null })
  vi.mocked(api.mappingDraft).mockImplementation(async () => ({ id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 0, status: 'active', changed_count: 0, operation_count: 0, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }))
  vi.mocked(api.standardFields).mockResolvedValue({ items: [] })
  vi.mocked(api.mappingDownload).mockResolvedValue({ name: 'mappedconfig_Base64.txt', blob: new Blob(['payload']) })
  vi.mocked(api.artifactContent).mockResolvedValue({ config: { field: '真实值' } })
  vi.mocked(api.run).mockImplementation(async id => ({ id, status: 'queued' }))
  vi.mocked(api.cancelToken).mockResolvedValue({ token: 'cancel-token' })
  vi.mocked(api.cancelRun).mockResolvedValue({ id: 'r2', status: 'cancelled' })
  vi.mocked(api.eventsUrl).mockImplementation((id, after) => '/events/' + id + '?after=' + after)
})
afterEach(() => { cleanup(); api.conversation = baseConversation; vi.resetAllMocks(); vi.unstubAllGlobals() })
describe('V2 workbench', () => {
  it('shows only the supplied recent conversation Run statuses', async () => {
    vi.mocked(api.conversations).mockResolvedValue({ items: [
      { ...summary, latest_run_status: 'running' },
      { ...summary, id: 'conv-empty', title: '空会话', latest_run_status: null },
    ] })
    renderApp()
    const running = (await screen.findByText('日志任务', { selector: '.recent-name' })).closest('button')!
    expect(running.querySelector('.status-text')).toHaveTextContent('运行中')
    expect(running.querySelector('.status-dot')).toHaveClass('tone-info')
    const empty = screen.getByText('空会话', { selector: '.recent-name' }).closest('button')!
    expect(empty.querySelector('.status-text')).toBeNull()
  })

  it('sends the empty-state capability template directly and hides sample log cards', async () => {
    vi.mocked(api.conversations).mockResolvedValue({ items: [] })
    renderApp()
    expect(await screen.findByRole('heading', { name: '从一句话或一个文件开始' })).toBeInTheDocument()
    expect(document.querySelectorAll('.empty-template')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /你能做什么/ }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '你能做什么？'))
  })

  it('shows the capability template in a newly created empty conversation and sends in it', async () => {
    const emptyConv = { id: 'conv-new', title: '新会话', created_at: '2026-12-03T03:15:00Z', updated_at: '2026-12-03T03:15:00Z' }
    vi.mocked(api.createConversation).mockResolvedValue(emptyConv)
    vi.mocked(api.conversations)
      .mockResolvedValueOnce({ items: [summary] })
      .mockResolvedValue({ items: [emptyConv, summary] })
    vi.mocked(api.conversation).mockImplementation(async id =>
      id === 'conv-new'
        ? { ...emptyConv, messages: [], files: [], runs: [] }
        : { ...detail, messages: [{ id: 'm-1', actor: 'user', content: '已有消息' }] }
    )
    renderApp()
    await screen.findByText('已有消息')
    fireEvent.click(screen.getByRole('button', { name: '新建会话' }))
    expect(await screen.findByRole('heading', { name: '从一句话或一个文件开始' })).toBeInTheDocument()
    expect(document.querySelectorAll('.empty-template')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /你能做什么/ }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-new', '你能做什么？'))
  })

  it('reports a failed sample dictionary load from chip without uploading (#476)', async () => {
    const chips = [{ type: 'action', id: 'load_sample_enum', label: '载入示例字典' }]
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'am-1', actor: 'assistant', content: '文件校验完成。想做什么？', payload: { suggestions: chips } }] })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '载入示例字典' }))
    await screen.findByText(/示例资源加载失败/)
    expect(api.uploadFile).not.toHaveBeenCalled()
    expect(api.sendMessage).not.toHaveBeenCalled()
  })

  it('offers the attachment dual-path chips and loads the sample dictionary (#476)', async () => {
    const chips = [
      { type: 'action', id: 'upload_enum_attachment', label: '上传映射附件' },
      { type: 'action', id: 'load_sample_enum', label: '载入示例字典' },
      { type: 'action', id: 'log_parse', label: '日志类型提取', file_id: 'f0' },
    ]
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'am-1', actor: 'assistant', content: '文件校验完成。想做什么？', payload: { suggestions: chips } }], files: [{ id: 'f0', name: 'log.txt', parse_status: 'succeeded' }, { id: 'f1', name: 'sample-enum-mapping.xlsx', parse_status: 'succeeded', role: 'enum_mapping' }] })
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(['xlsx-bytes'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) }))
    vi.stubGlobal('fetch', fetchMock)
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '上传映射附件' }))
    expect(clickSpy).toHaveBeenCalled()
    // #496 E1：附件 chip 专用选择器——选择即钉 enum_mapping，非映射文件不再被 auto 嗅探降级归主数据。
    const enumInput = document.querySelector('input[aria-label="选择映射附件"]') as HTMLInputElement
    expect(enumInput).not.toBeNull()
    fireEvent.change(enumInput, { target: { files: [new File(['bytes'], 'notes.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] } })
    await screen.findByText('notes.xlsx')
    fireEvent.click(screen.getByRole('button', { name: '上传' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.any(File), 'enum_mapping', false))
    fireEvent.click(screen.getByRole('button', { name: '载入示例字典' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.any(File), 'enum_mapping', false))
    const inlineNotice = (await screen.findByText(/示例字典已载入/)).closest('.composer-inline-notice') as HTMLElement
    expect(inlineNotice).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith('/samples/sample-enum-mapping.xlsx')
    fireEvent.click(within(inlineNotice).getByRole('button', { name: '填入输入框' }))
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('提取 threat_type 的枚举值')
    expect(screen.queryByText(/示例字典已载入/)).not.toBeInTheDocument()
    // #496 E2：同步双击示例字典 chip，载入 ref 锁去重——只多发一次请求。
    const uploadsBefore = vi.mocked(api.uploadFile).mock.calls.length
    const fetchesBefore = fetchMock.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '载入示例字典' }))
    fireEvent.click(screen.getByRole('button', { name: '载入示例字典' }))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(fetchesBefore + 1))
    await waitFor(() => expect(vi.mocked(api.uploadFile).mock.calls.length).toBe(uploadsBefore + 1))
  })

  it('opens a Run from another conversation through history and keeps unsent text', async () => {
    const second = { ...summary, id: 'conv-2', title: '历史会话' }
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, second] })
    vi.mocked(api.conversation).mockImplementation(async id => id === second.id ? { ...detail, ...second, runs: [{ id: 'run-2', task_id: 'task-2', kind: 'user_request', status: 'failed', message_id: 'message-2' }] } : detail)
    vi.mocked(api.userRuns).mockResolvedValue({ page: 1, page_size: 50, total: 1, items: [{
      id: 'run-2', task_id: 'task-2', kind: 'user_request', status: 'failed', conversation_id: second.id,
      conversation_title: second.title, message_id: 'message-2', created_at: '2026-10-28T00:00:00Z', updated_at: '2026-10-28T00:00:00Z',
    }] })
    vi.mocked(api.run).mockResolvedValue({ id: 'run-2', task_id: 'task-2', kind: 'user_request', status: 'failed', message_id: 'message-2' })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '未发送的草稿' } })
    fireEvent.click(within(screen.getByRole('navigation', { name: '会话导航' })).getByRole('button', { name: '我的执行' }))
    fireEvent.click(await screen.findByRole('button', { name: '回到原会话并查看执行' }))
    await waitFor(() => expect(api.conversation).toHaveBeenCalledWith('conv-2'))
    await waitFor(() => expect(api.run).toHaveBeenCalledWith('run-2'))
    expect(screen.queryByRole('textbox', { name: '消息内容' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '轨迹' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: '对话' }))
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('未发送的草稿')
  })
  it('restores the selected conversation and persists the theme', async () => {
    renderApp()
    expect(await screen.findByRole('heading', { name: '日志任务' })).toBeInTheDocument()
    expect(api.conversation).toHaveBeenCalledWith('conv-1')
    // U6 #548：主题切换收进「会话操作」菜单
    fireEvent.click(screen.getByRole('button', { name: '会话操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '切换深色主题' }))
    expect(localStorage.getItem('twa-v2-theme')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
  it('sends text and uploads a file to the current conversation', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'log.txt', parse_status: 'succeeded' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '检查日志' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '检查日志'))
    const input = screen.getByLabelText('选择文件')
    fireEvent.change(input, { target: { files: [new File(['line'], 'log.txt', { type: 'text/plain' })] } })
    fireEvent.click(screen.getByRole('button', { name: '上传' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.objectContaining({ name: 'log.txt' }), 'auto', false))
    await waitFor(() => expect(screen.queryByLabelText('待上传文件')).not.toBeInTheDocument())
    expect(await screen.findByText('log.txt')).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
  })
  describe('#513 侧栏入口收敛与会话自动命名', () => {
    it('侧栏展平任务/执行入口且不再有「当前会话」项，返回会话走顶栏 tab', async () => {
      renderApp()
      const nav = within(await screen.findByRole('navigation', { name: '会话导航' }))
      expect(nav.queryByRole('button', { name: '当前会话' })).not.toBeInTheDocument()
      expect(screen.queryByText('历史记录')).not.toBeInTheDocument()
      // 一击可达：无需展开任何折叠项（页内 UserHistory 的 h2 与 header h1 同名，限定 level 排除歧义）
      fireEvent.click(nav.getByRole('button', { name: '我的任务' }))
      await screen.findByRole('heading', { name: '我的任务', level: 1 })
      fireEvent.click(nav.getByRole('button', { name: '我的执行' }))
      await screen.findByRole('heading', { name: '我的执行', level: 1 })
      // 返回会话路径仍可达：顶栏「对话」tab（另一条路径是最近会话列表）
      fireEvent.click(screen.getByRole('tab', { name: '对话' }))
      expect(await screen.findByRole('textbox', { name: '消息内容' })).toBeInTheDocument()
    })
    it('默认标题「新会话」会话发送首条文字后自动命名并刷新列表与标题', async () => {
      const NAMED = '帮我把这段日志按照威胁类型分类并且导出报'
      const fresh = { id: 'conv-1', title: '新会话', created_at: summary.created_at, updated_at: summary.updated_at }
      vi.mocked(api.conversations)
        .mockResolvedValueOnce({ items: [fresh] })
        .mockResolvedValue({ items: [{ ...fresh, title: NAMED }] })
      vi.mocked(api.conversation)
        .mockResolvedValueOnce({ ...detail, title: '新会话' })
        .mockResolvedValue({ ...detail, title: NAMED })
      vi.mocked(api.renameConversation).mockResolvedValue({ ...fresh, title: NAMED })
      renderApp()
      await screen.findByRole('heading', { name: '新会话' })
      fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '帮我把这段日志按照威胁类型分类并且导出报告' } })
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
      await waitFor(() => expect(api.renameConversation).toHaveBeenCalledWith('conv-1', NAMED))
      expect(await screen.findByText(NAMED, { selector: '.recent-name' })).toBeInTheDocument()
      expect(await screen.findByRole('heading', { name: NAMED })).toBeInTheDocument()
    })
    it('手动改过名的会话发送时不覆盖标题', async () => {
      renderApp()
      await screen.findByRole('heading', { name: '日志任务' })
      fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '再来一条指令' } })
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
      await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '再来一条指令'))
      // 等 refreshActive 落地后再断言负向，排除改名回调尚在途的时序
      await waitFor(() => expect(api.conversation).toHaveBeenCalledTimes(2))
      expect(api.renameConversation).not.toHaveBeenCalled()
    })
    it('纯文件上传不触发自动命名', async () => {
      const fresh = { ...summary, title: '新会话' }
      vi.mocked(api.conversations).mockResolvedValue({ items: [fresh] })
      vi.mocked(api.conversation).mockResolvedValue({ ...detail, title: '新会话', files: [{ id: 'f1', name: 'log.txt', parse_status: 'succeeded' }] })
      renderApp()
      await screen.findByRole('heading', { name: '新会话' })
      fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['line'], 'log.txt', { type: 'text/plain' })] } })
      fireEvent.click(screen.getByRole('button', { name: '上传' }))
      await waitFor(() => expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.anything(), 'auto', false))
      expect(api.sendMessage).not.toHaveBeenCalled()
      expect(api.renameConversation).not.toHaveBeenCalled()
    })
  })
  describe('#548 顶栏标题内联重命名', () => {
    beforeEach(() => {
      // 标题可编辑要求会话非空（#505 O4）；beforeEach 的默认 detail 是空会话，补一条消息。
      vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'm1', actor: 'user', content: '检查日志' }] })
    })
    it('点击标题进入编辑，Enter 保存并刷新标题', async () => {
      vi.mocked(api.renameConversation).mockResolvedValue({ ...summary, title: '改好的名字' })
      renderApp()
      const heading = await screen.findByRole('heading', { name: '日志任务' })
      fireEvent.click(within(heading).getByRole('button', { name: '日志任务' }))
      const input = screen.getByRole('textbox', { name: '会话名称' })
      fireEvent.change(input, { target: { value: '改好的名字' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => expect(api.renameConversation).toHaveBeenCalledWith('conv-1', '改好的名字'))
      expect(await screen.findByRole('heading', { name: '改好的名字' })).toBeInTheDocument()
    })
    it('F2 进入编辑，Esc 取消且不调用接口', async () => {
      renderApp()
      const heading = await screen.findByRole('heading', { name: '日志任务' })
      fireEvent.keyDown(within(heading).getByRole('button', { name: '日志任务' }), { key: 'F2' })
      const input = screen.getByRole('textbox', { name: '会话名称' })
      fireEvent.change(input, { target: { value: '不该保存的名字' } })
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(api.renameConversation).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: '会话名称' })).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { name: '日志任务' })).toBeInTheDocument()
    })
    it('失焦取消编辑且不调用接口', async () => {
      renderApp()
      const heading = await screen.findByRole('heading', { name: '日志任务' })
      fireEvent.click(within(heading).getByRole('button', { name: '日志任务' }))
      const input = screen.getByRole('textbox', { name: '会话名称' })
      fireEvent.change(input, { target: { value: '不该保存的名字' } })
      fireEvent.blur(input)
      expect(api.renameConversation).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: '会话名称' })).not.toBeInTheDocument()
    })
    it('保存失败时保留编辑态并提示错误', async () => {
      vi.mocked(api.renameConversation).mockRejectedValue(new Error('名称已被占用'))
      renderApp()
      const heading = await screen.findByRole('heading', { name: '日志任务' })
      fireEvent.click(within(heading).getByRole('button', { name: '日志任务' }))
      const input = screen.getByRole('textbox', { name: '会话名称' })
      fireEvent.change(input, { target: { value: '重复的名字' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(await screen.findByRole('alert')).toHaveTextContent('名称已被占用')
      // 失败不打断编辑：输入框与草稿保留，可直接改名再存。
      expect(screen.getByRole('textbox', { name: '会话名称' })).toHaveValue('重复的名字')
      expect(screen.getByRole('heading', { name: '日志任务' })).toBeInTheDocument()
    })
    it('空会话标题不可进编辑（#505 O4），任务视图标题同样只读', async () => {
      vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [], runs: [] })
      renderApp()
      const heading = await screen.findByRole('heading', { name: '日志任务' })
      expect(within(heading).queryByRole('button')).toBeNull()
      fireEvent.click(within(screen.getByRole('navigation', { name: '会话导航' })).getByRole('button', { name: '我的任务' }))
      expect(await screen.findByRole('heading', { level: 1, name: '我的任务' })).toBeInTheDocument()
      expect(within(screen.getByRole('heading', { level: 1, name: '我的任务' })).queryByRole('button')).toBeNull()
    })
  })
  it('stages multiple selections defaulting to auto sniffing and uploads them in order (#454, #471)', async () => {
    vi.mocked(api.uploadFile).mockImplementation(async (_id: string, file: File) => ({ file: { id: file.name === '威胁字段映射.xlsx' ? 'f-map' : 'f-rules', name: file.name }, task: { id: 't1', status: 'queued' }, run: { id: 'r1', status: 'queued' } }))
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [
      { id: 'f-map', name: '威胁字段映射.xlsx', parse_status: 'succeeded' },
      { id: 'f-rules', name: 'parser.txt', parse_status: 'succeeded' },
    ] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['map'], '威胁字段映射.xlsx'), new File(['rules'], 'parser.txt', { type: 'text/plain' })] } })
    const staging = screen.getByLabelText('待上传文件')
    expect(within(staging).getByText('威胁字段映射.xlsx')).toBeInTheDocument()
    expect(within(staging).getByText('parser.txt')).toBeInTheDocument()
    // #511 O2：默认用途 auto 以 chip 小标签呈现；用途菜单按文件名可寻址。
    expect(within(staging).getAllByText('自动识别')).toHaveLength(2)
    expect(screen.getByRole('button', { name: '威胁字段映射.xlsx 用途' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'parser.txt 用途' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '上传' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(2))
    expect(api.uploadFile).toHaveBeenNthCalledWith(1, 'conv-1', expect.objectContaining({ name: '威胁字段映射.xlsx' }), 'auto', false)
    expect(api.uploadFile).toHaveBeenNthCalledWith(2, 'conv-1', expect.objectContaining({ name: 'parser.txt' }), 'auto', false)
    await waitFor(() => expect(screen.queryByLabelText('待上传文件')).not.toBeInTheDocument())
    expect(await screen.findByText('威胁字段映射.xlsx')).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
  })
  it('keeps an explicit primary selection over auto sniffing and removes entries before batch upload (#454, #471)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: '原始日志.xlsx', parse_status: 'succeeded' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['table'], '原始日志.xlsx'), new File(['raw'], 'events.log', { type: 'text/plain' })] } })
    expect(screen.getByRole('button', { name: '原始日志.xlsx 用途' })).toBeInTheDocument()
    // #511 O2：用途纠正从暂存行下拉改为 chip 用途菜单（OverflowMenu），三值契约不变。
    fireEvent.click(screen.getByRole('button', { name: '原始日志.xlsx 用途' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '日志或规则主数据' }))
    fireEvent.click(screen.getByRole('button', { name: '移除 events.log' }))
    fireEvent.click(screen.getByRole('button', { name: '上传' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(1))
    expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.objectContaining({ name: '原始日志.xlsx' }), 'primary', false)
  })
  it('uploads attachments only through the upload-state send button without sending a message (#511)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'parser.txt', parse_status: 'succeeded' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['line'], 'parser.txt', { type: 'text/plain' })] } })
    // #511 O2：仅附件无文本时发送按钮变「上传」，只执行上传，不进入发送链。
    fireEvent.click(screen.getByRole('button', { name: '上传' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.anything(), 'auto', false))
    expect(api.sendMessage).not.toHaveBeenCalled()
    // 上传完成后暂存清空，回到无文本无附件状态：按钮恢复「发送」且禁用。
    const sendButton = await screen.findByRole('button', { name: '发送' })
    expect(sendButton).toBeDisabled()
    expect(screen.queryByLabelText('待上传文件')).not.toBeInTheDocument()
  })
  it('keeps staged chips keyboard accessible: Enter opens the role menu and Delete removes (#511)', async () => {
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } })
    const chip = screen.getByLabelText('待上传 a.txt')
    fireEvent.keyDown(chip, { key: 'Enter' })
    expect(screen.getByRole('menu', { name: 'a.txt 用途' })).toBeInTheDocument()
    fireEvent.keyDown(chip, { key: 'Delete' })
    await waitFor(() => expect(screen.queryByLabelText('待上传文件')).not.toBeInTheDocument())
    expect(api.uploadFile).not.toHaveBeenCalled()
  })
  it('sends staged files together with the message after their validation completes (#457)', async () => {
    vi.mocked(api.uploadFile).mockImplementation(async (_id: string, file: File) => ({ file: { id: file.name === '威胁字段映射.xlsx' ? 'f-map' : 'f-rules', name: file.name }, task: { id: 't1', status: 'queued' }, run: { id: 'r1', status: 'queued' } }))
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [
      { id: 'f-map', name: '威胁字段映射.xlsx', parse_status: 'succeeded' },
      { id: 'f-rules', name: 'parser.txt', parse_status: 'succeeded' },
    ] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['map'], '威胁字段映射.xlsx'), new File(['rules'], 'parser.txt', { type: 'text/plain' })] } })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '枚举值填充' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '枚举值填充'))
    expect(api.uploadFile).toHaveBeenCalledTimes(2)
    // #529：文本随行的上传带 with_text=true，校验运行完成后不再插播引导语（一次提交一次回复）。
    expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.objectContaining({ name: '威胁字段映射.xlsx' }), 'auto', true)
    expect(api.uploadFile).toHaveBeenCalledWith('conv-1', expect.objectContaining({ name: 'parser.txt' }), 'auto', true)
    const uploadOrder = vi.mocked(api.uploadFile).mock.invocationCallOrder[0]
    const sendOrder = vi.mocked(api.sendMessage).mock.invocationCallOrder[0]
    expect(sendOrder).toBeGreaterThan(uploadOrder)
  })
  it('keeps the composer editable during staged upload and sends the latest draft (#457)', async () => {
    let releaseUpload!: (value: { file: { id: string; name: string }; task: { id: string; status: string }; run: { id: string; status: string } }) => void
    vi.mocked(api.uploadFile).mockImplementation(() => new Promise(resolve => { releaseUpload = resolve }))
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'rules.b64', parse_status: 'succeeded' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['rules'], 'rules.b64')] } })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '枚举值' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('textbox', { name: '消息内容' })).not.toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '枚举值填充' } })
    await act(async () => releaseUpload({ file: { id: 'f1', name: 'rules.b64' }, task: { id: 't1', status: 'queued' }, run: { id: 'r1', status: 'queued' } }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '枚举值填充'))
  })
  it('blocks the send and reports when a staged file fails validation (#457)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'enum.xlsx', parse_status: 'failed' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [new File(['x'], 'enum.xlsx')] } })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '枚举值填充' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('文件校验未通过：enum.xlsx，请处理后重试。')).toBeInTheDocument()
    expect(api.sendMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: '消息内容' })).not.toBeDisabled()
  })
  it('submits the mapping suggestion through the same message endpoint as typed text', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'suggestion-1', actor: 'assistant', kind: 'text', content: '分类完成', payload: { suggestions: [{ type: 'action', id: 'field_mapping', label: '标准字段映射' }] } }] })
    let resolveSend: (value: Awaited<ReturnType<typeof api.sendMessage>>) => void = () => {}
    vi.mocked(api.sendMessage).mockImplementation(() => new Promise(resolve => { resolveSend = resolve }))
    renderApp()
    const suggestion = await screen.findByRole('button', { name: '标准字段映射' })
    fireEvent.click(suggestion)
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '标准字段映射'))
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(screen.getByRole('button', { name: '处理中…' })).toBeDisabled()
    fireEvent.click(suggestion)
    expect(api.sendMessage).toHaveBeenCalledTimes(1)
    await act(async () => resolveSend({ id: 'sent-1', content: '标准字段映射', actor: 'user' }))
  })
  it('shows the persisted user author and file validation state', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      messages: [{ id: 'm1', actor: 'user', content: '检查日志' }],
      files: [{ id: 'f1', name: 'log.txt', parse_status: 'succeeded' }],
    })
    renderApp()
    expect((await screen.findAllByText('你')).length).toBeGreaterThan(0)
    expect(screen.getByText('已完成')).toBeInTheDocument()
  })
  it('starts log extraction from a validated file with an explicit feature field', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail, files: [{ id: 'f1', name: 'events.log', parse_status: 'succeeded' }]
    })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    // #510 O1：特征字段收进「高级选项」折叠区，展开后可输入，onFeatureField 契约不变。
    fireEvent.click(screen.getByText('高级选项'))
    fireEvent.change(screen.getByRole('textbox', { name: 'events.log 分类特征字段' }), { target: { value: 'kind' } })
    fireEvent.click(screen.getByRole('button', { name: '提取日志类型' }))
    await waitFor(() => expect(api.logParse).toHaveBeenCalledWith('conv-1', 'f1', 'kind'))
  })
  it('shows the classification table from artifact content and submits eligible knowledge explicitly', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published', mapping_eligible: true,
        summary: { log_types: [{ name: '登录事件', count: 3 }], coverage: { matched_lines: 3, total_lines: 4 }, rule_summary: '按 kind 区分' },
        submission_eligible: true }]
    })
    vi.mocked(api.artifactContent).mockResolvedValue({ classification: {
      status: 'SUCCESS', log_format: 'KV', feature_field: 'kind',
      classification_details: [{ logtype: '登录事件', meaning: '登录', count: 3, real_samples: 'kind=login|user=admin|result=success' }],
      analysis: { delimit: '|', tab: '=' },
      coverage: { total_lines: 4, matched_lines: 3, unmatched_lines: 1, unmatched_samples: [] },
    }, total_lines: 4, submission_eligible: true })
    renderApp()
    await screen.findByRole('button', { name: '登录事件' })
    expect(screen.getByText('（覆盖 3/4 行）')).toBeInTheDocument()
    // #435 Phase 2：正式产物在时间线以紧凑台账行呈现。
    expect(screen.getByText('日志分类结果').closest('article')).toHaveClass('ledger-row')
    // #472 J3：分类卡恰一个主操作（默认下一步=标准字段映射），其余低频动作收进「···」次级区。
    expect(screen.getByRole('button', { name: '标准字段映射' })).toHaveClass('button-primary')
    expect(screen.queryByRole('button', { name: '查看产物' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    const menu = screen.getByRole('menu', { name: '更多操作' })
    for (const name of ['查看产物', '下载产物', '导出入口规则', '申请加入知识库', '提取字段枚举值']) {
      expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument()
    }
    expect(screen.queryByText('raw secret')).not.toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('menuitem', { name: '申请加入知识库' }))
    await waitFor(() => expect(api.submitLogKnowledge).toHaveBeenCalledWith('a1'))
  })
  it('exports entry rules directly to a downloaded file without the inline form', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [
        { id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published', mapping_eligible: true,
          summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false },
        { id: 'map1', run_id: 'rm1', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true,
          summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } },
        { id: 'cfg1', run_id: 'export-run', kind: 'config_export', status: 'published', current: true },
      ]
    })
    vi.mocked(api.operation).mockResolvedValue({ task: { id: 'export-task', status: 'queued' }, run: { id: 'export-run', status: 'queued' } })
    vi.mocked(api.run).mockImplementation(async id => id === 'export-run' ? { id, status: 'succeeded' } : { id, status: 'queued' })
    vi.mocked(api.mappingDownload).mockResolvedValue({ name: 'entry_rules.txt', blob: new Blob(['entry rules text']) })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '导出入口规则' }))
    await waitFor(() => expect(saveDownload).toHaveBeenCalledWith({ name: 'entry_rules.txt', blob: expect.any(Blob) }))
    expect(api.operation).toHaveBeenCalledWith('conv-1', expect.objectContaining({
      step: expect.objectContaining({ type: 'export', source_ref: 'session.log_classification.entry_rules' }),
      source_artifact_id: 'a1',
    }), expect.any(String))
    expect(api.mappingDownload).toHaveBeenCalledWith('cfg1')
    // 展开式导出表单已移除：点击即排队并自动下载。
    expect(screen.queryByRole('button', { name: '开始处理' })).not.toBeInTheDocument()
    expect(screen.queryByText('规则内容')).not.toBeInTheDocument()
  })
  it('surfaces an entry-rules export failure inline and keeps the card usable', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [
        { id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published', mapping_eligible: true,
          summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false },
        { id: 'map1', run_id: 'rm1', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true,
          summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } },
      ]
    })
    // 卡片内容读取成功，避免读取错误 alert 干扰导出错误断言。
    vi.mocked(api.artifactContent).mockResolvedValue({ classification: {
      status: 'SUCCESS', log_format: 'KV', feature_field: 'kind',
      classification_details: [{ logtype: '登录事件', sample: 'kind=login' }],
      analysis: {}, coverage: {},
    }, total_lines: 0, submission_eligible: false })
    vi.mocked(api.operation).mockResolvedValue({ task: { id: 'export-task', status: 'queued' }, run: { id: 'export-run', status: 'queued' } })
    vi.mocked(api.run).mockResolvedValue({ id: 'export-run', status: 'failed', error_message: '规则导出失败：来源已过期' })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '导出入口规则' }))
    expect(await screen.findByText('规则导出失败：来源已过期')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: '导出入口规则' })).toBeEnabled())
    expect(api.mappingDownload).not.toHaveBeenCalled()
  })
  it('guides to field mapping instead of queueing a doomed export when the session lacks mapping', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published', mapping_eligible: true,
        summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false }]
    })
    // 卡片内容读取成功，避免读取错误 alert 干扰。
    vi.mocked(api.artifactContent).mockResolvedValue({ classification: {
      status: 'SUCCESS', log_format: 'KV', feature_field: 'kind',
      classification_details: [{ logtype: '登录事件', sample: 'kind=login' }],
      analysis: {}, coverage: {},
    }, total_lines: 0, submission_eligible: false })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '导出入口规则' }))
    expect(await screen.findByText('导出入口规则需要数据源产品/厂商：请先完成「标准字段映射」后重试。')).toBeInTheDocument()
    expect(api.operation).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: '导出入口规则' })).toBeEnabled())
  })
  it('keeps the conversation usable and retries a failed classification read', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published',
        summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false }]
    })
    vi.mocked(api.artifactContent).mockRejectedValueOnce(new Error('结果不可读'))
    renderApp()
    expect(await screen.findByText(/结果不可读/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '发送' })).toBeInTheDocument()
    vi.mocked(api.artifactContent).mockResolvedValueOnce({ classification: { status: 'SUCCESS', log_format: 'KV', feature_field: 'kind', classification_details: [{ logtype: '登录事件', sample: 'kind=login' }], analysis: {}, coverage: {} } })
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('button', { name: '登录事件' })).toBeInTheDocument()
  })
  it('marks a stale classification artifact as historical while keeping view and download', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'stale',
        summary: { log_types: [], coverage: { matched_lines: 1, total_lines: 2 }, rule_summary: '' }, submission_eligible: false }]
    })
    vi.mocked(api.artifactContent).mockResolvedValue({ classification: { status: 'SUCCESS', log_format: 'KV', feature_field: 'kind', classification_details: [{ logtype: '历史类型', sample: 'kind=old' }], analysis: {}, coverage: {} } })
    renderApp()
    expect(await screen.findByText('历史结果，可查看和下载。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '历史类型' })).toBeInTheDocument()
    // 无映射资格的历史卡：主操作回落为查看产物，下载进「···」次级区。
    expect(screen.getByRole('button', { name: '查看产物' })).toHaveClass('button-primary')
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    expect(screen.getByRole('menuitem', { name: '下载产物' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: '申请加入知识库' })).not.toBeInTheDocument()
  })
  it('discards a classification read completed after switching identity', async () => {
    const user = { id: 'u1', display_name: '测试用户', role: 'user' }
    const other = { id: 'u2', display_name: '另一用户', role: 'user' }
    const second = { ...summary, id: 'conv-2', title: '另一身份会话' }
    const firstDetail = { ...detail, artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification' as const, status: 'published', summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false }] }
    const secondDetail = { ...detail, ...second, artifacts: [{ id: 'a2', run_id: 'r3', file_id: 'f1', kind: 'log_classification' as const, status: 'published', summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' }, submission_eligible: false }] }
    let selected = false
    vi.mocked(api.identities).mockResolvedValue({ items: [user, other] })
    vi.mocked(api.me).mockImplementation(() => Promise.resolve(selected ? other : user))
    vi.mocked(api.conversations).mockImplementation(() => Promise.resolve({ items: [selected ? second : summary] }))
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? firstDetail : secondDetail))
    vi.mocked(api.selectIdentity).mockImplementation(() => { selected = true; return Promise.resolve(other) })
    let resolveOld!: (value: Record<string, unknown>) => void
    vi.mocked(api.artifactContent).mockImplementation(id => id === 'a1'
      ? new Promise(resolve => { resolveOld = resolve })
      : Promise.resolve({ classification: { status: 'SUCCESS', log_format: 'JSON', feature_field: 'event.type', classification_details: [{ logtype: '新身份类型', sample: '{"event":{"type":"新身份类型"}}' }], analysis: {}, coverage: {} } }))
    renderApp()
    expect(await screen.findByText('正在读取分类明细…')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('开发身份切换'), { target: { value: 'u2' } })
    await screen.findByRole('button', { name: '新身份类型' })
    await act(async () => resolveOld({ classification: { status: 'SUCCESS', log_format: 'KV', feature_field: 'kind', classification_details: [{ logtype: '旧身份类型', sample: 'kind=old' }], analysis: {}, coverage: {} } }))
    expect(screen.queryByRole('button', { name: '旧身份类型' })).not.toBeInTheDocument()
  })
  it('hides developer identity controls and branding for end users outside dev mode (#504)', async () => {
    vi.stubEnv('DEV', false)
    vi.mocked(api.identities).mockResolvedValue({ items: [{ id: 'u2', display_name: '另一用户', role: 'user' }] })
    try {
      renderApp()
      await screen.findByRole('heading', { name: '日志任务' })
      // 生产构建（DEV=false）+ user 角色 + 无 ?dev=1：不渲染身份下拉、不发 /dev/identities、无内部副标与角色小字。
      expect(screen.queryByLabelText('开发身份切换')).not.toBeInTheDocument()
      expect(api.identities).not.toHaveBeenCalled()
      expect(screen.queryByText('V2 工作台')).not.toBeInTheDocument()
      expect(screen.queryByText('user', { selector: 'small' })).not.toBeInTheDocument()
    } finally {
      vi.unstubAllEnvs()
    }
  })
  it('keeps the identity switcher available with the dev override parameter (#504)', async () => {
    vi.stubEnv('DEV', false)
    window.history.replaceState(null, '', '/?dev=1')
    vi.mocked(api.identities).mockResolvedValue({ items: [{ id: 'u2', display_name: '另一用户', role: 'user' }] })
    try {
      renderApp()
      await screen.findByRole('heading', { name: '日志任务' })
      expect(screen.getByLabelText('开发身份切换')).toBeInTheDocument()
      expect(api.identities).toHaveBeenCalled()
    } finally {
      window.history.replaceState(null, '', '/')
      vi.unstubAllEnvs()
    }
  })
  it('hides submission for an ineligible result and confirms stop before cancelling', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail, runs: [{ id: 'r2', status: 'running', kind: 'log_parse' }],
      artifacts: [{ id: 'a1', run_id: 'r1', file_id: 'f1', kind: 'log_classification', status: 'published',
        summary: { log_types: [], coverage: { matched_lines: 1, total_lines: 3 }, rule_summary: '' },
        submission_eligible: false }]
    })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    expect(screen.queryByRole('button', { name: '申请加入知识库' })).not.toBeInTheDocument()
    // U5 #546：停止入口统一到发送钮位（TaskHintBar 停止钮退场），主按钮运行中变「停止执行」。
    fireEvent.click(screen.getByRole('button', { name: '停止执行' }))
    expect(api.cancelRun).not.toHaveBeenCalled()
    fireEvent.click(within(await screen.findByRole('dialog', { name: '停止执行' })).getByRole('button', { name: '停止执行' }))
    await waitFor(() => expect(api.cancelRun).toHaveBeenCalledWith('r2', 'cancel-token'))
  })
  it('turns the main button into stop during an active run and keeps Enter send (#546)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'run-1', status: 'running', kind: 'log_parse' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const stop = screen.getByRole('button', { name: '停止执行' })
    expect(stop.querySelector('[data-icon="stop"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: '发送' })).not.toBeInTheDocument()
    // 运行中 Enter 仍走发送链（#478 拦截顺序不动），主按钮与 Enter 的语义分叉为已知取舍。
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '运行中补充指令' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: '消息内容' }), { key: 'Enter' })
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('conv-1', '运行中补充指令'))
  })
  it('shows the send hint only while the textarea is focused with content (#546)', async () => {
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const textarea = screen.getByRole('textbox', { name: '消息内容' })
    expect(screen.queryByText('Enter 发送 · Shift+Enter 换行')).not.toBeInTheDocument()
    fireEvent.focus(textarea)
    expect(screen.queryByText('Enter 发送 · Shift+Enter 换行')).not.toBeInTheDocument()
    fireEvent.change(textarea, { target: { value: '帮我看下这份日志' } })
    expect(screen.getByText('Enter 发送 · Shift+Enter 换行')).toBeInTheDocument()
    fireEvent.blur(textarea)
    expect(screen.queryByText('Enter 发送 · Shift+Enter 换行')).not.toBeInTheDocument()
  })
  it('stages pasted files into the pending list (#546)', async () => {
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const textarea = screen.getByRole('textbox', { name: '消息内容' })
    const file = new File(['2026-11-24 login ok'], 'pasted.log', { type: 'text/plain' })
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: { files: File[] } }
    paste.clipboardData = { files: [file] }
    fireEvent(textarea, paste)
    expect(screen.getByRole('group', { name: '待上传 pasted.log' })).toBeInTheDocument()
  })
  it('shows the drop overlay and stages dropped files (#546)', async () => {
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const app = document.querySelector('.app') as HTMLElement
    expect(screen.queryByText('松开以添加文件')).not.toBeInTheDocument()
    fireEvent.dragEnter(app, { dataTransfer: { types: ['Files'] } })
    expect(screen.getByText('松开以添加文件')).toBeInTheDocument()
    fireEvent.dragLeave(app)
    expect(screen.queryByText('松开以添加文件')).not.toBeInTheDocument()
    fireEvent.dragEnter(app, { dataTransfer: { types: ['Files'] } })
    fireEvent.drop(app, { dataTransfer: { types: ['Files'], files: [new File(['data'], 'dragged.log', { type: 'text/plain' })] } })
    expect(screen.queryByText('松开以添加文件')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: '待上传 dragged.log' })).toBeInTheDocument()
  })
  it('ignores drag and paste for read-only identities (#546)', async () => {
    vi.mocked(api.me).mockResolvedValue({ id: 'dev', display_name: '开发者', role: 'developer' })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const app = document.querySelector('.app') as HTMLElement
    fireEvent.dragEnter(app, { dataTransfer: { types: ['Files'] } })
    expect(screen.queryByText('松开以添加文件')).not.toBeInTheDocument()
    const textarea = screen.getByRole('textbox', { name: '消息内容' })
    const file = new File(['x'], 'pasted.log', { type: 'text/plain' })
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: { files: File[] } }
    paste.clipboardData = { files: [file] }
    fireEvent(textarea, paste)
    expect(screen.queryByRole('group', { name: '待上传 pasted.log' })).not.toBeInTheDocument()
  })
  it('does not show user write actions to Developer', async () => {
    vi.mocked(api.me).mockResolvedValue({ id: 'dev', display_name: '开发者', role: 'developer' })
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail, files: [{ id: 'f1', name: 'events.log', parse_status: 'succeeded' }],
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published',
        summary: { log_types: [], coverage: { matched_lines: 0, total_lines: 0 }, rule_summary: '' },
        submission_eligible: true }]
    })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    expect(screen.queryByRole('button', { name: '提取日志类型' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '申请加入知识库' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '导出入口规则' })).not.toBeInTheDocument()
    // #496 D3：只读身份禁用发送入口并就近说明，不再让发送静默失败。
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled()
    expect(screen.getByText(/只读观察，发送与上传仅对用户身份开放/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run 诊断' }))
    expect(await screen.findByRole('heading', { name: '开发台' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '新会话' })).not.toBeInTheDocument()
  })
  it('offers retry for a cancelled knowledge submission and calls the retry endpoint', async () => {
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail, runs: [{ id: 'r3', status: 'cancelled', kind: 'log_knowledge_submit' }],
      artifacts: [{ id: 'a1', run_id: 'r2', file_id: 'f1', kind: 'log_classification', status: 'published',
        summary: { log_types: [], coverage: { matched_lines: 3, total_lines: 3 }, rule_summary: '按 kind 区分' },
        submission_eligible: true, submission_status: 'cancelled' }]
    })
    vi.mocked(api.retryRun).mockResolvedValue({ id: 'r4', status: 'queued' })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    openFirstTrace()
    expect(screen.getByRole('region', { name: '执行轨迹' })).toHaveTextContent('已取消')
    fireEvent.click(screen.getByRole('button', { name: '重新执行' }))
    await waitFor(() => expect(api.retryRun).toHaveBeenCalledWith('r3'))
  })
  it('updates an open trace detail when a run lifecycle SSE calibrates its status (#475)', async () => {
    vi.mocked(api.conversation)
      .mockResolvedValueOnce({ ...detail, runs: [{ id: 'run-1', status: 'queued' }] })
      .mockResolvedValue({ ...detail, runs: [{ id: 'run-1', status: 'succeeded' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    openFirstTrace()
    const trace = screen.getByRole('region', { name: '执行轨迹' })
    expect(trace).toHaveTextContent('排队中')
    FakeEventSource.instances.at(-1)?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 5, event_type: 'run_succeeded', resource_id: 'run-1' }) }))
    await waitFor(() => expect(trace).toHaveTextContent('已完成'))
  })
  it('ignores an old SSE calibration after switching conversations', async () => {
    const second = { ...summary, id: 'conv-2', title: '第二会话' }
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, second] })
    let resolveOld: (value: typeof detail) => void = () => {}
    const oldRefresh = new Promise<typeof detail>(resolve => { resolveOld = resolve })
    let first = true
    vi.mocked(api.conversation).mockImplementation(id => {
      if (id === 'conv-2') return Promise.resolve({ ...detail, ...second })
      if (first) { first = false; return Promise.resolve(detail) }
      return oldRefresh
    })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    FakeEventSource.instances.at(-1)?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 6, event_type: 'run_succeeded', resource_id: 'run-1' }) }))
    fireEvent.click(screen.getByText('第二会话', { selector: '.recent-name' }).closest('button')!)
    await screen.findByRole('heading', { name: '第二会话' })
    await act(async () => resolveOld({ ...detail, title: '旧会话秘密' }))
    expect(screen.getByRole('heading', { name: '第二会话' })).toBeInTheDocument()
    expect(screen.queryByText('旧会话秘密')).not.toBeInTheDocument()
  })
  it('skips full refresh for progress SSE and calibrates on run lifecycle (#475)', async () => {
    // #496 F1：会话带活跃 Run——进度事件必须真实可见于时间线，处理器空转不再骗过零 GET 断言。
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'run-1', status: 'running', kind: 'field_mapping' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const beforeConversation = vi.mocked(api.conversation).mock.calls.length
    const beforeList = vi.mocked(api.conversations).mock.calls.length
    const source = FakeEventSource.instances.at(-1)
    // 进度事件：增量合并，零全量 GET，且时间线/就近提示可见当前批次进度。
    source?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 4, event_type: 'run_progress', resource_id: 'run-1', payload: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', current_batch: 2, total_batches: 5, scope_id: 's2' } }) }))
    expect(await screen.findByText(/第 2\/5 批/)).toBeInTheDocument()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
    expect(vi.mocked(api.conversation).mock.calls.length).toBe(beforeConversation)
    expect(vi.mocked(api.conversations).mock.calls.length).toBe(beforeList)
    // 生命周期事件：各触发一次校准（conversation + conversations 各一次）
    source?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 5, event_type: 'run_succeeded', resource_id: 'run-1' }) }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(beforeConversation + 1))
    await waitFor(() => expect(vi.mocked(api.conversations).mock.calls.length).toBe(beforeList + 1))
  })
  it('patches run status locally on run_started without a full refresh (#475)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'run-1', status: 'queued', kind: 'field_mapping' }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    expect(screen.queryAllByText('运行中')).toHaveLength(0)
    const before = vi.mocked(api.conversation).mock.calls.length
    FakeEventSource.instances.at(-1)?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 5, event_type: 'run_started', resource_id: 'run-1' }) }))
    await waitFor(() => expect(screen.getAllByText('运行中').length).toBeGreaterThan(0))
    expect(vi.mocked(api.conversation).mock.calls.length).toBe(before)
  })
  it('keeps the newest run state when same-view SSE refreshes finish out of order', async () => {
    const queued = { ...detail, runs: [{ id: 'run-1', status: 'queued' }] }
    const completed = { ...detail, runs: [{ id: 'run-1', status: 'succeeded' }] }
    let resolveOld: (value: typeof queued) => void = () => {}
    let resolveNew: (value: typeof completed) => void = () => {}
    const oldRefresh = new Promise<typeof queued>(resolve => { resolveOld = resolve })
    const newRefresh = new Promise<typeof completed>(resolve => { resolveNew = resolve })
    vi.mocked(api.conversation)
      .mockResolvedValueOnce(queued)
      .mockImplementationOnce(() => oldRefresh)
      .mockImplementationOnce(() => newRefresh)
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    openFirstTrace()
    const trace = screen.getByRole('region', { name: '执行轨迹' })
    const source = FakeEventSource.instances.at(-1)
    source?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 7, event_type: 'run_succeeded', resource_id: 'run-1' }) }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(2))
    source?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 8, event_type: 'run_failed', resource_id: 'run-1' }) }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(3))
    await act(async () => resolveNew(completed))
    await waitFor(() => expect(trace).toHaveTextContent('已完成'))
    await act(async () => resolveOld(queued))
    expect(trace).toHaveTextContent('已完成')
  })
  it('calibrates a stalled queued run only after the 3s silent threshold', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const queued = {
        ...detail,
        messages: [{ id: 'm-u', actor: 'user' as const, content: '你能做什么？' }],
        runs: [{ id: 'run-q', kind: 'user_request', status: 'queued' }],
      }
      const done = {
        ...detail,
        messages: [
          { id: 'm-u', actor: 'user' as const, content: '你能做什么？' },
          { id: 'm-a', actor: 'assistant' as const, content: '我可以帮你完成日志解析与配置类操作。', run_id: 'run-q' },
        ],
        runs: [{ id: 'run-q', kind: 'user_request', status: 'succeeded' }],
      }
      vi.mocked(api.conversation).mockResolvedValueOnce(queued).mockResolvedValue(done)
      renderApp()
      await screen.findByText('你能做什么？')
      const callsAfterLoad = vi.mocked(api.conversation).mock.calls.length
      // 3s 静默阈值内不做任何保底刷新（零额外拉取）。
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(vi.mocked(api.conversation).mock.calls.length).toBe(callsAfterLoad)
      await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      await waitFor(() => expect(screen.getByText('我可以帮你完成日志解析与配置类操作。')).toBeInTheDocument())
      expect(vi.mocked(api.conversation).mock.calls.length).toBeGreaterThan(callsAfterLoad)
    } finally {
      vi.useRealTimers()
    }
  })

  it('surfaces a degraded notice when the fallback calibration fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const queued = {
        ...detail,
        messages: [{ id: 'm-u', actor: 'user' as const, content: '你能做什么？' }],
        runs: [{ id: 'run-q', kind: 'user_request', status: 'queued' }],
      }
      vi.mocked(api.conversation).mockResolvedValueOnce(queued).mockRejectedValue(new Error('boom'))
      renderApp()
      await screen.findByText('你能做什么？')
      await act(async () => { await vi.advanceTimersByTimeAsync(3400) })
      await waitFor(() => expect(screen.getByText('实时更新暂不可用，可刷新恢复。')).toBeInTheDocument())
    } finally {
      vi.useRealTimers()
    }
  })
})


describe('field mapping workflow', () => {
  it('requires product and vendor, preserves values on error and submits the explicit file', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'input.b64', mapping_eligible: true }], messages: [{ id: 'upload-1', actor: 'user', kind: 'file', content: '上传了主数据', payload: { file_id: 'f1', name: 'input.b64', role: 'primary' } }] })
    vi.mocked(api.fieldMapping).mockRejectedValue(new Error('主数据已变化，请重新选择输入。'))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '标准字段映射' }))
    const start = screen.getByRole('button', { name: '开始映射' })
    expect(start).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: '产品' }), { target: { value: '测试产品' } })
    fireEvent.change(screen.getByRole('textbox', { name: '厂商' }), { target: { value: '测试厂商' } })
    fireEvent.click(start)
    await screen.findByText('主数据已变化，请重新选择输入。')
    expect(screen.getByRole('textbox', { name: '产品' })).toHaveValue('测试产品')
    expect(api.fieldMapping).toHaveBeenCalledWith('conv-1', { file_id: 'f1', product: '测试产品', log_vendor: '测试厂商' }, expect.any(String))
  })
  it('hides mapping writes from developer and from ineligible inputs', async () => {
    vi.mocked(api.me).mockResolvedValue({ id: 'observer', display_name: '只读身份', role: 'developer' })
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'f1', name: 'input.log', mapping_eligible: true }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
  })
})


const mappedArtifact: FieldMappingArtifact = { id: 'map-1', run_id: 'rm1', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true,
  summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } }
const mappingDetail: Conversation = { ...detail, artifacts: [mappedArtifact] }
it('closes the right workspace when its last resource tab is closed', async () => {
  vi.mocked(api.conversation).mockResolvedValue(mappingDetail)
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
  expect(screen.getByRole('complementary', { name: '资源工作区' })).toBeVisible()
  expect(screen.getByRole('tab', { name: '字段映射' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(screen.getByRole('button', { name: '关闭字段映射页签' }))
  expect(screen.queryByRole('complementary', { name: '资源工作区' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '查看完整结果' }))
  expect(screen.getByRole('complementary', { name: '资源工作区' })).toBeVisible()
})

it('opens message Run details in trace and restores the mapping workspace on return', async () => {
  const run = { id: 'rm1', kind: 'field_mapping', status: 'succeeded', message_id: 'm1' }
  vi.mocked(api.conversation).mockResolvedValue({ ...mappingDetail, messages: [{ id: 'm1', actor: 'assistant', kind: 'text', content: '映射待审查', run_id: 'rm1' }], runs: [run] })
  vi.mocked(api.run).mockResolvedValue(run)
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
  fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '未发送的内容' } })
  fireEvent.click(screen.getAllByRole('button', { name: '在轨迹中查看' })[0])
  await waitFor(() => expect(api.run).toHaveBeenCalledWith('rm1'))
  expect(screen.getByRole('tab', { name: '轨迹' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.queryByRole('complementary', { name: '资源工作区' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: '对话' }))
  expect(screen.getByRole('complementary', { name: '资源工作区' })).toBeVisible()
  expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('未发送的内容')
})
const fillSource = () => {
  fireEvent.change(screen.getByRole('textbox', { name: '产品' }), { target: { value: '测试产品' } })
  fireEvent.change(screen.getByRole('textbox', { name: '厂商' }), { target: { value: '测试厂商' } })
}

describe('mapping integration boundaries', () => {
  it('submits the eligible classification, retains an idempotency key on retry and shows queue state', async () => {
    const classified: Conversation = { ...detail, artifacts: [{ id: 'class-1', kind: 'log_classification', run_id: 'rc1', file_id: 'f1', status: 'published', mapping_eligible: true, submission_eligible: false,
      summary: { log_types: [], coverage: { matched_lines: 2, total_lines: 2 }, rule_summary: '分类完成' } }] }
    vi.mocked(api.conversation).mockResolvedValue(classified)
    vi.mocked(api.fieldMapping).mockRejectedValueOnce(new Error('网络连接中断')).mockResolvedValue({ task: { id: 'tm1', status: 'queued' }, run: { id: 'rm1', status: 'queued' } })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '标准字段映射' }))
    fillSource()
    fireEvent.change(screen.getByRole('textbox', { name: '数据源（可选）' }), { target: { value: '测试数据源' } })
    fireEvent.click(screen.getByRole('button', { name: '开始映射' }))
    await screen.findByText('网络连接中断')
    vi.mocked(baseConversation).mockResolvedValue({ ...classified, runs: [{ id: 'rm1', status: 'queued', kind: 'field_mapping' }] })
    fireEvent.click(screen.getByRole('button', { name: '开始映射' }))
    const hint = await screen.findByRole('status', { name: '当前任务提示' })
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(hint).toHaveTextContent('标准字段映射')
    expect(within(hint).getByText('排队中')).toBeVisible()
    const calls = vi.mocked(api.fieldMapping).mock.calls
    expect(calls[0][1]).toEqual({ classification_artifact_id: 'class-1', product: '测试产品', log_vendor: '测试厂商', data_source: '测试数据源' })
    expect(calls[1][2]).toBe(calls[0][2])
    expect(screen.queryByRole('textbox', { name: '产品' })).not.toBeInTheDocument()
  })
  it('honors server eligibility rather than filename or file validation heuristics', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, files: [{ id: 'old', name: 'old.log', parse_status: 'succeeded', mapping_eligible: false }, { id: 'pending', name: 'new.log', parse_status: 'queued', mapping_eligible: false }] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
  })
  it('enlarges only the middle region, keeps composer/theme/navigation and returns focus to the card', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...mappingDetail, runs: [{ id: 'rm1', status: 'running', kind: 'field_mapping' }] })
    renderApp()
    const open = await screen.findByRole('button', { name: '查看完整结果' })
    expect(screen.queryByText('敏感样例')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '尚未发送的内容' } })
    // U6 #548：主题切换收进「会话操作」菜单
    fireEvent.click(screen.getByRole('button', { name: '会话操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '切换深色主题' }))
    fireEvent.click(open)
    await screen.findByLabelText('字段映射结果')
    expect(screen.getByRole('navigation', { name: '会话导航' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('尚未发送的内容')
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(screen.getByRole('button', { name: '查看执行详情' }))
    expect(screen.getByRole('tab', { name: '轨迹' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: '对话' }))
    expect(screen.getByRole('complementary', { name: '资源工作区' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '返回对话' }))
    await screen.findByRole('button', { name: '查看完整结果' })
    expect(document.getElementById('mapping-map-1')?.contains(document.activeElement)).toBe(true)
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('尚未发送的内容')
  })
  it('keeps stale artifacts readable and downloadable while showing their status', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, artifacts: [{ ...mappedArtifact, status: 'stale', current: false }] })
    renderApp()
    await screen.findByText('结果已过期，可查看和下载历史配置。')
    fireEvent.click(screen.getByRole('button', { name: '下载配置' }))
    await waitFor(() => expect(saveDownload).toHaveBeenCalledWith(expect.objectContaining({ name: 'mappedconfig_Base64.txt' })))
    fireEvent.click(screen.getByRole('button', { name: '查看完整结果' }))
    await screen.findByLabelText('字段映射结果')
    expect(screen.getByText(/结果已过期，保留用于查看和下载/)).toBeInTheDocument()
  })
  it('does not restore the old result or samples after switching conversations', async () => {
    const second = { ...summary, id: 'conv-2', title: '第二会话' }
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, second] })
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? mappingDetail : { ...detail, ...second }))
    let resolveOld: (view: Awaited<ReturnType<typeof api.mappingView>>) => void = () => {}
    vi.mocked(api.mappingView).mockImplementation(() => new Promise(resolve => { resolveOld = resolve }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
    fireEvent.click(screen.getByText('第二会话', { selector: '.recent-name' }).closest('button')!)
    await screen.findByRole('heading', { name: '第二会话' })
    await act(async () => resolveOld({ artifact_id: 'map-1', sub_rules: [], sub_rule_id: '', items: [], total: 0, page: 1, page_size: 50, sample_line_reference: 'log_entry' }))
    expect(screen.queryByLabelText('字段映射结果')).not.toBeInTheDocument()
    expect(screen.queryByText('敏感样例')).not.toBeInTheDocument()
  })
  it('does not show a late mapping submission feedback after switching identity', async () => {
    const second = { ...summary, id: 'conv-2', title: '另一身份会话' }
    const user = { id: 'u1', display_name: '测试用户', role: 'user' }
    const other = { id: 'u2', display_name: '另一用户', role: 'user' }
    let selected = false
    vi.mocked(api.identities).mockResolvedValue({ items: [user, other] })
    vi.mocked(api.me).mockImplementation(() => Promise.resolve(selected ? other : user))
    vi.mocked(api.conversations).mockImplementation(() => Promise.resolve({ items: [selected ? second : summary] }))
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? { ...detail, files: [{ id: 'f1', name: 'events.log', mapping_eligible: true }] } : { ...detail, ...second }))
    vi.mocked(api.selectIdentity).mockImplementation(() => { selected = true; return Promise.resolve(other) })
    let resolveOld: (result: Awaited<ReturnType<typeof api.fieldMapping>>) => void = () => {}
    vi.mocked(api.fieldMapping).mockImplementation(() => new Promise(resolve => { resolveOld = resolve }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '标准字段映射' }))
    fillSource()
    fireEvent.click(screen.getByRole('button', { name: '开始映射' }))
    fireEvent.change(screen.getByLabelText('开发身份切换'), { target: { value: 'u2' } })
    await screen.findByRole('heading', { name: '另一身份会话' })
    await act(async () => resolveOld({ task: { id: 'old-task', status: 'queued' }, run: { id: 'old-run', status: 'queued' } }))
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(screen.queryByRole('textbox', { name: '产品' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '另一身份会话' })).toBeInTheDocument()
  })
  it('discards a download completed after leaving the conversation', async () => {
    const second = { ...summary, id: 'conv-2', title: '第二会话' }
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, second] })
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? mappingDetail : { ...detail, ...second }))
    let resolveOld: (result: Awaited<ReturnType<typeof api.mappingDownload>>) => void = () => {}
    vi.mocked(api.mappingDownload).mockImplementation(() => new Promise(resolve => { resolveOld = resolve }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '下载配置' }))
    fireEvent.click(screen.getByText('第二会话', { selector: '.recent-name' }).closest('button')!)
    await screen.findByRole('heading', { name: '第二会话' })
    await act(async () => resolveOld({ name: 'old_Base64.txt', blob: new Blob(['secret']) }))
    expect(saveDownload).not.toHaveBeenCalled()
  })
})


describe('mapping view identity fence', () => {
  it('discards a private result response after switching identity', async () => {
    const user = { id: 'u1', display_name: '测试用户', role: 'user' }
    const other = { id: 'dev', display_name: '开发者', role: 'developer' }
    const second = { ...summary, id: 'conv-2', title: '另一身份会话' }
    let selected = false
    vi.mocked(api.identities).mockResolvedValue({ items: [user, other] })
    vi.mocked(api.me).mockImplementation(() => Promise.resolve(selected ? other : user))
    vi.mocked(api.conversations).mockImplementation(() => Promise.resolve({ items: [selected ? second : summary] }))
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? mappingDetail : { ...detail, ...second }))
    vi.mocked(api.selectIdentity).mockImplementation(() => { selected = true; return Promise.resolve(other) })
    let resolveOld: (result: Awaited<ReturnType<typeof api.mappingView>>) => void = () => {}
    vi.mocked(api.mappingView).mockImplementation(() => new Promise(resolve => { resolveOld = resolve }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
    await screen.findByText('正在加载字段…')
    fireEvent.change(screen.getByLabelText('开发身份切换'), { target: { value: 'dev' } })
    await screen.findByRole('heading', { name: '另一身份会话' })
    await act(async () => resolveOld({ artifact_id: 'map-1', sub_rules: [], sub_rule_id: '', items: [{ source_path: '旧身份秘密', samples: ['敏感样例'], expanded_samples: [], standard_field: '', evidence: '', status: 'unmatched', warning: '', user_modified: false }], total: 1, page: 1, page_size: 50, sample_line_reference: 'log_entry', event_annotations: [{ rule_name: '旧标注子规则', event_name: '旧身份事件名称', event_level: 'unknown', threat_source_field: '旧身份来源', threat_types: [], status: 'uncertain' }], warnings: [{ code: 'threat_chain_warning', message: '⚠️ 旧身份私有警告' }] }))
    expect(screen.queryByText('旧身份事件名称')).not.toBeInTheDocument()
    expect(screen.queryByText('旧身份来源')).not.toBeInTheDocument()
    expect(screen.queryByText('⚠️ 旧身份私有警告')).not.toBeInTheDocument()
    expect(screen.queryByText('旧身份秘密')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('字段映射结果')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '标准字段映射' })).not.toBeInTheDocument()
  })
  it('discards a late submit error after switching conversation', async () => {
    const second = { ...summary, id: 'conv-2', title: '第二会话' }
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, second] })
    vi.mocked(api.conversation).mockImplementation(id => Promise.resolve(id === 'conv-1' ? { ...detail, files: [{ id: 'f1', name: 'events.log', mapping_eligible: true }] } : { ...detail, ...second }))
    let rejectOld: (error: Error) => void = () => {}
    vi.mocked(api.fieldMapping).mockImplementation(() => new Promise((_, reject) => { rejectOld = reject }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '标准字段映射' }))
    fillSource()
    fireEvent.click(screen.getByRole('button', { name: '开始映射' }))
    fireEvent.click(screen.getByText('第二会话', { selector: '.recent-name' }).closest('button')!)
    await screen.findByRole('heading', { name: '第二会话' })
    await act(async () => rejectOld(new Error('旧会话错误')))
    expect(screen.queryByText('旧会话错误')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '产品' })).not.toBeInTheDocument()
  })
})


describe('mapping safe summary', () => {
  it('keeps annotation values and warning text out of the summary until the protected result is opened', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, artifacts: [{ ...mappedArtifact, summary: { ...mappedArtifact.summary, uncertain_annotation_count: 1, warning_codes: ['threat_chain_warning'] } }] })
    vi.mocked(api.mappingView).mockResolvedValue({ artifact_id: 'map-1', sub_rules: [{ id: '0', name: '子规则', field_count: 0 }], sub_rule_id: '0', items: [], total: 0, page: 1, page_size: 50, sample_line_reference: 'log_entry',
      event_annotations: [{ rule_name: '私人子规则', event_name: '私人事件名称', event_level: 'unknown', threat_source_field: '私人来源字段', threat_types: [], status: 'uncertain' }],
      warnings: [{ code: 'threat_chain_warning', message: '⚠️ 私人业务警告：威胁类型未生成。' }] })
    renderApp()
    await screen.findByText('待人工确认：1 条事件名称标注。')
    expect(screen.getByText('威胁类型处理有提醒，请查看结果。')).toBeInTheDocument()
    await waitFor(() => expect(api.mappingView).toHaveBeenCalled())
    expect(screen.queryByText('私人事件名称')).not.toBeInTheDocument()
    expect(screen.queryByText('私人来源字段')).not.toBeInTheDocument()
    expect(screen.queryByText('⚠️ 私人业务警告：威胁类型未生成。')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看完整结果' }))
    await screen.findByText('私人事件名称')
    expect(screen.getByRole('table', { name: '事件名称标注' })).toHaveTextContent('私人来源字段')
    expect(screen.getByText('⚠️ 私人业务警告：威胁类型未生成。')).toBeInTheDocument()
  })
})


describe('Quiet Precision workspace', () => {
  it('routes administrators into the admin console instead of the user workbench', async () => {
    vi.mocked(api.me).mockResolvedValue({ id: 'dev-admin', display_name: '管理员', role: 'admin' })
    vi.mocked(api.conversation).mockResolvedValue(detail)
    vi.mocked(api.adminOverview).mockResolvedValue({ runs: { queued: 1, running: 0, waiting_confirmation: 0, cancelling: 0, succeeded: 0, failed: 0, cancelled: 0 }, users: 3, conversations: 1, worker: { lease_owner: null, lease_expires_at: null, epoch: 0 } })
    renderApp()
    expect(await screen.findByRole('heading', { name: '管理台' })).toBeInTheDocument()
    expect(await screen.findByRole('navigation', { name: '管理导航' })).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: '工作区视图' })).not.toBeInTheDocument()
    expect(api.adminOverview).toHaveBeenCalled()
  })
  it('keeps unsent text across the conversation and trace views', async () => {
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const input = screen.getByRole('textbox', { name: '消息内容' })
    fireEvent.change(input, { target: { value: '保留这条需求' } })
    for (const tab of ['轨迹', '对话']) fireEvent.click(screen.getByRole('tab', { name: tab }))
    expect(screen.getByRole('textbox', { name: '消息内容' })).toBe(input)
    expect(input).toHaveValue('保留这条需求')
    expect(api.sendMessage).not.toHaveBeenCalled()
  })
  it('keeps the mapping editor and filters mounted across trace and resource tabs', async () => {
    vi.mocked(api.conversation).mockResolvedValue(mappingDetail)
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
    const search = await screen.findByLabelText('搜索字段或样例')
    fireEvent.change(search, { target: { value: 'src_ip' } })
    fireEvent.click(screen.getByRole('tab', { name: '轨迹' }))
    fireEvent.click(screen.getByRole('tab', { name: '对话' }))
    expect(screen.getByLabelText('搜索字段或样例')).toBe(search)
    expect(search).toHaveValue('src_ip')
    fireEvent.click(screen.getByRole('button', { name: /收起工作区/ }))
    fireEvent.click(screen.getByRole('button', { name: '查看完整结果' }))
    await waitFor(() => expect(search).toBeVisible())
    expect(search).toHaveValue('src_ip')
  })
  it('renders the conversation mapping summary with real rows and the draft change table', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...mappingDetail, drafts: [{ id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active', changed_count: 1, apply_run_id: null, applied_artifact_id: null, base_current: true }] })
    vi.mocked(api.mappingDraft).mockResolvedValue({ id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active', changed_count: 1, operation_count: 1, base_current: true, apply_run_id: null, applied_artifact_id: null, operations: [{ operation_key: 'row-0', proposal: { sub_rule_id: '0', source_path: 'src_ip', standard_field: '源地址', linked_sub_rule_ids: [] }, changes: [{ sub_rule_id: '0', source_path: 'src_ip', standard_field: '源地址' }] }] })
    renderApp()
    expect(await screen.findByRole('table', { name: '字段映射摘要（当前子规则）' })).toBeInTheDocument()
    expect(screen.getByText('1 处修改已保存为草稿，尚未应用。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开修改明细' }))
    const changes = await screen.findByRole('table', { name: '草稿修改明细' })
    expect(within(changes).getByText('src_ip')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看完整结果' })).toBeInTheDocument()
  })
})


it('keeps the conversation uncluttered and preserves unsent text when changing conversations', async () => {
  vi.mocked(api.conversations).mockResolvedValue({items: [summary, {...summary, id: 'conv-2', title: '另一个会话'}]})
  vi.mocked(api.conversation).mockImplementation(async id => ({...detail, id, title: id === 'conv-1' ? summary.title : '另一个会话'}))
  renderApp()
  await screen.findByRole('heading', {name: '日志任务'})
  fireEvent.change(screen.getByRole('textbox', {name: '消息内容'}), {target: {value: '保留草稿'}})
  expect(screen.queryByText('任务信息', {selector: 'summary'})).not.toBeInTheDocument()
  expect(screen.queryByText('历史独立操作')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', {name: '消息内容'})).toHaveValue('保留草稿')
  fireEvent.click(screen.getByText('另一个会话', {selector: '.recent-name'}).closest('button')!)
  await screen.findByRole('heading', {name: '另一个会话'})
  expect(screen.queryByRole('button', {name: '任务上下文'})).not.toBeInTheDocument()
})

it('opens Run details in the trace without an execution side panel', async () => {
  vi.mocked(api.conversation).mockResolvedValue({...detail, runs: [{id: 'run', status: 'succeeded'}]})
  vi.mocked(api.run).mockResolvedValue({id: 'run', status: 'succeeded'})
  renderApp()
  await screen.findByRole('heading', {name: '日志任务'})
  openFirstTrace()
  await screen.findByRole('region', {name: '执行轨迹'})
  expect(screen.queryByLabelText('执行详情', {selector: 'aside'})).not.toBeInTheDocument()
  expect(screen.getByRole('tab', {name: '轨迹'})).toHaveAttribute('aria-selected', 'true')
})

it('closes Run diagnostics when switching to another conversation', async () => {
  const other = { ...summary, id: 'conv-2', title: '另一个会话' }
  vi.mocked(api.conversations).mockResolvedValue({ items: [summary, other] })
  vi.mocked(api.conversation).mockImplementation(async id => ({
    ...detail, id, title: id === summary.id ? summary.title : other.title,
    runs: [{ id: id === summary.id ? 'run-a' : 'run-b', status: 'succeeded' }],
  }))
  vi.mocked(api.run).mockImplementation(async id => ({ id, status: 'succeeded' }))
  vi.mocked(api.userDiagnosticRun).mockImplementation(() => new Promise<Awaited<ReturnType<typeof api.userDiagnosticRun>>>(() => {}))
  renderApp()
  await screen.findByRole('heading', { name: summary.title })
  const trace = openFirstTrace()
  fireEvent.click(await within(trace).findByRole('button', { name: '查看详细日志与模型调用' }))
  await waitFor(() => expect(api.userDiagnosticRun).toHaveBeenCalledWith('run-a'))
  fireEvent.click(screen.getByText('另一个会话', { selector: '.recent-name' }).closest('button')!)
  await screen.findByRole('heading', { name: other.title })
  fireEvent.click(screen.getByRole('tab', { name: '轨迹' }))
  const secondTrace = await screen.findByRole('region', { name: '执行轨迹' })
  fireEvent.click(within(secondTrace).getByRole('button', { name: /查看执行/ }))
  expect(await within(secondTrace).findByText('run-b')).toBeInTheDocument()
  expect(screen.queryByText('run-a')).not.toBeInTheDocument()
})

it.each([true, false])('clears the previous field change when overview opens an exact mapping target (draft=%s)', async hasDraft => {
  const field = { run_id: 'field-run', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
  const mapping: FieldMappingArtifact = { id: 'map-1', run_id: 'mapping-run', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true, summary: {rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0} }
  const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: mapping.id, revision: 0, status: 'active' as const, changed_count: 1, apply_run_id: null, applied_artifact_id: null, base_current: true }
  vi.mocked(api.conversation).mockResolvedValue({...detail, field_changes: [field], artifacts: [mapping], drafts: hasDraft ? [draft] : []})
  vi.mocked(api.fieldPreview).mockResolvedValue({...field, task_id: 'field-task', current: true, selected_group_ids: [], groups: []})
  renderApp()
  await screen.findByRole('heading', {name: '日志任务'})
  fireEvent.click(screen.getByRole('button', {name: '查看变更'}))
  await screen.findByRole('region', {name: '字段变更预览'})
  await waitFor(() => expect(api.fieldPreview).toHaveBeenCalledWith('field-run'))
  fireEvent.click(screen.getByRole('button', {name: '查看完整结果'}))
  await waitFor(() => expect(document.querySelector('.mapping-workspace')).toBeVisible())
  expect(screen.queryByRole('region', {name: '字段变更预览'})).not.toBeInTheDocument()
  if (hasDraft) await waitFor(() => expect(api.mappingDraft).toHaveBeenCalledWith('draft-1'))
})

it('shows an artifact opened after a field change preview', async () => {
  const field = { run_id: 'field-run', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
  const artifact: FieldMappingArtifact = { id: 'map-1', run_id: 'mapping-run', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true, summary: {rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0} }
  vi.mocked(api.conversation).mockResolvedValue({...detail, field_changes: [field], artifacts: [artifact], runs: [{id: 'mapping-run', status: 'succeeded', kind: 'field_mapping'}]})
  vi.mocked(api.fieldPreview).mockResolvedValue({...field, task_id: 'field-task', current: true, selected_group_ids: [], groups: []})
  renderApp()
  await screen.findByRole('heading', {name: '日志任务'})
  fireEvent.click(screen.getByRole('button', {name: '查看变更'}))
  await screen.findByRole('region', {name: '字段变更预览'})
  fireEvent.click(screen.getByRole('tab', {name: '轨迹'}))
  const trace = await screen.findByRole('region', {name: '执行轨迹'})
  fireEvent.click(within(trace).getByRole('button', {name: /查看执行/}))
  fireEvent.click(within(trace).getByRole('button', {name: /标准字段映射 · map-1/}))
  expect(screen.queryByRole('region', {name: '字段变更预览'})).not.toBeInTheDocument()
  expect(screen.getByRole('region', {name: '结果与产物'})).toHaveTextContent('版本')
})

it('opens the enum attachment workspace with the fill form from the conversation card (#473)', async () => {
  vi.mocked(api.conversation).mockResolvedValue({
    ...detail,
    messages: [
      { id: 'm-upload', actor: 'user', kind: 'file', content: '上传了枚举映射附件「enum.xlsx」', payload: { action: 'file_upload', file_id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping' } },
      { id: 'm-receipt', actor: 'assistant', kind: 'text', content: '已读取枚举映射表，请检查预览后开始填充。', run_id: 'run-enum' },
    ],
    files: [{ id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping', parse_status: 'succeeded' }],
    runs: [{ id: 'run-enum', status: 'succeeded', kind: 'file_ingest', message_id: 'm-upload', file_id: 'f-enum' }],
    artifacts: [], field_changes: [],
  })
  vi.mocked(api.enumPreview).mockResolvedValue({
    file_id: 'f-enum', name: 'enum.xlsx', current: true,
    sheets: [{ name: '事件结果', count: 12 }],
    sheet: { name: '事件结果', page: 1, size: 5, total: 12, rows: [{ '目标字段': '事件结果', '原始值': 'success', '映射值': '成功', mappingType: 'EQUAL' }] },
  })
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: '开始填充' }))
  expect(await screen.findByRole('heading', { name: '枚举附件规则' })).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: '结果／产物' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText('选择目标配置与字段后开始填充')).toBeInTheDocument()
  // 表单本体必须随提示一起在：真实的 BusinessOperations 操作表单（处理方式=填充值映射）挂在工作区。
  expect(screen.getByRole('form', { name: '后处理操作' })).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: '目标配置' })).toBeInTheDocument()
  // 填充进行中返回被禁用：退出填充只能走表单「收起」，避免提交中的表单被卸载后重复提交。
  expect(screen.getByRole('button', { name: '返回结果列表' })).toBeDisabled()
})

it('results header entry escapes a stale enum view and shows the artifact list (#473)', async () => {
  vi.mocked(api.conversation).mockResolvedValue({
    ...detail,
    messages: [
      { id: 'm-upload', actor: 'user', kind: 'file', content: '上传了枚举映射附件「enum.xlsx」', payload: { action: 'file_upload', file_id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping' } },
      { id: 'm-receipt', actor: 'assistant', kind: 'text', content: '已读取枚举映射表，请检查预览后开始填充。', run_id: 'run-enum' },
    ],
    files: [{ id: 'f-enum', name: 'enum.xlsx', role: 'enum_mapping', parse_status: 'succeeded' }],
    runs: [{ id: 'run-enum', status: 'succeeded', kind: 'file_ingest', message_id: 'm-upload', file_id: 'f-enum' }],
    artifacts: [], field_changes: [],
  })
  vi.mocked(api.enumPreview).mockResolvedValue({
    file_id: 'f-enum', name: 'enum.xlsx', current: true,
    sheets: [{ name: '事件结果', count: 12 }],
    sheet: { name: '事件结果', page: 1, size: 5, total: 12, rows: [{ '目标字段': '事件结果', '原始值': 'success', '映射值': '成功', mappingType: 'EQUAL' }] },
  })
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: '查看全部规则' }))
  expect(await screen.findByRole('heading', { name: '枚举附件规则' })).toBeInTheDocument()
  // 头部「结果与产物」是出口：清掉枚举视图定位，回到产物列表，不被旧视图遮蔽。
  fireEvent.click(screen.getByRole('button', { name: '结果与产物' }))
  expect(await screen.findByRole('heading', { name: '结果与产物' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: '枚举附件规则' })).not.toBeInTheDocument()
})

it('hosts the file mapping form in the results workspace when entered from the file card (#473)', async () => {
  vi.mocked(api.conversation).mockResolvedValue({
    ...detail,
    messages: [],
    files: [{ id: 'f1', name: 'demo.log', size: 2048, role: 'primary', parse_status: 'succeeded', mapping_eligible: true }],
    runs: [], artifacts: [], field_changes: [],
  })
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: '标准字段映射' }))
  expect(await screen.findByLabelText('文件映射参数')).toBeInTheDocument()
  expect(screen.getAllByRole('form', { name: '标准字段映射参数' }).length).toBeGreaterThan(0)
  expect(screen.getByText('当前会话还没有已发布产物。')).toBeInTheDocument()
})

describe('notification hierarchy and inline feedback (#477)', () => {
  it('shows SSE reconnect status inline inside the timeline and clears silently when reconnected', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(api.conversation)
        .mockResolvedValueOnce({ ...detail, messages: [{ id: 'm1', actor: 'assistant', content: '已准备就绪' }] })
        .mockRejectedValueOnce(new Error('still offline'))
        .mockResolvedValue({ ...detail, messages: [{ id: 'm1', actor: 'assistant', content: '已准备就绪' }] })
      renderApp()
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      const first = FakeEventSource.instances.at(-1)!
      expect(first).toBeTruthy()
      await act(async () => { first.onerror?.() })
      const timeline = document.querySelector('.timeline') as HTMLElement
      expect(within(timeline).getByText('实时连接中断，正在重连…')).toBeInTheDocument()
      expect(document.querySelector('.feedback.notice')).toBeNull()
      // 首次重试刷新仍失败时保持提示，直到 onopen 到来静默消失。
      await act(async () => { vi.advanceTimersByTime(2500); await Promise.resolve(); await Promise.resolve() })
      const reconnected = FakeEventSource.instances.at(-1)!
      expect(reconnected).not.toBe(first)
      expect(within(timeline).getByText('实时连接中断，正在重连…')).toBeInTheDocument()
      await act(async () => { reconnected.onopen?.() })
      expect(within(timeline).queryByText('实时连接中断，正在重连…')).not.toBeInTheDocument()
      // 再次断连后，探针刷新即使成功，CONNECTING 也不视为恢复（#496 C4）——提示保持到新连接真正 OPEN。
      await act(async () => { reconnected.onerror?.() })
      expect(within(timeline).getByText('实时连接中断，正在重连…')).toBeInTheDocument()
      await act(async () => {
        vi.advanceTimersByTime(2500)
        FakeEventSource.instances.at(-1)!.readyState = FakeEventSource.OPEN
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      })
      expect(within(timeline).queryByText('实时连接中断，正在重连…')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not mark the stream degraded when only the conversation list refresh fails (#496 C6)', async () => {
    vi.mocked(api.conversations)
      .mockResolvedValueOnce({ items: [summary] })
      .mockRejectedValue(new Error('list down'))
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'm1', actor: 'assistant', content: '准备就绪' }] })
    renderApp()
    await screen.findByText('准备就绪')
    const source = FakeEventSource.instances.at(-1)!
    await act(async () => {
      source.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 2, event_type: 'run_succeeded', resource_id: 'r1' }) }))
    })
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBeGreaterThanOrEqual(2))
    const timeline = document.querySelector('.timeline') as HTMLElement
    // 明细刷新成功，仅侧栏列表 GET 失败不标 degraded。
    expect(within(timeline).queryByText(/实时更新暂不可用/)).not.toBeInTheDocument()
  })

  it('lands an earlier successful refresh when a superseding refresh fails (#496 C7)', async () => {
    const queued = { ...detail, runs: [{ id: 'run-1', status: 'queued' }] }
    const running = { ...detail, runs: [{ id: 'run-1', status: 'running' }] }
    let resolveFirst: (value: typeof running) => void = () => {}
    let rejectSecond: (reason: Error) => void = () => {}
    vi.mocked(api.conversation)
      .mockResolvedValueOnce(queued)
      .mockImplementationOnce(() => new Promise<typeof running>(resolve => { resolveFirst = resolve }))
      .mockImplementationOnce(() => new Promise<typeof running>((_resolve, reject) => { rejectSecond = reject }))
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    openFirstTrace()
    const trace = screen.getByRole('region', { name: '执行轨迹' })
    const source = FakeEventSource.instances.at(-1)!
    source.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 7, event_type: 'run_queued', resource_id: 'run-1' }) }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(2))
    source.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 8, event_type: 'run_succeeded', resource_id: 'run-1' }) }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(3))
    // 较早请求先成功落地（appliedToken 推进），较新请求随后失败——已落地的较新态不白丢。
    await act(async () => resolveFirst(running))
    await waitFor(() => expect(trace).toHaveTextContent('运行中'))
    await act(async () => rejectSecond(new Error('transient')))
    expect(trace).toHaveTextContent('运行中')
  })

  it('falls back to current conversation state to open field changes when interception refresh is superseded (#496 C8)', async () => {
    const field = { run_id: 'fc-sup', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
    let resolveInterception: (value: typeof detail) => void = () => {}
    vi.mocked(api.conversation)
      .mockResolvedValueOnce(detail)
      .mockImplementationOnce(() => new Promise<typeof detail>(resolve => { resolveInterception = resolve }))
      .mockResolvedValueOnce({ ...detail, field_changes: [field] })
    vi.mocked(api.fieldPreview).mockResolvedValue({ ...field, task_id: 'task-fc', current: true, selected_group_ids: [], groups: [] })
    vi.mocked(api.sendMessage).mockRejectedValueOnce(Object.assign(new Error('field preview required'), { code: 'field_preview_resolution_required' }))
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '继续处理' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(2))
    // 较新 SSE 校准先完成并落地含 field_changes 的最新态，使拦截触发的那次 refreshActive 返回 undefined。
    const source = FakeEventSource.instances.at(-1)!
    await act(async () => {
      source.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 9, event_type: 'run_succeeded', resource_id: 'fc-sup' }) }))
    })
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBe(3))
    await act(async () => resolveInterception(detail))
    expect(await screen.findByRole('region', { name: '字段变更预览' })).toBeInTheDocument()
  })

  it('shows inline refresh recovery inside the timeline when SSE lifecycle calibration fails', async () => {
    vi.mocked(api.conversation)
      .mockResolvedValueOnce({ ...detail, messages: [{ id: 'm1', actor: 'assistant', content: '运行准备就绪' }] })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue({ ...detail, messages: [{ id: 'm1', actor: 'assistant', content: '运行准备就绪' }] })
    renderApp()
    await screen.findByText('运行准备就绪')
    const source = FakeEventSource.instances.at(-1)!
    await act(async () => {
      source.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ sequence: 2, event_type: 'run_succeeded', resource_id: 'r1' }) }))
    })
    const timeline = document.querySelector('.timeline') as HTMLElement
    expect(await screen.findByText('实时更新暂不可用，可刷新恢复。')).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
    const refreshesBefore = vi.mocked(api.conversation).mock.calls.length
    fireEvent.click(within(timeline).getByRole('button', { name: '立即刷新' }))
    // #496 F4：恢复必须伴随真实刷新落地，不只是清除提示。
    await waitFor(() => expect(vi.mocked(api.conversation).mock.calls.length).toBeGreaterThan(refreshesBefore))
    await waitFor(() => expect(within(timeline).queryByText('实时更新暂不可用，可刷新恢复。')).not.toBeInTheDocument())
  })

  it('shows editingPending guard inline inside the mapping resource pane without losing draft selection', async () => {
    const artifact: FieldMappingArtifact = { id: 'map-1', run_id: 'r1', file_id: 'f1', result_message_id: 'm-res', kind: 'field_mapping', status: 'published', current: true, summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } }
    const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active' as const, changed_count: 0, operation_count: 0, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'm-res', actor: 'assistant', content: '映射完成', run_id: 'r1' }], artifacts: [artifact], drafts: [draft] })
    vi.mocked(api.mappingDraft).mockResolvedValue(draft)
    vi.mocked(api.createMappingDraft).mockResolvedValue(draft)
    vi.mocked(api.standardFields).mockResolvedValue({ items: [{ name: '源地址', category: '', occupied_by: null, disabled_reason: null }, { name: '目的地址', category: '', occupied_by: null, disabled_reason: null }] })
    vi.mocked(api.mappingView).mockResolvedValue({ artifact_id: 'map-1', sub_rules: [{ id: '0', name: '登录', field_count: 1 }], sub_rule_id: '0', items: [{ source_path: 'src.ip', samples: ['1.1.1.1'], expanded_samples: [], standard_field: '源地址', evidence: '规则', status: 'matched', warning: '', user_modified: false, draft_modified: false, operation_key: 'row-src', sub_rule_id: '0', editable: true }], total: 1, page: 1, page_size: 50, sample_line_reference: 'log_entry' })
    vi.mocked(api.saveMapping).mockRejectedValueOnce(new Error('保存失败'))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
    await waitFor(() => expect(screen.getByLabelText('src.ip 标准字段')).toBeEnabled())
    fireEvent.click(screen.getByRole('combobox', { name: 'src.ip 标准字段' }))
    fireEvent.click(screen.getByRole('option', { name: /^目的地址/ }))
    await screen.findByText('保存失败')
    fireEvent.click(screen.getByRole('button', { name: '结果与产物' }))
    const resourcePanel = screen.getByRole('complementary', { name: '资源工作区' })
    expect(within(resourcePanel).getByText('请先重试保存或取消当前字段修改。')).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(screen.getByRole('combobox', { name: 'src.ip 标准字段' })).toHaveTextContent('目的地址')
    fireEvent.click(screen.getByRole('button', { name: '重新加载草稿（放弃未保存选择）' }))
    await waitFor(() => expect(within(resourcePanel).queryByText('请先重试保存或取消当前字段修改。')).not.toBeInTheDocument())
  })

  it('surfaces field-change send interception in the single composer send-block bar and reopens preview when collapsed', async () => {
    const field = { run_id: 'fc-1', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, field_changes: [field] })
    vi.mocked(api.fieldPreview).mockResolvedValue({ ...field, task_id: 'task-fc', current: true, selected_group_ids: [], groups: [] })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '导出配置' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    const previewRegion = await screen.findByRole('region', { name: '字段变更预览' })
    const composerRegion = document.querySelector('.composer-region') as HTMLElement
    // W8 收敛：发送拦截统一在 composer 单一就近条展示，不在工作区重复挂第 3 套横条。
    expect(within(composerRegion).getByText('消息尚未发送，请先处理当前字段变更。')).toBeInTheDocument()
    expect(within(previewRegion).queryByText('消息尚未发送，请先处理当前字段变更。')).not.toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('导出配置')
    expect(api.sendMessage).not.toHaveBeenCalled()
    // 收起工作区后 composer 单一拦截条立即可一键回到变更预览。
    fireEvent.click(screen.getByRole('button', { name: /收起工作区/ }))
    expect(within(composerRegion).getByText('消息尚未发送，请先处理当前字段变更。')).toBeInTheDocument()
    fireEvent.click(within(composerRegion).getByRole('button', { name: '打开变更预览' }))
    expect(await screen.findByRole('region', { name: '字段变更预览' })).toBeVisible()
  })

  it('handles server field_preview_resolution_required in the single composer send-block bar and retains error banner for errors', async () => {
    const field = { run_id: 'fc-srv', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
    vi.mocked(api.conversation)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, field_changes: [field] })
    vi.mocked(api.fieldPreview).mockResolvedValue({ ...field, task_id: 'task-fc', current: true, selected_group_ids: [], groups: [] })
    vi.mocked(api.sendMessage)
      .mockRejectedValueOnce(Object.assign(new Error('field preview required'), { code: 'field_preview_resolution_required' }))
      .mockRejectedValueOnce(new Error('后端暂时不可用'))
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '继续处理' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await screen.findByRole('region', { name: '字段变更预览' })
    const composerRegion = document.querySelector('.composer-region') as HTMLElement
    expect(within(composerRegion).getByText('请先查看字段变更，应用或取消后再发送。')).toBeInTheDocument()
    expect(document.querySelector('.feedback.notice')).toBeNull()
    // 错误级仍保留醒目顶部 error 横条。
    vi.mocked(api.createConversation).mockRejectedValueOnce(new Error('服务异常'))
    fireEvent.click(screen.getByRole('button', { name: '新建会话' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('服务异常')
    expect(document.querySelector('.feedback.error')).not.toBeNull()
  })
})

describe('unified send interception chain (#478)', () => {
  it('shows one composer send-block bar for unapplied drafts and transitions into the single pre-send dialog', async () => {
    const artifact: FieldMappingArtifact = { id: 'map-1', run_id: 'r1', file_id: 'f1', result_message_id: 'm-res', kind: 'field_mapping', status: 'published', current: true, summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } }
    const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active' as const, changed_count: 2, operation_count: 2, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'm-res', actor: 'assistant', content: '映射完成', run_id: 'r1' }], artifacts: [artifact], drafts: [draft] })
    renderApp()
    const block = await screen.findByText(/当前有 2 处未应用的映射草稿/)
    const bar = block.closest('.composer-send-block') as HTMLElement
    expect(bar).toHaveAttribute('data-send-block', 'draft')
    expect(document.querySelectorAll('.composer-send-block')).toHaveLength(1)
    // 输入内容后点击「处理映射草稿」直接进入统一发送前处理弹窗，同时隐藏就近条避免重复形态。
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '导出结果' } })
    fireEvent.click(within(bar).getByRole('button', { name: '处理映射草稿' }))
    expect(await screen.findByRole('dialog', { name: '发送前处理映射草稿' })).toBeInTheDocument()
    expect(document.querySelectorAll('.composer-send-block')).toHaveLength(0)
  })

  it('replaces inline confirmation card with the single composer send-block bar and resolves via the unified dialog', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'r-wait', status: 'waiting_confirmation', kind: 'user_request' }] })
    vi.mocked(api.confirmationToken).mockResolvedValue({ token: 'tok-1', kind: 'business_plan', checkpoint_revision: 1, payload: { question: '确认执行导出？', operations: ['export'] } })
    vi.mocked(api.confirmRun).mockResolvedValue({ id: 'r-wait', status: 'queued' })
    renderApp()
    const blockText = await screen.findByText(/当前有待确认的执行方案/)
    const bar = blockText.closest('.composer-send-block') as HTMLElement
    expect(bar).toHaveAttribute('data-send-block', 'confirmation')
    // 不再在 composer 上方平铺大卡片或预取 token。
    expect(screen.queryByRole('region', { name: '执行方案确认' })).not.toBeInTheDocument()
    expect(api.confirmationToken).not.toHaveBeenCalled()
    // 无草稿文本时点击「去确认执行方案」打开统一弹窗直接确认。
    fireEvent.click(within(bar).getByRole('button', { name: '去确认执行方案' }))
    const dialog = await screen.findByRole('dialog', { name: '确认执行方案' })
    await within(dialog).findByText('确认执行导出？')
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'r-wait', status: 'succeeded', kind: 'user_request' }] })
    fireEvent.click(within(dialog).getByRole('button', { name: '确认执行' }))
    await waitFor(() => expect(api.confirmRun).toHaveBeenCalledWith('r-wait', expect.objectContaining({ token: 'tok-1' }), expect.any(String)))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.querySelectorAll('.composer-send-block')).toHaveLength(0)
  })

  it('shows at most one composer send-block bar by priority when multiple blockers coexist', async () => {
    const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active' as const, changed_count: 1, operation_count: 1, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }
    const field = { run_id: 'fc-1', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
    vi.mocked(api.conversation).mockResolvedValue({
      ...detail,
      drafts: [draft],
      field_changes: [field],
      runs: [{ id: 'r-wait', status: 'waiting_confirmation', kind: 'user_request' }],
    })
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    const bars = document.querySelectorAll('.composer-send-block')
    expect(bars).toHaveLength(1)
    expect(bars[0]).toHaveAttribute('data-send-block', 'draft')
    expect(bars[0]).toHaveTextContent('处理映射草稿')
  })

  it('recovers server confirmation_resolution_required through the unified pre-send dialog without losing unsent text', async () => {
    vi.mocked(api.conversation)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, runs: [{ id: 'r-srv', status: 'waiting_confirmation', kind: 'user_request' }] })
    vi.mocked(api.confirmationToken).mockResolvedValue({ token: 'tok-srv', kind: 'business_plan', checkpoint_revision: 1, payload: { question: '是否继续执行？', operations: ['fill'] } })
    vi.mocked(api.sendMessage).mockRejectedValueOnce(Object.assign(new Error('confirmation required'), { code: 'confirmation_resolution_required' }))
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '下一轮指令' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    const dialog = await screen.findByRole('dialog', { name: '发送前处理执行方案' })
    await within(dialog).findByText('是否继续执行？')
    expect(screen.getByRole('textbox', { name: '消息内容' })).toHaveValue('下一轮指令')
  })

  it('keeps the confirmation dialog open while confirm is in flight even on Escape (#496 D2)', async () => {
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, runs: [{ id: 'r-wait', status: 'waiting_confirmation', kind: 'user_request' }] })
    vi.mocked(api.confirmationToken).mockResolvedValue({ token: 'tok-1', kind: 'business_plan', checkpoint_revision: 1, payload: { question: '确认执行导出？', operations: ['export'] } })
    let resolveConfirm: (value: { id: string; status: string }) => void = () => {}
    vi.mocked(api.confirmRun).mockReturnValue(new Promise(resolve => { resolveConfirm = resolve }))
    vi.mocked(api.run).mockResolvedValue({ id: 'r-wait', status: 'succeeded' })
    renderApp()
    const bar = (await screen.findByText(/当前有待确认的执行方案/)).closest('.composer-send-block') as HTMLElement
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '导出结果' } })
    fireEvent.click(within(bar).getByRole('button', { name: '去确认执行方案' }))
    const dialog = await screen.findByRole('dialog', { name: '发送前处理执行方案' })
    await within(dialog).findByText('确认执行导出？')
    fireEvent.click(within(dialog).getByRole('button', { name: '确认完成后发送' }))
    // 确认在途：Esc 不得关闭弹窗——否则轮询中断、消息悬挂。
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '发送前处理执行方案' })).toBeInTheDocument()
    await act(async () => resolveConfirm({ id: 'r-wait', status: 'queued' }))
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '发送前处理执行方案' })).not.toBeInTheDocument())
  })

  it('closes the resolution dialog when the post-resolve send hits field_preview interception (#496 D1)', async () => {
    const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active' as const, changed_count: 1, operation_count: 1, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }
    const field = { run_id: 'fc-1', revision: 1, status: 'ready', apply_run_id: null, applied_artifact_id: null, undo_run_id: null, restored_artifact_id: null }
    vi.mocked(api.conversation)
      .mockResolvedValueOnce({ ...detail, drafts: [draft], field_changes: [field] })
      .mockResolvedValueOnce({ ...detail, drafts: [draft], field_changes: [field] })
      .mockResolvedValue({ ...detail, field_changes: [field] })
    vi.mocked(api.discardMappingDraft).mockResolvedValue({ ...draft, status: 'discarded' })
    vi.mocked(api.mappingDraft).mockResolvedValue(draft)
    vi.mocked(api.fieldPreview).mockResolvedValue({ ...field, task_id: 'task-fc', current: true, selected_group_ids: [], groups: [] })
    vi.mocked(api.sendMessage).mockRejectedValueOnce(Object.assign(new Error('field preview required'), { code: 'field_preview_resolution_required' }))
    renderApp()
    await screen.findByRole('heading', { name: '日志任务' })
    fireEvent.change(screen.getByRole('textbox', { name: '消息内容' }), { target: { value: '导出结果' } })
    fireEvent.click(within(document.querySelector('.composer-send-block') as HTMLElement).getByRole('button', { name: '处理映射草稿' }))
    const dialog = await screen.findByRole('dialog', { name: '发送前处理映射草稿' })
    fireEvent.click(within(dialog).getByRole('button', { name: '丢弃后发送' }))
    // 丢弃后发送遇 field_preview：弹窗让位给 composer 拦截条，「查看变更」入口不被遮住。
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '发送前处理映射草稿' })).not.toBeInTheDocument())
    const composerRegion = document.querySelector('.composer-region') as HTMLElement
    expect(within(composerRegion).getByText('请先查看字段变更，应用或取消后再发送。')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: '字段变更预览' })).toBeInTheDocument()
  })

  it('offers one-click return to mapping editor from composer send-block when editingPending is active and workspace is collapsed', async () => {
    const artifact: FieldMappingArtifact = { id: 'map-1', run_id: 'r1', file_id: 'f1', result_message_id: 'm-res', kind: 'field_mapping', status: 'published', current: true, summary: { rule_count: 1, field_count: 1, matched_count: 1, unmatched_count: 0, parse_error_count: 0 } }
    const draft = { id: 'draft-1', conversation_id: 'conv-1', base_artifact_id: 'map-1', revision: 1, status: 'active' as const, changed_count: 0, operation_count: 0, operations: [], base_current: true, apply_run_id: null, applied_artifact_id: null }
    vi.mocked(api.conversation).mockResolvedValue({ ...detail, messages: [{ id: 'm-res', actor: 'assistant', content: '映射完成', run_id: 'r1' }], artifacts: [artifact], drafts: [draft] })
    vi.mocked(api.mappingDraft).mockResolvedValue(draft)
    vi.mocked(api.createMappingDraft).mockResolvedValue(draft)
    vi.mocked(api.standardFields).mockResolvedValue({ items: [{ name: '源地址', category: '', occupied_by: null, disabled_reason: null }, { name: '目的地址', category: '', occupied_by: null, disabled_reason: null }] })
    vi.mocked(api.mappingView).mockResolvedValue({ artifact_id: 'map-1', sub_rules: [{ id: '0', name: '登录', field_count: 1 }], sub_rule_id: '0', items: [{ source_path: 'src.ip', samples: ['1.1.1.1'], expanded_samples: [], standard_field: '源地址', evidence: '规则', status: 'matched', warning: '', user_modified: false, draft_modified: false, operation_key: 'row-src', sub_rule_id: '0', editable: true }], total: 1, page: 1, page_size: 50, sample_line_reference: 'log_entry' })
    vi.mocked(api.saveMapping).mockRejectedValueOnce(new Error('保存失败'))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '查看完整结果' }))
    await waitFor(() => expect(screen.getByLabelText('src.ip 标准字段')).toBeEnabled())
    fireEvent.click(screen.getByRole('combobox', { name: 'src.ip 标准字段' }))
    fireEvent.click(screen.getByRole('option', { name: /^目的地址/ }))
    await screen.findByText('保存失败')
    const bar = document.querySelector('.composer-send-block') as HTMLElement
    expect(bar).toHaveAttribute('data-send-block', 'editing_pending')
    expect(bar).toHaveTextContent('消息暂不可发送')
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /收起工作区/ }))
    const reopen = within(document.querySelector('.composer-send-block') as HTMLElement).getByRole('button', { name: '打开字段编辑' })
    fireEvent.click(reopen)
    expect(screen.getByRole('complementary', { name: '资源工作区' })).toBeVisible()
  })
})

describe('sidebar conversation deletion (#498)', () => {
  it('deletes a conversation after confirmation and removes it from the list', async () => {
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, { ...summary, id: 'conv-2', title: '另一个会话' }] })
    vi.mocked(api.deleteConversation).mockResolvedValue({ id: 'conv-2', deleted: true })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '删除会话 另一个会话' }))
    const dialog = screen.getByRole('dialog', { name: '删除会话' })
    expect(dialog).toHaveTextContent('将永久删除「另一个会话」及其全部消息、上传文件与历史结果，不可恢复')
    fireEvent.click(within(dialog).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(api.deleteConversation).toHaveBeenCalledWith('conv-2'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '删除会话' })).not.toBeInTheDocument())
    expect(screen.queryByText('另一个会话', { selector: '.recent-name' })).not.toBeInTheDocument()
    expect(screen.getByText('日志任务', { selector: '.recent-name' })).toBeInTheDocument()
  })

  it('falls back to the first remaining conversation after deleting the active one', async () => {
    vi.mocked(api.conversations).mockResolvedValue({ items: [summary, { ...summary, id: 'conv-2', title: '另一个会话' }] })
    vi.mocked(api.conversation).mockImplementation(async id => ({
      ...(id === 'conv-2' ? { ...summary, id: 'conv-2', title: '另一个会话' } : detail),
      messages: [], files: [], runs: [],
    }))
    vi.mocked(api.deleteConversation).mockResolvedValue({ id: 'conv-1', deleted: true })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '删除会话 日志任务' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '删除会话' })).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(api.conversation).toHaveBeenCalledWith('conv-2'))
    expect(screen.queryByText('日志任务', { selector: '.recent-name' })).not.toBeInTheDocument()
    expect(screen.getByText('另一个会话', { selector: '.recent-name' })).toHaveClass('recent-name')
    expect(document.querySelector('.recent-item.active')).toHaveTextContent('另一个会话')
  })

  it('falls back to the empty state without auto-creating a conversation after deleting the last one', async () => {
    vi.mocked(api.deleteConversation).mockResolvedValue({ id: 'conv-1', deleted: true })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '删除会话 日志任务' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '删除会话' })).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(screen.queryByText('日志任务', { selector: '.recent-name' })).not.toBeInTheDocument())
    expect(screen.getByText('新建会话开始工作')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '从一句话或一个文件开始' })).toBeInTheDocument()
    expect(api.createConversation).not.toHaveBeenCalled()
  })

  it('shows the active-run notice next to the row on 409 and keeps the conversation listed', async () => {
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '删除会话 日志任务' }))
    vi.mocked(api.deleteConversation).mockImplementation(async () => {
      const error = new Error('该会话有正在执行的任务，请先停止或等待完成再删除。') as Error & { code?: string }
      error.code = 'conversation_active_run'
      throw error
    })
    fireEvent.click(within(screen.getByRole('dialog', { name: '删除会话' })).getByRole('button', { name: '删除' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('该会话有正在执行的任务，请先停止或等待完成再删除')
    expect(screen.queryByRole('dialog', { name: '删除会话' })).not.toBeInTheDocument()
    expect(screen.getByText('日志任务', { selector: '.recent-name' })).toBeInTheDocument()
    expect(document.querySelector('.feedback.error')).toBeNull()
  })
})


