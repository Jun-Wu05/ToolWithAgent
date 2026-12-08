import { act, cleanup, render } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useConversationStream } from './useConversationStream'
import { api, type Conversation, type ConversationSummary, type Run } from '../api'

vi.mock('../api', () => ({ api: { eventsUrl: vi.fn(() => '/events') } }))

class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = FakeEventSource.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  static instances: FakeEventSource[] = []
  constructor(public url: string) { FakeEventSource.instances.push(this) }
  close() { this.readyState = FakeEventSource.CLOSED }
}

const viewToken = { current: 1 }
let latest: ReturnType<typeof useConversationStream> | null = null
const conversationRef: { current: Conversation | null } = { current: null }
const conversationsRef: { current: ConversationSummary[] } = { current: [] }

const detail = (runs: Run[]): Conversation =>
  ({ id: 'c1', title: 't', created_at: '', updated_at: '', messages: [], files: [], runs })

function Probe({ refreshActive, activeId = 'c1', hasActiveRun = false, initialConversations = [] as ConversationSummary[], initialConversation = null as Conversation | null }: {
  refreshActive: (id: string) => Promise<Conversation | undefined>
  activeId?: string | null
  hasActiveRun?: boolean
  initialConversations?: ConversationSummary[]
  initialConversation?: Conversation | null
}) {
  const [conversation, setConversation] = useState<Conversation | null>(initialConversation)
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true })
  latest = useConversationStream({ activeId, hasActiveRun, viewToken, refreshActive, setConversation, setConversations })
  conversationRef.current = conversation
  conversationsRef.current = conversations
  return null
}

const message = (data: Record<string, unknown>) => new MessageEvent('message', { data: JSON.stringify(data) })

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource)
  FakeEventSource.instances = []
  viewToken.current = 1
  latest = null
  conversationRef.current = null
  conversationsRef.current = []
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('replays the run_started patch after a stale calibration snapshot lands (#496 C1)', async () => {
  let resolveRefresh: (value: Conversation) => void = () => {}
  const queued = detail([{ id: 'run-1', status: 'queued', kind: 'field_mapping' }])
  const refreshActive = vi.fn(() => new Promise<Conversation>(resolve => { resolveRefresh = resolve }))
  render(<Probe refreshActive={refreshActive} initialConversation={queued} />)
  const source = FakeEventSource.instances.at(-1)!
  await act(async () => { source.onmessage?.(message({ sequence: 4, event_type: 'run_queued', resource_id: 'run-1' })) })
  // 校准在途；run_started 本地补丁立即生效。
  expect(refreshActive).toHaveBeenCalledWith('c1')
  await act(async () => { source.onmessage?.(message({ sequence: 5, event_type: 'run_started', resource_id: 'run-1' })) })
  expect(conversationRef.current?.runs[0]?.status).toBe('running')
  // 在途校准的旧快照（排队）落地：#496 C1 补丁重放，Run 不回滚成排队。
  await act(async () => resolveRefresh(queued))
  expect(conversationRef.current?.runs[0]?.status).toBe('running')
})

it('drops the run_started patch once a fresh snapshot confirms the newer status (#496 C1)', async () => {
  const queued = detail([{ id: 'run-1', status: 'queued', kind: 'field_mapping' }])
  const running = detail([{ id: 'run-1', status: 'running', kind: 'field_mapping' }])
  const refreshActive = vi.fn(async () => running)
  render(<Probe refreshActive={refreshActive} initialConversation={queued} />)
  const source = FakeEventSource.instances.at(-1)!
  await act(async () => { source.onmessage?.(message({ sequence: 4, event_type: 'run_queued', resource_id: 'run-1' })) })
  await act(async () => { source.onmessage?.(message({ sequence: 5, event_type: 'run_started', resource_id: 'run-1' })) })
  // 快照已确认 running：补丁被消费清除，后续旧快照不再被强制回写。
  expect(conversationRef.current?.runs[0]?.status).toBe('running')
})

it('patches the conversation list run status on run_started without a list refresh (#496 C2)', async () => {
  const refreshActive = vi.fn(async () => undefined)
  render(<Probe refreshActive={refreshActive} initialConversations={[{ id: 'c1', title: 't', created_at: '', updated_at: '', latest_run_status: 'queued' }]} />)
  const source = FakeEventSource.instances.at(-1)!
  const before = vi.mocked(api.eventsUrl).mock.calls.length
  await act(async () => { source.onmessage?.(message({ sequence: 5, event_type: 'run_started', resource_id: 'run-1' })) })
  expect(conversationsRef.current[0]?.latest_run_status).toBe('running')
  expect(vi.mocked(api.eventsUrl).mock.calls.length).toBe(before)
})

