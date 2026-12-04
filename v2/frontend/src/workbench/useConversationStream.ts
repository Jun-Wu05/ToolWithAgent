import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { api, type Conversation, type ConversationSummary, type ProgressSummary } from '../api'
import type { ConnectionNotice } from '../ConversationTimeline'
import type { LiveProgressEvent } from './types'

type UseConversationStreamParams = {
  activeId: string | null
  hasActiveRun?: boolean
  viewToken: MutableRefObject<number>
  refreshActive: (id: string) => Promise<Conversation | undefined>
  setConversation: Dispatch<SetStateAction<Conversation | null>>
  setConversations: Dispatch<SetStateAction<ConversationSummary[]>>
}

const ACTIVE_RUN_STALL_MS = 3000
const ACTIVE_RUN_STALL_CAP_MS = 30000
// #496 C3：单 Run 直播分桶保留上限——长批次不再无界累积拖慢工作台。
const MAX_LIVE_EVENTS_PER_RUN = 200

// #496 C3：Run 终态事件——明细快照经校准落地后直播分桶即可修剪。
const TERMINAL_STREAM_EVENTS = new Set(['run_succeeded', 'run_failed', 'run_cancelled'])

const CALIBRATE_EVENTS = new Set([
  'run_queued',
  'run_succeeded',
  'run_failed',
  'run_cancelled',
  'run_cancelling',
  'run_waiting_confirmation',
  'artifact_published',
])

