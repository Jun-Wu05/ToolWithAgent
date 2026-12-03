import { useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react'
import { api, saveDownload, type Artifact } from '../api'
import type { WorkspaceTab } from '../WorkspaceViews'
import type { MappingSource, ResourceTab } from './types'

type UseResourceWorkspaceParams = {
  workspaceTab: WorkspaceTab
  changeWorkspaceTab: (next: WorkspaceTab) => void
  viewToken: MutableRefObject<number>
  activeViewId: MutableRefObject<string | null>
  isCurrent: (version: number, id?: string) => boolean
  editingPendingRef: MutableRefObject<boolean>
  setEditGuard: (message: string) => void
}

export function useResourceWorkspace({
  workspaceTab,
  changeWorkspaceTab,
  viewToken,
  activeViewId,
  isCurrent,
  editingPendingRef,
  setEditGuard,
}: UseResourceWorkspaceParams) {
  const [resourceTabs, setResourceTabs] = useState<ResourceTab[]>([])
  const [activeResource, setActiveResource] = useState<ResourceTab>('mapping')
  const [resourceOpen, setResourceOpen] = useState(false)
  const [resourceWidth, setResourceWidth] = useState<number | null>(null)
  const layoutRef = useRef<HTMLDivElement>(null)
  const resourceTrigger = useRef<HTMLElement | null>(null)

  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const artifactRequest = useRef(0)
  const [artifactContent, setArtifactContent] = useState<Record<string, unknown> | null>(null)
  const [artifactError, setArtifactError] = useState('')
  const [artifactLoading, setArtifactLoading] = useState(false)

  const [mappingSource, setMappingSource] = useState<MappingSource | null>(null)
  const [fillFrom, setFillFrom] = useState<string | null>(null)
  // #473 W4：结果工作区的「枚举附件」视图定位（完整规则表），对话流摘要卡经 onStartFill/onOpenEnumRules 打开。
  const [enumViewFileId, setEnumViewFileId] = useState<string | null>(null)
  const [fieldChangesId, setFieldChangesSelection] = useState<string | null>(null)
  const [mappingId, setMappingSelection] = useState<string | null>(null)
  const [mappingDraftId, setMappingDraftId] = useState<string | undefined>()

  const [downloadId, setDownloadId] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<{ id: string; message: string } | null>(null)
  const [exportError, setExportError] = useState<{ id: string; message: string } | null>(null)
  const mappingReceipt = useRef<{ payload: string; key: string } | null>(null)

  const openResource = (tab: ResourceTab) => {
    if (editingPendingRef.current && activeResource === 'mapping' && tab !== 'mapping') {
      setEditGuard('请先重试保存或取消当前字段修改。')
      return false
    }
    if (document.activeElement instanceof HTMLElement) resourceTrigger.current = document.activeElement
    setResourceTabs(current => (current.includes(tab) ? current : [...current, tab]))
    setActiveResource(tab)
    setResourceOpen(true)
    if (workspaceTab !== 'conversation') changeWorkspaceTab('conversation')
    return true
  }

  const collapseResource = () => {
    setResourceOpen(false)
    if (resourceTrigger.current?.isConnected) resourceTrigger.current.focus()
  }

  const closeResource = (tab: ResourceTab) => {
    if (tab === 'mapping' && editingPendingRef.current) {
      setEditGuard('请先重试保存或取消当前字段修改。')
      return
    }
    const remaining = resourceTabs.filter(item => item !== tab)
    setResourceTabs(remaining)
    if (!remaining.length) collapseResource()
    else if (activeResource === tab) setActiveResource(remaining.at(-1)!)
  }

  const selectResourceTab = (tab: ResourceTab) => {
    if (editingPendingRef.current && activeResource === 'mapping' && tab !== 'mapping') {
      setEditGuard('请先重试保存或取消当前字段修改。')
      return false
    }
    setActiveResource(tab)
    return true
  }

  const resourceTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: ResourceTab) => {
    const index = resourceTabs.indexOf(tab)
    const next =
      event.key === 'ArrowRight'
        ? resourceTabs[(index + 1) % resourceTabs.length]
        : event.key === 'ArrowLeft'
          ? resourceTabs[(index - 1 + resourceTabs.length) % resourceTabs.length]
          : event.key === 'Home'
            ? resourceTabs[0]
            : event.key === 'End'
              ? resourceTabs.at(-1)
              : undefined
    if (!next) return
    event.preventDefault()
    if (selectResourceTab(next)) {
      event.currentTarget.closest('[role="tablist"]')?.querySelector<HTMLButtonElement>(`[data-resource-tab="${next}"]`)?.focus()
    }
  }

  const setMappingId = (id: string | null) => {
    if (editingPendingRef.current && id !== mappingId) {
      setEditGuard('请先重试保存或取消当前字段修改。')
      return false
    }
    if (id && !openResource('mapping')) return false
    setMappingSelection(id)
    if (id) setFieldChangesSelection(null)
    return true
  }

  const setFieldChangesId = (id: string | null) => {
    if (editingPendingRef.current && id) {
      setEditGuard('请先重试保存或取消当前字段修改。')
      return
    }
    if (id && !openResource('results')) return
    setFieldChangesSelection(id)
  }

  const openArtifact = async (artifact: Artifact) => {
    if (!openResource('results')) return
    setFieldChangesSelection(null)
    setEnumViewFileId(null)
    const version = viewToken.current
    const id = activeViewId.current
    const request = ++artifactRequest.current
    setSelectedResultId(artifact.id)
    setArtifactContent(null)
    setArtifactError('')
    setArtifactLoading(true)
    try {
      const content = await api.artifactContent(artifact.id)
      if (request === artifactRequest.current && isCurrent(version, id || undefined)) setArtifactContent(content)
    } catch (caught) {
      if (request === artifactRequest.current && isCurrent(version, id || undefined)) {
        setArtifactError(caught instanceof Error ? caught.message : '结果加载失败。')
      }
    } finally {
      if (request === artifactRequest.current && isCurrent(version, id || undefined)) setArtifactLoading(false)
    }
  }

  // #473 W4：填充入口仍走 onStartFill 契约；填充表单（BusinessOperations preset="fill"）迁入工作区承载。
  // 打开失败（草稿编辑守卫）不动状态；重复点击不切换隐藏——退出填充由表单「收起」承担；
  // results 页签内的三类视图（产物详情/字段变更/枚举附件）互斥，打开新视图时清掉竞争视图。
  const startFill = (fileId: string) => {
    if (!openResource('results')) return
    setFillFrom(fileId)
    setEnumViewFileId(fileId)
    setFieldChangesId(null)
  }

  const openEnumRules = (fileId: string) => {
    if (!openResource('results')) return
    setEnumViewFileId(fileId)
    setFieldChangesId(null)
  }

  const downloadMapping = async (id: string) => {
    if (downloadId) return
    const version = viewToken.current
    setDownloadId(id)
    setDownloadError(null)
    try {
      const file = await api.mappingDownload(id)
      if (version === viewToken.current) saveDownload(file)
    } catch (caught) {
      if (version === viewToken.current) {
        setDownloadError({ id, message: caught instanceof Error ? caught.message : '配置下载失败，请重试。' })
      }
    } finally {
      if (version === viewToken.current) setDownloadId(null)
    }
  }

  const resetResourceState = () => {
    setResourceTabs([])
    setResourceOpen(false)
    setResourceWidth(null)
    setFieldChangesId(null)
    ++artifactRequest.current
    setSelectedResultId(null)
    setArtifactContent(null)
    setArtifactError('')
    setArtifactLoading(false)
    setMappingDraftId(undefined)
    setMappingSelection(null)
    setMappingSource(null)
    setDownloadId(null)
    setDownloadError(null)
    setExportError(null)
    mappingReceipt.current = null
  }

  return {
    resourceTabs,
    activeResource,
    resourceOpen,
    setResourceOpen,
    resourceWidth,
    setResourceWidth,
    layoutRef,
    resourceTrigger,
    selectedResultId,
    setSelectedResultId,
    artifactContent,
    artifactError,
    artifactLoading,
    mappingSource,
    setMappingSource,
    fillFrom,
    setFillFrom,
    enumViewFileId,
    setEnumViewFileId,
    fieldChangesId,
    setFieldChangesId,
    mappingId,
    setMappingId,
    mappingDraftId,
    setMappingDraftId,
    downloadId,
    downloadError,
    exportError,
    setExportError,
    mappingReceipt,
    openResource,
    collapseResource,
    closeResource,
    selectResourceTab,
    resourceTabKeyDown,
    openArtifact,
    startFill,
    openEnumRules,
    downloadMapping,
    resetResourceState,
  }
}