it('caps the per-run live bucket for long batches (#496 C3)', async () => {
  const refreshActive = vi.fn(async () => undefined)
  render(<Probe refreshActive={refreshActive} />)
  const source = FakeEventSource.instances.at(-1)!
  await act(async () => {
    for (let index = 1; index <= 205; index++) {
      source.onmessage?.(message({ sequence: index, event_type: 'run_progress', resource_id: 'run-1', payload: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', scope_id: 's' + index } }))
    }
  })
  const bucket = latest!.liveEvents['run-1']
  expect(bucket).toHaveLength(200)
  expect(bucket.at(-1)?.sequence).toBe(205)
})

it('prunes the live bucket when the run reaches a terminal state (#496 C3)', async () => {
  const refreshing: Promise<Conversation | undefined> = Promise.resolve(undefined)
  const refreshActive = vi.fn(() => refreshing)
  render(<Probe refreshActive={refreshActive} />)
  const source = FakeEventSource.instances.at(-1)!
  await act(async () => { source.onmessage?.(message({ sequence: 1, event_type: 'run_progress', resource_id: 'run-1', payload: { operation: 'field_mapping', phase: 'retrieval', progress_status: 'running', scope_id: 's1' } })) })
  expect(latest!.liveEvents['run-1']).toHaveLength(1)
  await act(async () => { source.onmessage?.(message({ sequence: 2, event_type: 'run_succeeded', resource_id: 'run-1' })) })
  // 终态：直播分桶修剪，明细由校准快照承担。
  expect(latest!.liveEvents['run-1']).toBeUndefined()
  await act(async () => { source.onmessage?.(message({ sequence: 3, event_type: 'run_cancelling', resource_id: 'run-1' })) })
  // 取消中不是终态：不为该事件修剪（此事件也无处可修剪，幂等）。
  expect(latest!.liveEvents['run-1']).toBeUndefined()
  expect(refreshActive).toHaveBeenCalled()
})

it('keeps the degraded notice until a real refresh lands (#496 C7)', async () => {
  let mode: 'reject' | 'superseded' | 'ok' = 'reject'
  const refreshActive = vi.fn(async () => {
    if (mode === 'reject') throw new Error('down')
    if (mode === 'superseded') return undefined
    return detail([{ id: 'run-1', status: 'running' }])
  })
  render(<Probe refreshActive={refreshActive} />)
  const source = FakeEventSource.instances.at(-1)!
  await act(async () => { source.onmessage?.(message({ sequence: 1, event_type: 'run_queued', resource_id: 'run-1' })) })
  expect(latest!.connectionNotice?.kind).toBe('degraded')
  mode = 'superseded'
  await act(async () => latest!.refreshConnection())
  // 被取代的刷新（未落地）不消除降级提示。
  expect(latest!.connectionNotice?.kind).toBe('degraded')
  mode = 'ok'
  await act(async () => latest!.refreshConnection())
  // 真实结果落地才消除。
  expect(latest!.connectionNotice).toBeNull()
})

it('only treats an OPEN reconnect probe as recovered (#496 C4)', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const refreshActive = vi.fn(async () => detail([]))
    render(<Probe refreshActive={refreshActive} />)
    const first = FakeEventSource.instances.at(-1)!
    await act(async () => { first.onerror?.() })
    expect(latest!.connectionNotice?.kind).toBe('reconnecting')
    await act(async () => { vi.advanceTimersByTime(2600); await Promise.resolve() })
    // 新实例仍 CONNECTING：校准成功也不提前清除重连提示。
    expect(FakeEventSource.instances.length).toBe(2)
    expect(latest!.connectionNotice?.kind).toBe('reconnecting')
    // 第二轮：探针实例在刷新返回前到达 OPEN，恢复提示被清除。
    await act(async () => { FakeEventSource.instances.at(-1)!.onerror?.() })
    await act(async () => {
      vi.advanceTimersByTime(2600)
      FakeEventSource.instances.at(-1)!.readyState = FakeEventSource.OPEN
      await Promise.resolve(); await Promise.resolve()
    })
    expect(latest!.connectionNotice).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('guards refreshConnection against clearing a notice after switching views (#496 C5)', async () => {
  let resolveOld: (value: Conversation) => void = () => {}
  const refreshActive = vi.fn(() => new Promise<Conversation>(resolve => { resolveOld = resolve }))
  render(<Probe refreshActive={refreshActive} />)
  await act(async () => { latest!.setConnectionNotice({ kind: 'degraded', text: '旧提示' }) })
  latest!.refreshConnection()
  // 切换视图（viewToken 推进）且新视图进入降级态：旧刷新落地不得误清新视图提示。
  viewToken.current += 1
  await act(async () => { latest!.setConnectionNotice({ kind: 'degraded', text: '新提示' }) })
  await act(async () => resolveOld(detail([])))
  expect(latest!.connectionNotice?.text).toBe('新提示')
})

