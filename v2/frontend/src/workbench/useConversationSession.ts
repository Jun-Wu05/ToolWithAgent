import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type ApiError, type Conversation, type ConversationSummary, type Identity, type MappingDraft } from '../api'
import { readTheme, isDevMode } from './types'

type SessionResetHandlers = {
  onResetSession: () => void
  onSelectConversationReset: () => void
  onDetailRefreshed: (detail: Conversation) => void
}

export function useConversationSession(handlers: SessionResetHandlers) {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  const [identity, setIdentity] = useState<Identity | null>(null)
  const [identities, setIdentities] = useState<Identity[]>([])
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme)
  const [navOpen, setNavOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')

  const activeViewId = useRef<string | null>(null)
  const viewToken = useRef(0)
  const refreshToken = useRef(0)
  // #496 C7：「最新成功落地」序号——只拦比已落地快照更旧的响应，不再因新请求在途（甚至可能失败）而白丢已成功的刷新。
  const appliedToken = useRef(0)
  const appliedListToken = useRef(0)

  const isCurrent = useCallback(
    (version: number, id?: string) => version === viewToken.current && (!id || id === activeViewId.current),
    []
  )

  const refreshList = useCallback(async () => {
    const version = viewToken.current
    const result = await api.conversations()
    if (version === viewToken.current) setConversations(result.items)
    return result.items
  }, [])

  const refreshActive = useCallback(async (id: string) => {
    if (id !== activeViewId.current) return undefined
    const version = viewToken.current
    const request = ++refreshToken.current
    const detail = await api.conversation(id)
    if (version !== viewToken.current || id !== activeViewId.current || request <= appliedToken.current) return undefined
    appliedToken.current = request
    setConversation(detail)
    handlersRef.current.onDetailRefreshed(detail)
    try {
      const latest = await api.conversations()
      if (version === viewToken.current && request > appliedListToken.current) {
        appliedListToken.current = request
        setConversations(latest.items)
      }
    } catch {
      // #496 C6：列表刷新失败降级为非致命——明细已成功落地，不把整次校准判定为链路降级。
    }
    return detail
  }, [])

  const initialize = useCallback(async () => {
    const version = ++viewToken.current
    setLoading(true)
    setError('')
    try {
      const [me, list] = await Promise.all([api.me(), api.conversations()])
      if (version !== viewToken.current) return
      setIdentity(me)
      setConversations(list.items)
      // #504 O3：user 生产视图不请求 /dev/identities（开发路由本就不该被打）；isDevMode 才拉取。
      if (isDevMode(me)) {
        api.identities()
          .then(result => { if (version === viewToken.current) setIdentities(result.items) })
          .catch(() => { if (version === viewToken.current) setIdentities([]) })
      }
      const saved = sessionStorage.getItem('twa-v2-active')
      const chosen = list.items.find(item => item.id === saved)?.id || list.items[0]?.id || null
      activeViewId.current = chosen
      setActiveId(chosen)
      if (chosen) {
        const detail = await api.conversation(chosen)
        if (version === viewToken.current) setConversation(detail)
      } else {
        setConversation(null)
      }
    } catch (caught) {
      if (version === viewToken.current) setError(caught instanceof Error ? caught.message : '工作台加载失败，请重试。')
    } finally {
      if (version === viewToken.current) setLoading(false)
    }
  }, [])

  useEffect(() => { void initialize() }, [initialize])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('twa-v2-theme', theme)
  }, [theme])

  const selectConversation = async (id: string) => {
    const version = ++viewToken.current
    activeViewId.current = id
    setActiveId(id)
    setConversation(null)
    setLoading(true)
    handlersRef.current.onResetSession()
    handlersRef.current.onSelectConversationReset()
    setBusy(false)
    setNavOpen(false)
    setError('')
    try {
      const detail = await api.conversation(id)
      if (version === viewToken.current) setConversation(detail)
    } catch (caught) {
      if (version === viewToken.current) setError(caught instanceof Error ? caught.message : '会话加载失败。')
    } finally {
      if (version === viewToken.current) setLoading(false)
    }
  }

  const createConversation = async () => {
    const version = viewToken.current
    setBusy(true)
    setError('')
    try {
      const item = await api.createConversation()
      if (!isCurrent(version)) return
      await refreshList()
      if (!isCurrent(version)) return
      await selectConversation(item.id)
    } catch (caught) {
      if (isCurrent(version)) setError(caught instanceof Error ? caught.message : '创建会话失败。')
    } finally {
      if (isCurrent(version)) setBusy(false)
    }
  }

  const ensureConversation = async (version: number) => {
    if (!isCurrent(version)) return null
    if (activeViewId.current) return activeViewId.current
    const item = await api.createConversation()
    if (!isCurrent(version)) return null
    activeViewId.current = item.id
    setActiveId(item.id)
    setConversation({ ...item, messages: [], files: [], runs: [] })
    await refreshList()
    return isCurrent(version, item.id) ? item.id : null
  }

  const switchIdentity = async (userId: string) => {
    ++viewToken.current
    activeViewId.current = null
    setActiveId(null)
    handlersRef.current.onResetSession()
    setConversation(null)
    setLoading(true)
    setBusy(true)
    setError('')
    try {
      await api.selectIdentity(userId)
      sessionStorage.removeItem('twa-v2-active')
      setActiveId(null)
      setConversation(null)
      await initialize()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '切换身份失败。')
    } finally {
      setBusy(false)
    }
  }

  const submitRename = async () => {
    const title = titleDraft.trim()
    if (!activeId || !title) return
    try {
      const renamed = await api.renameConversation(activeId, title)
      setRenaming(false)
      setConversation(current => (current && current.id === activeId ? { ...current, title: renamed.title } : current))
      setConversations(list => list.map(item => (item.id === activeId ? { ...item, title: renamed.title } : item)))
      // 使在途 refreshActive 失效：其旧快照若晚于改名落地，会覆盖掉新标题（#495 Sourcery / #496 C7）。
      const barrier = ++refreshToken.current
      appliedToken.current = barrier
      appliedListToken.current = barrier
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '重命名失败。')
    }
  }

  // #498 硬删会话：成功后就地收缩列表；删的是当前会话则回落到列表第一个，空则回到空态
  // （不自动建新会话，避免删一个凭空生一个）。409 返回 'active_run' 交给侧栏就近提示，
  // 其余错误进全局错误条并返回 'failed'。
  const deleteConversation = async (id: string): Promise<'deleted' | 'active_run' | 'failed'> => {
    const version = viewToken.current
    try {
      await api.deleteConversation(id)
    } catch (caught) {
      if ((caught as ApiError)?.code === 'conversation_active_run') return 'active_run'
      setError(caught instanceof Error ? caught.message : '删除会话失败。')
      return 'failed'
    }
    if (version !== viewToken.current) return 'deleted'
    const remaining = conversations.filter(item => item.id !== id)
    setConversations(remaining)
    if (activeViewId.current === id) {
      const next = remaining[0]?.id || null
      if (next) {
        await selectConversation(next)
      } else {
        activeViewId.current = null
        setActiveId(null)
        setConversation(null)
        setBusy(false)
        setLoading(false)
        setError('')
        handlersRef.current.onResetSession()
        handlersRef.current.onSelectConversationReset()
      }
    }
    return 'deleted'
  }

  const draftChanged = (next: MappingDraft) => {
    if (next.conversation_id !== activeViewId.current) return
    setConversation(current =>
      current ? { ...current, drafts: [...(current.drafts || []).filter(item => item.id !== next.id), next] } : current
    )
  }

  const toggleTheme = () => setTheme(current => (current === 'light' ? 'dark' : 'light'))

  return {
    identity,
    identities,
    conversations,
    activeId,
    conversation,
    setConversation,
    setConversations,
    theme,
    toggleTheme,
    navOpen,
    setNavOpen,
    busy,
    setBusy,
    loading,
    error,
    setError,
    renaming,
    setRenaming,
    titleDraft,
    setTitleDraft,
    activeViewId,
    viewToken,
    isCurrent,
    refreshList,
    refreshActive,
    initialize,
    selectConversation,
    createConversation,
    ensureConversation,
    switchIdentity,
    submitRename,
    deleteConversation,
    draftChanged,
  }
}