export function useConversationStream({
  activeId,
  hasActiveRun = false,
  viewToken,
  refreshActive,
  setConversation,
  setConversations,
}: UseConversationStreamParams) {
  const [latestProgress, setLatestProgress] = useState<{ runId: string; summary: ProgressSummary } | null>(null)
  const [liveEvents, setLiveEvents] = useState<Record<string, LiveProgressEvent[]>>({})
  const [connectionNotice, setConnectionNotice] = useState<ConnectionNotice | null>(null)
  const eventSequence = useRef(0)
  const lastEventAt = useRef(0)
  const stallTicks = useRef(0)
  // #496 C1：run_started 本地补丁记录在案，校准快照落地后重放，不被在途旧快照回滚成排队。
  const pendingRunPatches = useRef(new Map<string, string>())

  const resetStreamState = useCallback(() => {
    setLatestProgress(null)
    setLiveEvents({})
    setConnectionNotice(null)
    pendingRunPatches.current.clear()
    lastEventAt.current = 0
    stallTicks.current = 0
  }, [])

  // #496 C1：校准快照落地后重放待应用 run_started 补丁；若快照已反映非 queued 状态则消费清除。
  const replayPendingRunPatches = useCallback((detail: Conversation) => {
    if (!pendingRunPatches.current.size) return
    for (const [runId] of pendingRunPatches.current) {
      const run = detail.runs.find(item => item.id === runId)
      if (!run || run.status !== 'queued') pendingRunPatches.current.delete(runId)
    }
    if (!pendingRunPatches.current.size) return
    setConversation(current => {
      if (!current || current.id !== detail.id || !pendingRunPatches.current.size) return current
      let changed = false
      const runs = current.runs.map(run => {
        if (pendingRunPatches.current.get(run.id) === 'running' && run.status === 'queued') {
          changed = true
          return { ...run, status: 'running' }
        }
        return run
      })
      return changed ? { ...current, runs } : current
    })
  }, [setConversation])

  // 校准快照落地后的统一收尾：#496 C7 仅真实结果落地才消除降级提示；
  // #496 C1 重放 run_started 补丁；被取代/失效的刷新（detail 为空）不产生副作用。
  const settleRefresh = useCallback((detail: Conversation | undefined) => {
    if (!detail) return
    replayPendingRunPatches(detail)
    setConnectionNotice(current => current?.kind === 'degraded' ? null : current)
  }, [replayPendingRunPatches])

  const refreshConnection = useCallback(() => {
    if (!activeId) return
    const version = viewToken.current
    void refreshActive(activeId)
      .then(detail => {
        // #496 C5/C7：视图守卫 + 仅真实结果落地才清提示，切会话后不误清新会话提示。
        if (detail && version === viewToken.current) setConnectionNotice(null)
      })
      .catch(() => {
        if (version === viewToken.current) setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' })
      })
  }, [activeId, refreshActive, viewToken])

  useEffect(() => {
    if (!activeId) return
    sessionStorage.setItem('twa-v2-active', activeId)
    eventSequence.current = 0
    pendingRunPatches.current.clear()
    setConnectionNotice(null)
    const version = viewToken.current
    let live = true
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    // W7 分级：进度增量合并（零 GET）；Run 生命周期低频事件立即校准全量——
    // 批次高频进度流不再逐事件两次全量 GET，确认弹窗/终态状态即时就位；SSE 契约不变。
    // #477 W5：SSE 断连/同步降级以对话流内联系统条呈现，重连成功或收到事件后静默消除。
    const calibrate = () => {
      if (!live) return
      void refreshActive(activeId)
        .then(detail => {
          if (live && version === viewToken.current) settleRefresh(detail)
        })
        .catch(() => {
          if (live && version === viewToken.current) {
            setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' })
          }
        })
    }

    const connect = () => {
      source = new EventSource(api.eventsUrl(activeId, eventSequence.current), { withCredentials: true })
      source.onopen = () => {
        if (live && version === viewToken.current) setConnectionNotice(null)
      }
      source.onmessage = event => {
        lastEventAt.current = Date.now()
        stallTicks.current = 0
        if (live && version === viewToken.current) setConnectionNotice(current => current ? null : current)
        try {
          const record = JSON.parse(event.data) as {
            sequence?: number
            event_type?: string
            resource_id?: string
            payload?: ProgressSummary & { scope_id?: string }
          }
          eventSequence.current = Math.max(eventSequence.current, record.sequence || Number(event.lastEventId) || 0)
          if (!live || version !== viewToken.current || !record.event_type || !record.resource_id) return
          if (record.event_type === 'run_progress' && record.payload) {
            setLatestProgress({ runId: record.resource_id, summary: record.payload })
            // 无损累积：单槽会被同批事件覆盖丢帧，按 runId 分桶追加，由披露组件去重合并；
            // #496 C3：单 Run 分桶按上限截断，长批次不无界累积。
            setLiveEvents(current => {
              const bucket = [
                ...(current[record.resource_id!] || []),
                {
                  runId: record.resource_id!,
                  sequence: record.sequence || 0,
                  scopeId: String(record.payload!.scope_id || ''),
                  summary: record.payload!,
                },
              ]
              return { ...current, [record.resource_id!]: bucket.length > MAX_LIVE_EVENTS_PER_RUN ? bucket.slice(-MAX_LIVE_EVENTS_PER_RUN) : bucket }
            })
            return
          }
          if (record.event_type === 'run_started') {
            const runId = record.resource_id!
            // 排队 → 运行：本地 patch 即可，避免每个 Run 起步都两次全量 GET。
            // #496 C1：补丁记录在案，在途校准旧快照落地后重放，Run 不回滚成排队。
            pendingRunPatches.current.set(runId, 'running')
            setConversation(current => {
              if (!current || current.id !== activeId) return current
              return {
                ...current,
                runs: current.runs.map(run =>
                  run.id === runId && run.status === 'queued' ? { ...run, status: 'running' } : run
                ),
              }
            })
            // #496 C2：侧栏 latest_run_status 同步补丁，不等下一次校准。
            setConversations(current => current.map(item =>
              item.id === activeId && (item.latest_run_status === 'queued' || item.latest_run_status === 'pending')
                ? { ...item, latest_run_status: 'running' }
                : item
            ))
            return
          }
          if (TERMINAL_STREAM_EVENTS.has(record.event_type)) {
            // #496 C3：终态修剪该 Run 的直播分桶——终态明细随校准落地，直播数据不再残留。
            setLiveEvents(current => {
              if (!current[record.resource_id!]) return current
              const next = { ...current }
              delete next[record.resource_id!]
              return next
            })
          }
          if (CALIBRATE_EVENTS.has(record.event_type)) calibrate()
        } catch {
          /* 忽略畸形记录；连接级故障由重连校准。 */
        }
      }
      source.onerror = () => {
        source?.close()
        if (live && version === viewToken.current) {
          setConnectionNotice({ kind: 'reconnecting', text: '实时连接中断，正在重连…' })
          timer = setTimeout(() => {
            if (!live || version !== viewToken.current) return
            connect()
            const probe = source
            // 无新事件时后端 StreamingResponse 可能延迟 flush 首帧导致 onopen 尚未触发；
            // 若校准刷新成功且新 SSE 实例已到达 OPEN，即视为链路恢复，静默清除重连提示。
            // #496 C4：CONNECTING 不算恢复，避免提示被提前清除。
            void refreshActive(activeId)
              .then(detail => {
                if (live && version === viewToken.current && probe === source && probe?.readyState === EventSource.OPEN) {
                  if (detail) settleRefresh(detail)
                  setConnectionNotice(null)
                }
              })
              .catch(() => {})
          }, 2500)
        }
      }
    }

    connect()
    return () => {
      live = false
      source?.close()
      if (timer) clearTimeout(timer)
    }
  }, [activeId, refreshActive, settleRefresh, setConversation, setConversations, viewToken])

  // 活跃 Run 静默保底校准：SSE 正常持续推事件时（距上次事件未超阈值）零额外拉取；
  // 代理挂起或静默丢帧导致活跃 Run 停滞时按 3s→6s→12s→…→30s 指数退避拉取，
  // 在途请求串行不叠加（避免 refreshToken 互踩导致状态永不落地），失败置 degraded 就近提示。
  useEffect(() => {
    if (!activeId || !hasActiveRun) return
    const version = viewToken.current
    let inFlight = false
    const poll = setInterval(() => {
      if (version !== viewToken.current || inFlight) return
      const threshold = Math.min(ACTIVE_RUN_STALL_MS * 2 ** stallTicks.current, ACTIVE_RUN_STALL_CAP_MS)
      if (Date.now() - lastEventAt.current < threshold) return
      inFlight = true
      stallTicks.current += 1
      void refreshActive(activeId)
        .then(detail => {
          if (version === viewToken.current) settleRefresh(detail)
        })
        .catch(() => {
          if (version === viewToken.current) {
            setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' })
          }
        })
        .finally(() => { inFlight = false })
    }, ACTIVE_RUN_STALL_MS)
    return () => clearInterval(poll)
  }, [activeId, hasActiveRun, refreshActive, settleRefresh, viewToken])

  return {
    latestProgress,
    liveEvents,
    connectionNotice,
    setConnectionNotice,
    resetStreamState,
    refreshConnection,
    replayPendingRunPatches,
  }
}
