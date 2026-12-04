import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { api, type Conversation, type ProgressSummary } from '../api'
import type { ConnectionNotice } from '../ConversationTimeline'
import type { LiveProgressEvent } from './types'

type UseConversationStreamParams = {
  activeId: string | null
  hasActiveRun?: boolean
  viewToken: MutableRefObject<number>
  refreshActive: (id: string) => Promise<Conversation | undefined>
  setConversation: Dispatch<SetStateAction<Conversation | null>>
}

const ACTIVE_RUN_STALL_MS = 3000
const ACTIVE_RUN_STALL_CAP_MS = 30000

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
}: UseConversationStreamParams) {
  const [latestProgress, setLatestProgress] = useState<{ runId: string; summary: ProgressSummary } | null>(null)
  const [liveEvents, setLiveEvents] = useState<Record<string, LiveProgressEvent[]>>({})
  const [connectionNotice, setConnectionNotice] = useState<ConnectionNotice | null>(null)
  const eventSequence = useRef(0)
  const lastEventAt = useRef(0)
  const stallTicks = useRef(0)

  const resetStreamState = useCallback(() => {
    setLatestProgress(null)
    setLiveEvents({})
    setConnectionNotice(null)
    lastEventAt.current = 0
    stallTicks.current = 0
  }, [])

  const refreshConnection = useCallback(() => {
    if (!activeId) return
    void refreshActive(activeId)
      .then(() => setConnectionNotice(null))
      .catch(() => setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' }))
  }, [activeId, refreshActive])

  useEffect(() => {
    if (!activeId) return
    sessionStorage.setItem('twa-v2-active', activeId)
    eventSequence.current = 0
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
        .then(() => {
          if (live && version === viewToken.current) {
            setConnectionNotice(current => current?.kind === 'degraded' ? null : current)
          }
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
            // 无损累积：单槽会被同批事件覆盖丢帧，按 runId 分桶追加，由披露组件按 sequence 去重合并。
            setLiveEvents(current => ({
              ...current,
              [record.resource_id!]: [
                ...(current[record.resource_id!] || []),
                {
                  runId: record.resource_id!,
                  sequence: record.sequence || 0,
                  scopeId: String(record.payload!.scope_id || ''),
                  summary: record.payload!,
                },
              ],
            }))
            return
          }
          if (record.event_type === 'run_started') {
            // 排队 → 运行：本地 patch 即可，避免每个 Run 起步都两次全量 GET
            setConversation(current =>
              current && current.id === activeId
                ? {
                    ...current,
                    runs: current.runs.map(run =>
                      run.id === record.resource_id && run.status === 'queued' ? { ...run, status: 'running' } : run
                    ),
                  }
                : current
            )
            return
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
            // 若校准刷新成功且新 SSE 实例未失败关闭，即视为链路恢复，静默清除重连提示。
            void refreshActive(activeId)
              .then(() => {
                if (live && version === viewToken.current && probe === source && probe?.readyState !== EventSource.CLOSED) {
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
  }, [activeId, refreshActive, setConversation, viewToken])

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
        .then(() => {
          if (version === viewToken.current) {
            setConnectionNotice(current => current?.kind === 'degraded' ? null : current)
          }
        })
        .catch(() => {
          if (version === viewToken.current) {
            setConnectionNotice({ kind: 'degraded', text: '实时更新暂不可用，可刷新恢复。' })
          }
        })
        .finally(() => { inFlight = false })
    }, ACTIVE_RUN_STALL_MS)
    return () => clearInterval(poll)
  }, [activeId, hasActiveRun, refreshActive, viewToken])

  return {
    latestProgress,
    liveEvents,
    connectionNotice,
    setConnectionNotice,
    resetStreamState,
    refreshConnection,
  }
}
